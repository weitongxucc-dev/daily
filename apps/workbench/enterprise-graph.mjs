import { randomUUID } from "node:crypto";
import { evidenceRef, fdeList, fdeText, findFde, requireFde } from "./fde-loops.mjs";

export const nodeKinds = ["role", "process", "rule", "system_form", "kpi", "term"];
export const edgeKinds = [
  "upstream_of", "downstream_of", "operated_by", "governed_by",
  "uses_system", "measured_by", "blocks",
];
const fields = {
  role: ["responsibilities"],
  process: ["operator", "system", "actualDuration"],
  rule: ["classification", "conflictsWithOfficialRule"],
  system_form: ["system", "form"],
  kpi: ["definition", "baseline"],
  term: ["definition"],
};

export function initializeGraph(space) {
  space.enterpriseGraph ??= { nodes: [], edges: [] };
  space.pendingProposals ??= [];
}

function refs(space, input, required) {
  const entries = fdeList(input ?? [], "原文来源", 30).map((ref) => evidenceRef(space, ref));
  requireFde(!required || entries.length, "请至少关联一条原文来源");
  return entries;
}

function nodeFields(space, input) {
  requireFde(nodeKinds.includes(input?.kind), "节点类别无效");
  const detail = {};
  for (const key of fields[input.kind]) {
    const value = input.detail?.[key];
    if (key === "classification") {
      detail[key] = value ?? "official";
      requireFde(["official", "implicit"].includes(detail[key]), "制度类别无效");
    } else if (key === "conflictsWithOfficialRule") {
      requireFde(value === undefined || typeof value === "boolean", "制度冲突标记无效");
      detail[key] = value === true;
    } else {
      detail[key] = fdeText(value ?? "", key, 2000, true);
    }
  }
  return {
    kind: input.kind,
    title: fdeText(input.title, "节点名称", 120),
    description: fdeText(input.description ?? "", "节点说明", 4000, true),
    detail,
    evidenceRefs: refs(space, input.evidenceRefs, true),
  };
}

function edgeFields(space, input) {
  requireFde(edgeKinds.includes(input?.kind), "关系类别无效");
  const graph = space.enterpriseGraph;
  const from = findFde(graph.nodes, input.from, "起点").id;
  const to = findFde(graph.nodes, input.to, "终点").id;
  requireFde(from !== to, "请选择不同的起点和终点");
  return {
    kind: input.kind, from, to,
    evidenceRefs: refs(space, input.evidenceRefs, false),
  };
}

function save(space, entity, input, actorId, id) {
  const rows = entity === "node" ? space.enterpriseGraph.nodes : space.enterpriseGraph.edges;
  const row = id ? findFde(rows, id, "图谱条目") : { id: randomUUID(), revision: 0 };
  if (id) requireFde(input.expectedRevision === row.revision, "图谱条目已更新，请重新打开");
  const values = entity === "node" ? nodeFields(space, input) : edgeFields(space, input);
  if (entity === "edge")
    requireFde(!rows.some((edge) => edge.id !== row.id &&
      edge.kind === values.kind && edge.from === values.from && edge.to === values.to),
    "该关系已存在");
  Object.assign(row, values, {
    confirmedByHuman: true,
    confirmedBy: actorId || "owner",
    confirmedAt: new Date().toISOString(),
    revision: row.revision + 1,
  });
  if (!id) rows.push(row);
  return row.id;
}

export function proposeGraph(space, entries, provenance = {}) {
  initializeGraph(space);
  const batch = fdeList(entries, "图谱提案", 30).map((entry) => {
    const entity = entry?.entity ?? "node";
    requireFde(["node", "edge"].includes(entity), "提案实体无效");
    const draft = entity === "node" ? nodeFields(space, entry) : edgeFields(space, entry);
    if (entity === "edge") requireFde(draft.evidenceRefs.length, "请至少关联一条原文来源");
    return {
      id: randomUUID(), entity, ...draft, confirmedByHuman: false,
      createdAt: new Date().toISOString(), ...provenance,
    };
  });
  space.pendingProposals.push(...batch);
  return batch.map((entry) => entry.id);
}

