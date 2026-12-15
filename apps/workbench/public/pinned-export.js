import { userError } from "./user-error.js";
import { documentTarget } from "./document-target.js";
import { sheetData } from "./desk-files.js";
import { excelWorkbook, wordDocument } from "./office-export.js";
import { webSource } from "./web-source.js";

const formats = {
  md: { label: "Markdown", type: "text/markdown", loss: "保留原 Markdown 正文，后附来源与版本。" },
  docx: { label: "Word", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    loss: "转换为文字与 Markdown 标题。图片、链接样式和复杂版式可能丢失。" },
  xlsx: { label: "Excel", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    loss: "表格与明细保留为文本单元格，来源与版本另存一页。" },
};
const markdownFile = /\.(?:md|markdown|mdown|txt)$/i;
const partIdentity = (row) => JSON.stringify([row.docId, row.fileIndex, row.path, row.revision, row.publication || "", row.delivery || 0]);
const sameTarget = (a, b) => a && b && a.docId === b.docId && a.fileIndex === b.fileIndex &&
  a.revision === b.revision && a.path === b.path;

function visibleDoc(space, id) {
  return space?.docs.find(doc => doc.id === id && !doc.deletedAt);
}

function allowed(space, doc) {
  const run = doc?.task && space.tasks.find(task => task.id === doc.task);
  if (!doc || (doc.task && (!run || run.revokedInputs?.length))) return false;
  for (const parent of [doc.editSource, doc.annotationDraft]) {
    if (parent?.docId && !visibleDoc(space, parent.docId)) return false;
  }
  return !(doc.citations || []).some(cite => cite.doc && !visibleDoc(space, cite.doc));
}

function delivered(space, doc, revision, now = Date.now()) {
  return (space.publications || []).flatMap(pub => {
    if (!pub.clientDelivery || !pub.active) return [];
    return pub.versions.flatMap(version => {
      if (version.doc !== doc.id || version.sourceRevision !== revision) return [];
      const receipts = (pub.clientLinks || []).filter(link => link.version === version.number && !link.revokedAt &&
        Date.parse(link.expiresAt) > now && link.receipt?.decision === "accept" &&
        link.receipt.doc === doc.id && link.receipt.sourceRevision === revision && link.receipt.version === version.number);
      return receipts.length ? [{ publication: pub.id, delivery: version.number,
        receiptStatus: "已签收", scope: "定向交付 · " + receipts.length + " 位已签收收件人" }] : [];
    });
  });
}

function internalScope(space, doc) {
  if (doc.privateOwner?.startsWith("team:")) {
    const room = space.channels?.find(row => row.id === doc.privateOwner.slice(5));
    return room?.name ? "协作群 · " + room.name : "协作群";
  }
  return doc.privateOwner ? "私信或个人资料" : "空间内 · " + (space.name || "当前空间");
}

