import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readOfficeText, readWorkbook } from "../fde-inputs.mjs";
import { exportBlob, exportChoices, writePinnedExport } from "../public/pinned-export.js";

const path = "乙组/科学的春天.md";
const first = { id: "first", task: "turn", version: 1, title: "春天观察", body: "交付说明",
  files: [{ path: "甲组/科学的春天.md", text: "甲组不应出现在乙组导出中" }, { path, text: "# 最早观察" }] };
const signed = { ...first, id: "signed", version: 2, files: [first.files[0], { path, text: "# 已签收观察\n新芽第一天出现。" }] };
const latest = { ...first, id: "latest", version: 3, files: [{ path, text: "# 内部新增\n该行严禁混入签收稿。" }, first.files[0]] };
const room = { id: "chat", name: "课堂记录", messages: [{ id: "topic", webSources: [
  { kind: "link", title: "乙组观察网页", text: "", url: "https://example.invalid/b", capturedAt: "2026-12-13T01:00:00.000Z" },
] }] };
const link = { version: 2, expiresAt: "2099-12-13T00:00:00.000Z",
  receipt: { doc: signed.id, version: 2, sourceRevision: 2, decision: "accept" } };
const pub = { id: "pub", active: true, clientDelivery: true, versions: [{ number: 2, doc: signed.id, sourceRevision: 2 }],
  clientLinks: [link] };
const space = { id: "space", name: "合成课堂", docs: [first, signed, latest], channels: [room], publications: [pub],
  tasks: [{ id: "turn", channel: "chat", origin: "topic", versions: [first.id, signed.id, latest.id] }] };
const opened = { docId: latest.id, revision: 3, fileIndex: 0, path };

test("只导出指定路径和签收稿次，旧版与撤权状态可核对", async () => {
  const choices = exportChoices(space, opened);
  assert.deepEqual(choices.map(row => [row.docId, row.fileIndex, row.review]),
    [["latest", 0, "未定稿"], ["signed", 1, "已签收"], ["signed", 1, "未定稿"], ["first", 1, "未定稿"]]);
  const receipt = choices.find(row => row.publication);
  const markdown = await exportBlob(space, receipt, "md").text();
  assert.ok(markdown.startsWith(signed.files[1].text));
  assert.match(markdown, /稿次 · v2/);
  assert.match(markdown, /审核状态 · 已签收/);
  assert.match(markdown, /网页来源 · 乙组观察网页 · https:\/\/example.invalid\/b/);
  assert.doesNotMatch(markdown, /内部新增|甲组不应|交付说明/);
  assert.equal(exportChoices({ ...space, publications: [{ ...pub, clientLinks: [{ ...link, revokedAt: "2026-12-13" }] }] },
    opened).some(row => row.publication), false);
  assert.deepEqual(exportChoices({ ...space, tasks: [{ ...space.tasks[0], revokedInputs: ["original"] }] }, opened), []);
});