export function graphCommand(space, op, input) {
  initializeGraph(space);
  switch (op) {
    case "graph.nodeSave":
      return save(space, "node", input, input.actorId, input.id);
    case "graph.edgeSave":
      return save(space, "edge", input, input.actorId, input.id);
    case "graph.propose":
      return proposeGraph(space, [input], { proposedBy: input.actorId || "owner" })[0];
    case "graph.confirm":
    case "graph.reject": {
      const proposal = findFde(space.pendingProposals, input.id, "待确认提案");
      const id = op === "graph.confirm"
        ? save(space, proposal.entity, proposal, input.actorId)
        : proposal.id;
      space.pendingProposals.splice(space.pendingProposals.indexOf(proposal), 1);
      return id;
    }
    default:
      throw new Error("未知的企业图谱操作");
  }
}

export function graphSnapshot(space) {
  const graph = space.enterpriseGraph;
  const sourceDocs = new Map(space.docs.filter((doc) => !doc.privateOwner).map((doc) => [doc.id, doc.title]));
  const decorate = (row) => ({
    ...row,
    evidenceRefs: row.evidenceRefs
      .filter((ref) => sourceDocs.has(ref.sourceDocId))
      .map((ref) => ({ ...ref, sourceTitle: sourceDocs.get(ref.sourceDocId) })),
  });
  return {
    nodes: (graph?.nodes || []).filter((node) => node.confirmedByHuman === true).map(decorate),
    edges: (graph?.edges || []).filter((edge) => edge.confirmedByHuman === true).map(decorate),
  };
}

function incident(graph, ids) {
  return graph.edges.filter((edge) => ids.has(edge.from) || ids.has(edge.to));
}

export function queryGraph(graph, input = {}) {
  const query = fdeText(input.query ?? "", "查询词", 200, true).toLocaleLowerCase();
  requireFde(!input.kind || nodeKinds.includes(input.kind), "节点类别无效");
  const offset = input.offset ?? 0;
  requireFde(Number.isSafeInteger(offset) && offset >= 0, "查询偏移须为非负整数");
  const matches = graph.nodes.filter((node) =>
    (!input.kind || node.kind === input.kind) &&
    (!input.nodeId || node.id === input.nodeId) &&
    (!query || [node.title, node.description, ...Object.values(node.detail)]
      .some((value) => String(value).toLocaleLowerCase().includes(query))),
  );
  const nodes = matches.slice(offset, offset + 25);
  const edges = incident(graph, new Set(nodes.map((node) => node.id)));
  return {
    nodes, edges: edges.slice(0, 100),
    total: matches.length, truncatedEdges: edges.length > 100,
  };
}

