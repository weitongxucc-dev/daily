import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  exportGraph, graphSnapshot, graphTools, nodeKinds, proposeGraph, queryGraph, traceProcess,
} from "../enterprise-graph.mjs";
import { promptFor } from "../engines.mjs";
import { initial, runCommand } from "../model.mjs";

function scenario() {
  const state = initial(), space = state.spaces[0];
  const cmd = (op, fields) => runCommand(state, op, { space: space.id, actorId: "human", ...fields });
  const sourceDocId = cmd("doc.save", { title: "现场制度", body: "交接后的返工由当班岗位负责" });
  const evidenceRefs = [{ sourceDocId, location: "L4-9" }];
  const node = (kind, title, detail = {}) => cmd("graph.nodeSave", { kind, title, evidenceRefs, detail });
  const edge = (kind, from, to) => cmd("graph.edgeSave", { kind, from, to, evidenceRefs });
  return { space, cmd, evidenceRefs, node, edge };
}

test("六类事实节点、显性与隐性制度、带环的有向上下游查询及导出", () => {
  const { space, cmd, node, edge, evidenceRefs } = scenario();
  const role = node("role", "当班负责人", { responsibilities: "核对分母" });
  const receive = node("process", "收件", { operator: "当班负责人", system: "登记系统", actualDuration: "2 分钟" });
  const confirm = node("process", "复核");
  const close = node("process", "登记完成");
  const end = node("process", "复盘");
  const rule = node("rule", "交接后才登记", { classification: "implicit", conflictsWithOfficialRule: true });
  const system = node("system_form", "登记台账", { system: "内部系统", form: "工单表" });
  const kpi = node("kpi", "按时登记率", { definition: "按时 / 全量", baseline: "60%" });
  node("term", "挂单", { definition: "有效但待登记的工单" });
  edge("upstream_of", receive, confirm);
  edge("downstream_of", close, confirm);
  edge("blocks", close, end);
  edge("upstream_of", end, confirm);
  edge("operated_by", confirm, role);
  edge("governed_by", confirm, rule);
  edge("uses_system", confirm, system);
  const measured = edge("measured_by", confirm, kpi);
  const snapshot = graphSnapshot(space);
  assert.deepEqual([...new Set(snapshot.nodes.map((node) => node.kind))].sort(), [...nodeKinds].sort());
  assert.ok(snapshot.nodes.every((node) => node.confirmedByHuman && node.evidenceRefs[0].sourceTitle === "现场制度"));
  const trace = traceProcess(snapshot, { nodeId: confirm, direction: "downstream" });
  assert.deepEqual(trace.upstream, []);
  assert.deepEqual(trace.downstream, [{ id: close, distance: 1 }, { id: end, distance: 2 }]);
  assert.ok(trace.nodes.some((node) => node.id === role));
  const above = traceProcess(snapshot, { nodeId: confirm, direction: "upstream", depth: 1 });
  assert.deepEqual(above.upstream.map((entry) => entry.id), [receive, end]);
  assert.equal(queryGraph(snapshot, { kind: "rule", query: "交接" }).nodes[0].detail.conflictsWithOfficialRule, true);
  assert.deepEqual(JSON.parse(exportGraph(snapshot, "json")), snapshot);
  assert.match(exportGraph(snapshot, "markdown"), /现场制度 · L4-9/);
  cmd("graph.edgeSave", { id: measured, expectedRevision: 1, kind: "measured_by", from: close, to: kpi, evidenceRefs });
  assert.equal(space.enterpriseGraph.edges.find((edge) => edge.id === measured).from, close);
  assert.throws(() => cmd("graph.nodeSave", {
    id: confirm, expectedRevision: 0, kind: "process", title: "旧版编辑", evidenceRefs,
  }), /已更新/);
});