test("定稿中原文与后续修改分开，生成的 Word 和 Excel 由 Office 读取器重开", async () => {
  const table = "<!-- miradesk-table:1 -->\n| 日期 | 观察 |\n| --- | --- |\n| 第一日 | =1+2 |\n> | 人工复核 | 看见新芽 |";
  const record = { id: "table", revision: 3, title: "课堂 Excel", body: "内部预留第四行",
    libraryFinal: { revision: 2, at: "2026-12-13" }, finalText: { title: "课堂 Excel", body: table } };
  const snapshot = { ...space, docs: [...space.docs, record] };
  const old = exportChoices(snapshot, { docId: record.id, revision: 3, fileIndex: -1, path: record.title })
    .find(row => row.review === "内部定稿");
  assert.equal(old.revision, 2);
  const folder = await mkdtemp(join(tmpdir(), "daily-pinned-export-test-"));
  try {
    const word = join(folder, "report.docx");
    const receipt = exportChoices(snapshot, opened).find(row => row.publication);
    await writeFile(word, new Uint8Array(await exportBlob(snapshot, receipt, "docx").arrayBuffer()));
    const bytes = new Uint8Array(await exportBlob(snapshot, old, "xlsx").arrayBuffer());
    const sha = createHash("sha256").update(bytes).digest("hex");
    await mkdir(join(folder, "blobs"));
    await writeFile(join(folder, "blobs", sha), bytes);
    const report = await readOfficeText(word, "report.docx");
    assert.match(report.text, /新芽第一天出现/);
    assert.match(report.text, /审核状态 · 已签收/);
    assert.doesNotMatch(report.text, /内部新增/);
    const books = await readWorkbook(folder, { blob: { sha }, title: "class.xlsx" });
    assert.ok(books.entries.some(row => row.sheet === "记录" && row.cell === "B2" && row.quote === "=1+2"));
    assert.ok(books.entries.some(row => row.sheet === "来源与版本" && row.quote === "内部定稿"));
    assert.ok(!books.entries.some(row => row.quote.includes("第四行")));
  } finally { await rm(folder, { recursive: true, force: true, maxRetries: 5 }); }
});

test("保存取消不写文件，授权失效后丢弃临时写入，下载命名避免覆盖", async () => {
  let chosen = false, writing = false, commit = false, aborted = false;
  const denied = await writePinnedExport({ filename: "class-v2.md", format: "md",
    choose: async () => { throw Object.assign(Error("cancel"), { name: "AbortError" }); },
    read: async () => { chosen = true; }, download: () => assert.fail("取消后下载") });
  assert.match(denied, /已取消/);
  assert.equal(chosen, false);
  await assert.rejects(writePinnedExport({ filename: "class-v2.md", format: "md",
    choose: async () => ({ createWritable: async () => ({
      write() { writing = true; }, close() { commit = true; }, async abort() { aborted = true; },
    }) }),
    read: async () => ({ blob: new Blob(["临时内容"]), current: () => !writing }),
    download: () => assert.fail("撤权后下载"),
  }), /权限/);
  assert.deepEqual([writing, commit, aborted], [true, false, true]);
  const names = [];
  for (let i = 0; i < 2; i++) await writePinnedExport({ filename: "class-v2.md", format: "md", choose: null,
    read: async () => ({ blob: new Blob(["固定内容"]), current: () => true }), download: (_, name) => names.push(name) });
  assert.notEqual(names[0], names[1]);
  assert.ok(names.every(name => /^class-v2-[0-9a-f]{8}\.md$/.test(name)));
});

test("正文与附件都用固定单元格解析出处，去重并保留未核实标记", async () => {
  const { citeDeliveryParts, originalPrompt, citedDelivery } = await import("../fde-inputs.mjs");
  const web = {body:"观察", webCitation:{title:"乙组", capturedAt:"2026-12-13T09:00:00Z"}};
  assert.equal(originalPrompt(web, 1), "【出处2.1】 观察");
  assert.equal(citedDelivery("【出处2.1】【出处2.2】", [{},web]).text,
    "〔乙组 · 2026-12-13T09:00:00Z〕〔出处未核实〕");
  const inputs = [{id:"sheet",title:"记录.xlsx",revision:2,
    original:{kind:"sheet",entries:[{sheet:"观察",cell:"B2",quote:"23"}]}}];
  const data = {body:"简报", files:[{path:"简报.md",text:"23【出处1.1】与【出处1.2】"},
    {path:"附录.txt",text:"23【出处1.1】"},{path:"app.js",text:"【出处1.1】"}]};
  const result = citeDeliveryParts(data,inputs);
  assert.equal(data.files[0].text,"23〔记录.xlsx · 观察!B2〕与〔出处未核实〕");
  assert.equal(data.files[2].text,"【出处1.1】");
  assert.equal(result.citations.length,1);
  assert.equal(result.citations[0].revision,2);
});
