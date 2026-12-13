const fragmentLimit = 96;
const quoteLimit = 360;
const textLimit = 24000;

export const sourceRevision = doc => doc.task ? doc.version || 1 : doc.revision || 1;

function kindOf(doc) {
  if (doc.original?.kind === "audio" || doc.blob?.mime?.startsWith("audio/")) return "audio";
  if (doc.original?.kind === "sheet" || /\.xlsx$/i.test(doc.title)) return "sheet";
  if (/\.docx$/i.test(doc.title)) return "word";
  if (/\.pptx$/i.test(doc.title)) return "presentation";
  if (doc.blob?.mime === "application/pdf") return "pdf";
  return doc.blob || doc.files?.length ? "file" : "library";
}

function lines(text) {
  return text.split(/\r?\n/).flatMap((line, index) => {
    if (!line.trim() || line.trim() === "（无可读文字）") return [];
    const position = /^(P\d+:L\d+)\s/.exec(line)?.[1];
    return [{ label: position || "第 " + (index + 1) + " 行", text: position ? line.slice(position.length + 1) : line }];
  });
}

function indexed(original) {
  return (original.entries || []).flatMap(entry => {
    if (typeof entry.quote !== "string" || !entry.quote.trim()) return [];
    if (original.kind === "sheet" && typeof entry.sheet === "string" && /^[A-Z]+\d+$/.test(entry.cell))
      return [{ label: entry.sheet + "!" + entry.cell, text: entry.quote, sheet: entry.sheet, cell: entry.cell }];
    if (original.kind === "audio" && Number.isFinite(entry.seconds) && entry.seconds >= 0 && typeof entry.stamp === "string")
      return [{ label: entry.endStamp ? entry.stamp + " – " + entry.endStamp : entry.stamp, text: entry.quote,
        stamp: entry.stamp, seconds: entry.seconds, ...(entry.endStamp && { endStamp: entry.endStamp }) }];
    return [];
  });
}

function excerpts(rows) {
  const distinct = new Map();
  for (const row of rows) {
    if (!distinct.has(row.label)) distinct.set(row.label, row);
  }
  const samples = [];
  let remaining = textLimit, clipped = false;
  for (const row of distinct.values()) {
    if (samples.length >= fragmentLimit || !remaining) break;
    const text = row.text.slice(0, Math.min(quoteLimit, remaining));
    clipped ||= text.length < row.text.length;
    remaining -= text.length;
    samples.push({ ...row, text, ...(text.length < row.text.length && { clipped: true }) });
  }
  return { excerpts: samples, read: distinct.size, limited: clipped || samples.length < distinct.size };
}

function coverage(doc, input) {
  const original = input?.original || doc.original;
  const read = input?.readContent;
  if (["audio", "sheet"].includes(original?.kind)) {
    const rows = indexed(original);
    const missing = original.kind === "audio" ? "转录仅覆盖标出的时间段" :
      original.error ? "工作簿正文未能读取" : original.truncated ? "工作簿只索引了部分单元格" :
        "仅含已索引单元格，公式只读取缓存值";
    return { ...excerpts(rows), missing: rows.length ? [missing] :
      [original.kind === "audio" ? "缺少带时间戳的转录" : original.error ? missing : "尚无可读单元格"] };
  }
  if (read) {
    const { text, missing = [], truncated } = read;
    return { ...excerpts(lines(text)), missing: [...missing, ...(truncated ? ["本轮读取达到文本上限"] : [])] };
  }
  if (doc.blob || doc.files?.length)
    return { excerpts: [], read: 0, limited: false,
      missing: [kindOf(doc) === "audio" ? "缺少带时间戳的转录" : "尚未读取正文，可打开原件核查"] };
  return { ...excerpts(lines(doc.body || "")), missing: [] };
}

export function freezeDocumentSources(documents) {
  const unique = new Map(documents.filter(doc => !doc.deletedAt).map(doc => [doc.id, doc]));
  return [...unique.values()].map(doc => ({ id: doc.id, doc: doc.id, revision: sourceRevision(doc),
    kind: kindOf(doc), title: doc.title, path: doc.filePath || doc.title,
    ...(doc.blob?.sha && { sha: doc.blob.sha }),
    ...(doc.libraryFinal?.revision === sourceRevision(doc) && { final: true }),
    ...coverage(doc),
  }));
}

// Only an input frozen when the message was sent can update its own receipt.
export function recordSourceReads(space, task, inputs) {
  const entry = space.channels.find(room => room.id === task.channel)?.messages.find(message => message.id === task.origin);
  if (!entry?.sourceRecords || entry.withdrawn || entry.deleted) return;
  for (const input of inputs) {
    if (!input.original && !input.readContent) continue;
    const record = entry.sourceRecords.find(row => row.doc === input.id && row.revision === input.revision && row.sha === input.sha);
    const doc = space.docs.find(row => row.id === input.id);
    if (!record || !doc || doc.deletedAt || task.revokedInputs?.includes(doc.id) ||
        (record.sha && doc.blob?.sha !== record.sha)) continue;
    const update = coverage(doc, input);
    if (update.read >= record.read) Object.assign(record, update);
  }
}

export function projectSourceRecords(message, visibleIds, revoked) {
  if (!message.sourceRecords) return message;
  const { sourceRecords, ...rest } = message;
  if (message.withdrawn || message.deleted) return rest;
  return { ...rest, sourceRecords: sourceRecords.map(source => visibleIds.has(source.doc) && !revoked?.has(source.doc) ?
    source : { id: source.id, missing: ["来源已失效或不再获授权"], unavailable: true }) };
}