test("Agent 提案待人工审阅，同批失败不污染图谱，确认或驳回由独立命令处理", () => {
  const { space, cmd, evidenceRefs } = scenario();
  const entry = { kind: "term", title: "首单", detail: { definition: "客户首次提交" }, evidenceRefs };
  assert.throws(() => proposeGraph(space, [entry, { ...entry, kind: "unknown" }]), /节点类别/);
  assert.equal(space.pendingProposals.length, 0);
  const [pending, rejected] = proposeGraph(space, [
    { ...entry, confirmedByHuman: true },
    { ...entry, title: "需驳回" },
  ], { sourceRunId: "run-01" });
  assert.equal(space.pendingProposals[0].confirmedByHuman, false);
  assert.equal(space.pendingProposals[0].sourceRunId, "run-01");
  assert.deepEqual(graphSnapshot(space).nodes, []);
  const id = cmd("graph.confirm", { id: pending });
  cmd("graph.reject", { id: rejected });
  assert.deepEqual(space.pendingProposals, []);
  assert.deepEqual(graphSnapshot(space).nodes.map((node) => node.id), [id]);
  assert.equal(space.enterpriseGraph.nodes[0].confirmedBy, "human");
  const prompt = promptFor({
    role: "诊断参谋", memory: "", fde: { title: "企业问题" },
    graphAvailable: true, graphProposalsAllowed: true,
    prompt: "判断资料是否齐全", notes: [], inputs: [],
  }, "");
  assert.match(prompt, /"collect"/);
  assert.match(prompt, /"graphProposals"/);
  assert.match(prompt, /daily_graph_process_trace/);
});

test("标准 MCP stdio 握手、工具列表及三类只读查询端到端，仅返回确认数据", async () => {
  const { space, node, edge, evidenceRefs } = scenario();
  const start = node("process", "开始登记");
  const end = node("process", "结束登记");
  node("term", "首检", { definition: "首次检查" });
  edge("upstream_of", start, end);
  proposeGraph(space, [{ kind: "term", title: "待确认数据", evidenceRefs }]);
  const directory = mkdtempSync(join(tmpdir(), "daily-graph-mcp-"));
  const snapshot = join(directory, "snapshot.json");
  writeFileSync(snapshot, JSON.stringify(graphSnapshot(space)));
  const child = spawn(process.execPath, [
    fileURLToPath(new URL("../mcp-worker.mjs", import.meta.url)), "enterprise-graph", snapshot,
  ], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const closed = once(child, "close");
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const frames = lines[Symbol.asyncIterator]();
  const send = (frame) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...frame }) + "\n");
  let next = 0;
  async function request(method, params) {
    const id = ++next;
    send({ id, method, params });
    const response = JSON.parse((await frames.next()).value);
    assert.equal(response.id, id);
    return response;
  }
  async function call(name, args) {
    const response = await request("tools/call", { name, arguments: args });
    assert.ok(!response.error, response.error?.message);
    return JSON.parse(response.result.content[0].text);
  }
  try {
    const hello = await request("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "test", version: "1" }, capabilities: {} });
    assert.equal(hello.result.protocolVersion, "2025-06-18");
    send({ method: "notifications/initialized" });
    const { result } = await request("tools/list");
    assert.deepEqual(result.tools, graphTools);
    assert.ok(result.tools.every((tool) => tool.annotations.readOnlyHint));
    const query = await call("daily_graph_query", { kind: "process", query: "登记" });
    assert.equal(query.nodes.length, 2);
    const trace = await call("daily_graph_process_trace", { nodeId: start, direction: "downstream" });
    assert.deepEqual(trace.downstream, [{ id: end, distance: 1 }]);
    const glossary = await call("daily_graph_glossary", {});
    assert.deepEqual(glossary.nodes.map((node) => node.title), ["首检"]);
    const write = await request("tools/call", { name: "daily_graph_write", arguments: {} });
    assert.ok(write.error);
    const foreign = await request("tools/call", { name: "daily_graph_query", arguments: { space: "foreign" } });
    assert.ok(foreign.error);
  } finally {
    lines.close();
    child.stdin.end();
    assert.equal((await closed)[0], 0);
    rmSync(directory, { recursive: true, force: true });
  }
});