export function traceProcess(graph, input) {
  const start = findFde(graph.nodes, input?.nodeId, "起始节点");
  const direction = input.direction ?? "both", depth = input.depth ?? 4;
  requireFde(["upstream", "downstream", "both"].includes(direction), "追溯方向无效");
  requireFde(Number.isInteger(depth) && depth >= 0 && depth <= 12, "追溯深度须在 0 至 12 之间");
  const upstream = new Map(), downstream = new Map();
  function connect(map, from, to) {
    if (!map.has(from)) map.set(from, []);
    map.get(from).push(to);
  }
  for (const edge of graph.edges) {
    if (!["upstream_of", "downstream_of", "blocks"].includes(edge.kind)) continue;
    const [from, to] = edge.kind === "downstream_of" ? [edge.to, edge.from] : [edge.from, edge.to];
    connect(downstream, from, to);
    connect(upstream, to, from);
  }
  function walk(adjacent) {
    const found = new Set([start.id]), queue = [{ id: start.id, distance: 0 }];
    for (const { id, distance } of queue) {
      if (distance >= depth) continue;
      for (const next of adjacent.get(id) || []) {
        if (found.has(next)) continue;
        if (queue.length >= 100) { truncated = true; break; }
        found.add(next);
        queue.push({ id: next, distance: distance + 1 });
      }
    }
    return queue.slice(1);
  }
  let truncated = false;
  const before = direction === "downstream" ? [] : walk(upstream);
  const after = direction === "upstream" ? [] : walk(downstream);
  const traceIds = new Set([start.id, ...before.map((node) => node.id), ...after.map((node) => node.id)]);
  const edges = incident(graph, traceIds).filter((edge) =>
    !["upstream_of", "downstream_of", "blocks"].includes(edge.kind) ||
    (traceIds.has(edge.from) && traceIds.has(edge.to)),
  );
  const shownEdges = edges.slice(0, 200);
  const included = new Set([...traceIds, ...shownEdges.flatMap((edge) => [edge.from, edge.to])]);
  return {
    root: start.id, upstream: before, downstream: after, edges: shownEdges,
    nodes: graph.nodes.filter((node) => included.has(node.id)),
    truncated: truncated || shownEdges.length < edges.length,
  };
}

export function exportGraph(graph, format) {
  requireFde(["json", "markdown"].includes(format), "导出格式无效");
  if (format === "json") return JSON.stringify(graph, null, 2);
  const names = new Map(graph.nodes.map((node) => [node.id, node.title]));
  const sources = (refs) => refs.map((ref) =>
    "  - " + (ref.sourceTitle || ref.sourceDocId) + " · " + ref.location);
  return [
    "# 企业流程图谱",
    ...graph.nodes.flatMap((node) => [
      "", "## " + node.title + " · " + node.kind, node.description,
      ...Object.entries(node.detail).filter(([, value]) => value).map(([key, value]) => "- " + key + " · " + value),
      ...sources(node.evidenceRefs),
    ]),
    "", "## 关系",
    ...graph.edges.flatMap((edge) => [
      "- " + names.get(edge.from) + " → " + names.get(edge.to) + " · " + edge.kind,
      ...sources(edge.evidenceRefs),
    ]),
  ].join("\n");
}

const stringInput = { type: "string" };
const paging = { query: stringInput, offset: { type: "integer", minimum: 0 } };
function readonlyTool(name, description, properties, required = []) {
  return {
    name, description,
    inputSchema: { type: "object", properties, required, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  };
}
export const graphTools = [
  readonlyTool("daily_graph_query", "按关键词、节点类别或 ID 查询本企业已确认的节点与关系。", {
    ...paging, nodeId: stringInput, kind: { type: "string", enum: nodeKinds },
  }),
  readonlyTool("daily_graph_process_trace", "从节点追溯本企业的上下游步骤和约束。", {
    nodeId: stringInput, direction: { type: "string", enum: ["both", "upstream", "downstream"] },
    depth: { type: "integer", minimum: 0, maximum: 12 },
  }, ["nodeId"]),
  readonlyTool("daily_graph_glossary", "按关键词检索本企业已确认的术语。", paging),
];

export function callGraphTool(graph, name, input = {}) {
  const tool = graphTools.find((entry) => entry.name === name);
  requireFde(tool && input && typeof input === "object" && !Array.isArray(input), "未知图谱工具或参数无效");
  const { properties, required } = tool.inputSchema;
  requireFde(Object.keys(input).every((key) => Object.hasOwn(properties, key) &&
    (properties[key].type === "string" ? typeof input[key] === "string" : Number.isSafeInteger(input[key]))) &&
    required.every((key) => Object.hasOwn(input, key)), "图谱查询参数无效");
  if (name === "daily_graph_query") return queryGraph(graph, input);
  if (name === "daily_graph_process_trace") return traceProcess(graph, input);
  return queryGraph(graph, { ...input, kind: "term" });
}
