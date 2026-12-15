import { userError } from "./user-error.js";
export function locationLabel(cite) {
  if (cite.kind === "audio") return cite.endStamp ? cite.stamp + " – " + cite.endStamp : cite.stamp;
  if (cite.kind === "sheet") return cite.sheet + "!" + cite.cell;
  return "第 " + cite.line + " 行";
}

function columnIndex(letters) {
  return [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0);
}

function sheetContext(entries, cite, esc) {
  const [_, letters, rowText] = /^([A-Z]+)(\d+)$/.exec(cite.cell);
  const column = columnIndex(letters), row = Number(rowText);
  const columns = new Set(), rows = new Set(), values = new Map();
  for (const entry of entries) {
    const [, col, num] = /^([A-Z]+)(\d+)$/.exec(entry.cell);
    const nearRow = Math.abs(Number(num) - row) <= 3 || num === "1";
    if (!nearRow || (col !== "A" && Math.abs(columnIndex(col) - column) > 3)) continue;
    columns.add(col);
    rows.add(Number(num));
    values.set(entry.cell, entry.quote);
  }
  if (values.get(cite.cell) !== cite.quote) throw Error("原件单元格与定案引文不符");
  const cols = [...columns].sort((a, b) => columnIndex(a) - columnIndex(b));
  return '<table><caption>' + esc(cite.sheet) + '</caption><thead><tr><th scope="col">行</th>' +
    cols.map((c) => '<th scope="col">' + c + "</th>").join("") + "</tr></thead><tbody>" +
    [...rows].sort((a, b) => a - b).map((n) => '<tr><th scope="row">' + n + "</th>" +
      cols.map((c) => {
        const addr = c + n;
        return "<td" + (addr === cite.cell ? ' data-selected-cell="' + addr + '" tabindex="-1" aria-label="' +
          esc(locationLabel(cite) + " " + cite.quote) + '"' : "") + ">" + esc(values.get(addr) || "") + "</td>";
      }).join("") + "</tr>").join("") + "</tbody></table>";
}

export async function openOriginal(cite, space, { modal, esc, back }) {
  const doc = space.docs.find((d) => d.id === cite.doc);
  const title = cite.title + (cite.revision ? " · v" + cite.revision : "") + " · " + locationLabel(cite);
  if (!doc?.blob || doc.blob.sha !== cite.sha) return modal(title, "<p>对应版本的原件不可访问。</p>" + back);
  if (cite.kind === "audio") {
    modal(title, '<audio controls preload="metadata" aria-label="访谈录音"></audio><p role="status">正在定位…</p>' +
      '<blockquote class="prose">' + esc(cite.quote) + "</blockquote>" + back);
    const form = document.querySelector("#modalForm"), player = form.querySelector("audio"), status = form.querySelector('[role="status"]');
    player.onloadedmetadata = () => {
      if (!Number.isFinite(player.duration) || cite.seconds >= player.duration) {
        status.textContent = "时间戳超出原件时长，请核对转录。";
        return;
      }
      player.currentTime = cite.seconds;
      if (!cite.seconds) status.textContent = "已定位到 " + cite.stamp;
    };
    player.addEventListener("seeked", () => { status.textContent = "已定位到 " + cite.stamp; }, { once: true });
    player.onerror = () => { status.textContent = "无法播放录音原件"; };
    player.src = "/media/" + encodeURIComponent(doc.id);
    const dialog = form.closest("dialog");
    function release() {
      if (dialog.open && form.isConnected) return;
      player.pause();
      player.removeAttribute("src");
      player.load();
      dialog.removeEventListener("close", release);
    }
    dialog.addEventListener("close", release);
    return;
  }
  modal(title, '<div class="original-sheet" role="region" aria-label="工作表原件" tabindex="0">正在读取工作簿…</div>' + back);
  const view = document.querySelector("#modalForm .original-sheet");
  try {
    const response = await fetch("/api/workbook?" + new URLSearchParams({ space: space.id, doc: doc.id, sha: cite.sha, sheet: cite.sheet }));
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "无法打开工作簿");
    if (!view.isConnected || !view.closest("dialog")?.open) return;
    view.innerHTML = sheetContext(result.entries, cite, esc);
    view.querySelector("[data-selected-cell]").focus();
  } catch (error) {
    view.textContent = userError(error);
  }
}
