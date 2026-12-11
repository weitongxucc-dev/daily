function parseTime(value) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw Error("工单时间格式不支持");
  return Number(value.slice(0,2)) * 60 + Number(value.slice(3));
}
export function responseTimeEvidence(entries, ticket) {
  const sheets = new Map();
  for (const { sheet, cell, quote } of entries) {
    const [, col, row] = /^([A-Z]+)(\d+)$/.exec(cell);
    if (!sheets.has(sheet)) sheets.set(sheet, new Map());
    const rows = sheets.get(sheet);
    if (!rows.has(row)) rows.set(row, new Map());
    rows.get(row).set(col, quote);
  }
  const results = [];
  for (const [sheet, rows] of sheets) {
    const header = rows.get("1");
    if (!header) continue;
    const columns = ["工单","提交","首次人工响应","时限（分钟）"].map((label) => [...header].find(([,v]) => v === label)?.[0]);
    if (columns.some((c) => !c)) continue;
    for (const [rowNumber, row] of rows) {
      if (row.get(columns[0]) !== ticket) continue;
      const submittedAt = row.get(columns[1]);
      const respondedAt = row.get(columns[2]);
      const minutes = parseTime(respondedAt) - parseTime(submittedAt);
      const limit = Number(row.get(columns[3]));
      if (minutes < 0 || !Number.isSafeInteger(limit) || limit <= 0 || limit > 1440) throw Error("时限或响应记录无效");
      results.push({ submittedAt, respondedAt, minutes, limit, sheet, cells: columns.map(column => column + rowNumber) });
    }
  }
  if (results.length !== 1) throw Error("需要唯一匹配的工单记录");
  return results[0];
}