function candidates(space, opened, history = []) {
  const reading = visibleDoc(space, opened.docId);
  if (!allowed(space, reading) || reading.blob) return [];
  const result = [];
  const next = (doc, target, date, internal) => {
    if (!target || !allowed(space, doc) || (target.fileIndex === -1 && doc.files?.length) ||
        (target.fileIndex >= 0 && !markdownFile.test(target.path))) return;
    const sheet = typeof target.text === "string" ? sheetData(target.text) : null;
    const supported = target.text === undefined ? ["md", "docx"] : sheet ? ["md", "docx", "xlsx"] : ["md", "docx"];
    const row = { ...target, date, supported, sheet, internal,
      review: doc.libraryFinal?.revision === target.revision ? "内部定稿" : "未定稿",
      scope: internalScope(space, doc) };
    result.push(row, ...delivered(space, doc, target.revision).map(link => ({ ...row, ...link, review: link.receiptStatus })));
  };

  if (reading.task) {
    const run = space.tasks.find(row => row.id === reading.task);
    for (const id of run.versions || []) {
      const doc = visibleDoc(space, id);
      if (!doc) continue;
      const indexes = (doc.files || []).flatMap((file, index) => file.path === opened.path ? [index] : []);
      const index = opened.fileIndex === -1 && !doc.files?.length ? -1 : indexes.length === 1 ? indexes[0] : undefined;
      if (index === undefined) continue;
      next(doc, documentTarget(doc, index), doc.created, id === run.versions.at(-1) ? "内部当前稿" : "内部旧稿");
    }
  } else {
    next(reading, documentTarget(reading, opened.fileIndex), reading.updated || reading.created, "内部当前稿");
    if (opened.fileIndex === -1 && !reading.files?.length) {
      const final = reading.libraryFinal?.revision;
      const revisions = new Map(history.map(row => [row.revision, row]));
      for (const publication of space.publications || [])
        for (const version of publication.versions)
          if (version.doc === reading.id && Number.isSafeInteger(version.sourceRevision) && !revisions.has(version.sourceRevision))
            revisions.set(version.sourceRevision, { revision: version.sourceRevision, title: version.title, at: version.created });
      if (final && reading.finalText) revisions.set(final, { revision: final, ...reading.finalText, at: reading.libraryFinal.at });
      for (const row of revisions.values()) {
        if (!Number.isSafeInteger(row.revision) || row.revision >= opened.revision || !row.title) continue;
        next(reading, { docId: reading.id, fileIndex: -1, path: reading.filePath || row.title,
          revision: row.revision, text: row.body }, row.at, "内部旧稿");
      }
    }
  }
  return result.sort((a, b) => b.revision - a.revision || Number(Boolean(b.publication)) - Number(Boolean(a.publication)));
}

export function exportChoices(space, opened, history) {
  return candidates(space, opened, history).map(row => ({ ...row, key: partIdentity(row),
    label: "v" + row.revision + " · " + (row.publication ? "已签收交付" : row.review === "内部定稿" ? row.review : row.internal) +
      " · " + row.path }));
}

function line(value) { return String(value ?? "").replace(/[\r\n\t]+/g, " ").trim(); }
function mdEscape(value) { return line(value).replace(/[&<>]/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character])
  .replace(/[\\\x60*_[\]|]/g, "\\$&"); }

export function exportProvenance(space, row, format) {
  const doc = visibleDoc(space, row.docId);
  const task = doc.task && space.tasks.find(task => task.id === doc.task);
  const room = task && space.channels?.find(room => room.id === task.channel);
  const data = [
    ["文件", row.path], ["稿次", "v" + row.revision], ["审核状态", row.review], ["范围", row.scope], ["资料标识", row.docId],
  ];
  if (row.fileIndex >= 0) data.push(["包内文件序号", String(row.fileIndex + 1)]);
  if (row.date) data.push(["稿件时间", row.date]);
  if (row.publication) data.push(["冻结交付", row.publication + " · v" + row.delivery]);
  if (room?.messages.some(message => message.id === task.origin && !message.withdrawn && !message.deleted)) {
    data.push(["来源话题", room.name + " · " + task.origin]);
    const origin = room.messages.find(message => message.id === task.origin);
    for (const record of origin.sourceRecords || []) {
      if (!record.doc || !visibleDoc(space, record.doc) || !record.title) continue;
      data.push(["本轮资料", [record.title, "v" + record.revision,
        record.read ? "已读取 " + record.read + " 条" : "未核对正文",
        ...(record.missing || [])].join(" · ")]);
    }
    for (const entry of origin.webSources || []) {
      const source = webSource(entry);
      if (source) data.push(["网页来源", [source.title, source.url, source.capturedAt].filter(Boolean).join(" · ")]);
    }
  }
  for (const cite of doc.citations || []) {
    const source = visibleDoc(space, cite.doc);
    if (source) data.push(["援引原件", [source.title, cite.revision && "v" + cite.revision,
      cite.sheet && cite.sheet + "!" + cite.cell, cite.stamp, cite.line && "第 " + cite.line + " 行"].filter(Boolean).join(" · ")]);
  }
  for (const parent of [doc.editSource, doc.annotationDraft]) {
    if (parent?.docId && visibleDoc(space, parent.docId))
      data.push(["修订来源", [parent.path, "v" + parent.revision, parent.docId].join(" · ")]);
  }
  data.push(["转换说明", formats[format].loss]);
  return data.map(([name, value]) => [name, line(value)]);
}

export function exportBlob(space, row, format) {
  if (!formats[format] || !row.supported.includes(format) || typeof row.text !== "string" || !row.text.trim())
    throw Error("这一稿没有可导出的正文或表格。");
  const meta = exportProvenance(space, row, format);
  const basename = row.path.split(/[\\/]/).at(-1);
  if (format === "docx") return wordDocument(basename, row.text, meta);
  if (format === "xlsx") return excelWorkbook({ ...row.sheet, provenance: meta });
  return new Blob([row.text, "\n\n---\n\n## 来源与版本\n\n",
    meta.map(([name, value]) => "- " + name + " · " + mdEscape(value)).join("\n"), "\n"],
  { type: "text/markdown;charset=utf-8" });
}

function safeName(row, format) {
  const name = row.path.split(/[\\/]/).at(-1).replace(/\.(?:md|markdown|mdown|txt)$/i, "")
    .replace(/[\x00-\x1f<>:"/\\|?*]/g, "_").slice(0, 82).replace(/[. ]+$/, "");
  return (name || "Daily") + "-v" + row.revision + (row.publication ? "-签收" : "") + "." + format;
}

export async function writePinnedExport({ filename, format, read, choose = globalThis.showSaveFilePicker?.bind(globalThis), download }) {
  let destination;
  if (typeof choose === "function") {
    try {
      destination = await choose({ suggestedName: filename, types: [
        { description: formats[format].label, accept: { [formats[format].type]: ["." + format] } },
      ] });
    } catch (error) {
      if (error.name === "AbortError") return "已取消，未保存。";
      if (!["NotAllowedError", "SecurityError", "NotSupportedError"].includes(error.name)) throw error;
    }
  }
  const { blob, current } = await read();
  if (!current()) throw Error("权限或所选稿次已变化，请重新打开导出。");
  if (!destination) {
    const unique = filename.replace(/\.[^.]+$/, suffix => "-" + crypto.randomUUID().slice(0, 8) + suffix);
    download(blob, unique);
    return "已交给下载器，请核对保存结果。";
  }
  let writer;
  try {
    writer = await destination.createWritable();
    if (!current()) throw Error("权限或所选稿次已变化，请重新打开导出。");
    await writer.write(blob);
    if (!current()) throw Error("权限或所选稿次已变化，请重新打开导出。");
    await writer.close();
    return "已保存所选稿次。";
  } catch (error) {
    await writer?.abort().catch(() => {});
    throw error;
  }
}

function downloadFile(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function mountPinnedExport({ button, anchor, opened, space, verifySpace, stillOpen, onStatus }) {
  const panel = document.createElement("form");
  panel.className = "pinned-export";
  panel.setAttribute("aria-label", "导出指定稿次");
  panel.innerHTML = '<header><strong>导出指定稿次</strong><button class="reader-tool" type="button" data-close>关闭</button></header>' +
    '<div class="pinned-export-options"><label>稿次<select name="version" aria-label="稿次" required></select></label>' +
    '<label>格式<select name="format" aria-label="格式" required></select></label></div>' +
    '<p data-scope></p><p data-loss></p><footer><p role="status"></p><button type="submit" class="btn">保存文件</button></footer>';
  const { version, format } = panel.elements;
  const submit = panel.querySelector('[type="submit"]');
  const status = panel.querySelector('[role="status"]');
  let history = [], closed = false, busy = false;
  const key = space()?.id;
  const live = () => !closed && stillOpen() && space()?.id === key ? space() : null;
  const choices = (active = live()) => active ? exportChoices(active, opened, history) : [];
  const close = () => {
    closed = true;
    panel.remove();
    button.setAttribute("aria-expanded", "false");
  };
  let readingHistory = "";
  const reflect = () => {
    const row = choices().find(item => item.key === version.value);
    const prior = format.value;
    format.replaceChildren(...(row?.supported || []).map(id => new Option(formats[id].label, id)));
    if (row?.supported.includes(prior)) format.value = prior;
    panel.querySelector("[data-scope]").textContent = row ? row.review + " · " + row.scope : "当前没有可导出的固定稿次。";
    panel.querySelector("[data-loss]").textContent = formats[format.value]?.loss || "";
    submit.disabled = busy || !row || readingHistory === row.key;
  };
  function selectVersions() {
    const entries = choices();
    const desired = version.value || entries.find(row => !row.publication && sameTarget(row, opened))?.key || "";
    version.replaceChildren(...entries.map(row => new Option(row.label, row.key)));
    if (entries.some(row => row.key === desired)) version.value = desired;
    reflect();
  }
  const query = async (to) => {
    const params = new URLSearchParams({ space: key, id: opened.docId, ...(to && { to }) });
    const res = await fetch("/api/library?" + params, { cache: "no-store" });
    if (!res.ok) throw Error("本机无法读取该历史稿次。");
    return res.json();
  };
  panel.onkeydown = event => {
    if (event.key !== "Escape" || busy) return;
    event.preventDefault();
    event.stopPropagation();
    close();
    button.focus({ preventScroll: true });
  };
  panel.querySelector("[data-close]").onclick = () => { close(); button.focus({ preventScroll: true }); };
  version.onchange = () => {
    const row = choices().find(item => item.key === version.value);
    if (row && row.text === undefined) {
      readingHistory = row.key;
      status.textContent = "正在读取所选历史稿次…";
      void query(String(row.revision)).then(snapshot => {
        if (!live() || version.value !== row.key) return;
        if (snapshot.revision !== row.revision || typeof snapshot.body !== "string") throw Error("历史稿次不可用。");
        history = [...history.filter(item => item.revision !== snapshot.revision), snapshot];
        status.textContent = "";
      }).catch(error => {
        if (live() && version.value === row.key)
          status.textContent = error instanceof TypeError ? "本机历史稿次暂未缓存，请恢复连接。" : userError(error);
      }).finally(() => {
        if (readingHistory === row.key) readingHistory = "";
        if (live()) reflect();
      });
    }
    reflect();
  };
  format.onchange = () => { panel.querySelector("[data-loss]").textContent = formats[format.value]?.loss || ""; };
  panel.onsubmit = async event => {
    event.preventDefault();
    const item = choices().find(row => row.key === version.value);
    const kind = format.value;
    if (busy) return;
    if (!item?.supported.includes(kind)) {
      status.textContent = "权限或所选稿次已变化，请重新打开导出。";
      return;
    }
    busy = true;
    submit.disabled = true;
    status.textContent = "正在准备所选稿次…";
    const same = fresh => choices(fresh).some(row => row.key === item.key && row.text === item.text &&
      row.review === item.review && row.scope === item.scope);
    try {
      const report = await writePinnedExport({ filename: safeName(item, kind), format: kind, download: downloadFile,
        async read() {
          if (!same()) throw Error("权限或所选稿次已变化，请重新打开导出。");
          if (verifySpace) {
            const verified = await verifySpace();
            if (!live() || !verified || !same(verified))
              throw Error("权限、审核状态或稿次已变化，请重新打开导出。");
          }
          let row = item;
          if (row.text === undefined) {
            const fixed = await query(String(item.revision));
            if (fixed.revision !== item.revision || typeof fixed.body !== "string") throw Error("历史稿次已变化。");
            row = { ...item, text: fixed.body };
          }
          if (!same()) throw Error("权限、审核状态或稿次已变化，请重新打开导出。");
          return { blob: exportBlob(live(), row, kind), current: same };
        },
      });
      if (!closed) status.textContent = report;
    } catch (error) {
      if (!closed) status.textContent = error instanceof TypeError ? "保存失败，请检查保存位置后重试。" : userError(error);
      else onStatus("导出已停止。");
    } finally { busy = false; if (!closed) reflect(); }
  };
  button.setAttribute("aria-expanded", "true");
  anchor.before(panel);
  selectVersions();
  version.focus({ preventScroll: true });
  const doc = visibleDoc(live(), opened.docId);
  if (doc && !doc.task && !doc.blob && opened.fileIndex === -1) {
    void query().then(rows => {
      if (!live() || !Array.isArray(rows)) return;
      const versions = new Map(rows.map(row => [row.revision, row]));
      for (const row of history) versions.set(row.revision, row);
      history = [...versions.values()];
      selectVersions();
    }).catch(() => {});
  }
  return { panel, close };
}
