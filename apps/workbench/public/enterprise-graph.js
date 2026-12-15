import { userError } from "./user-error.js";
const nodeNames = {
  role: "岗位职责", process: "流程步骤", rule: "制度约束",
  system_form: "系统与表单", kpi: "业务指标", term: "专有名词",
};
const edgeNames = {
  upstream_of: "是上游", downstream_of: "是下游", operated_by: "由其操作",
  governed_by: "受其约束", uses_system: "使用系统", measured_by: "按其考核", blocks: "阻塞",
};
const fieldNames = {
  responsibilities: "岗位职责", operator: "操作人", system: "业务系统", actualDuration: "实际耗时",
  classification: "制度类别", conflictsWithOfficialRule: "与正式制度冲突",
  form: "表单", definition: "口径或释义", baseline: "业务基线",
};
const details = {
  role: ["responsibilities"], process: ["operator", "system", "actualDuration"],
  rule: ["classification", "conflictsWithOfficialRule"], system_form: ["system", "form"],
  kpi: ["definition", "baseline"], term: ["definition"],
};
const views = [
  ["process", "流程图谱"], ["rule", "制度与隐性约束"],
  ["term", "专有名词词典"], ["proposals", "待确认提案"],
];

export function graphPages({ S, state, esc, button: btn, ib, sideHead, select, modal, cmd, render, toast }) {
  const routes = new Map();
  const panel = () => {
    const id = S().id;
    if (!routes.has(id)) routes.set(id, { kind: "process", q: "", root: "", trace: null });
    return routes.get(id);
  };
  const graph = () => S().enterpriseGraph || { nodes: [], edges: [] };
  const drafts = () => S().pendingProposals || [];
  const write = () => state().actorRole !== "viewer";
  const text = (label, key, value = "", max = 120, required = false) =>
    "<label>" + esc(label) + '<input name="' + key + '" value="' + esc(value) +
    '" maxlength="' + max + '"' + (required ? " required" : "") + "></label>";
  const asideError = '<p class="fde-error" data-form-error role="alert"></p>';
  const sharedDocs = () => S().docs.filter((doc) => !doc.privateOwner);
  const source = ({ sourceDocId, location }) => {
    const doc = sharedDocs().find((row) => row.id === sourceDocId);
    return doc ? btn(esc(doc.title + " · " + location), "doc", sourceDocId, "quote") : "";
  };
  const sources = (refs) => refs.length
    ? '<div class="fde-sources">' + refs.map(source).join("") + "</div>" : "";
  function nodeButton(id) {
    const node = graph().nodes.find((row) => row.id === id);
    if (!node) return "";
    return btn(esc(node.title), "graph.focus", id, "textbtn");
  }
  function side() {
    return sideHead("企业图谱") + '<nav class="fde-list" aria-label="图谱视图">' +
      views.map(([id, title]) => '<button type="button" class="desk-room room' +
        (panel().kind === id ? " selected" : "") + '" data-act="graph.view" data-id="' + id +
        '"><span><b>' + esc(title) + "</b>" +
        (id === "proposals" && drafts().length ? "<small>" + drafts().length + " 项待确认</small>" : "") +
        "</span></button>").join("") + "</nav>";
  }
  function nodeDetails(node) {
    return '<div class="fde-meta"><strong>' + esc(node.title) + "</strong><small>" +
      esc(nodeNames[node.kind]) + "</small></div>" +
      (node.description ? '<p class="fde-text">' + esc(node.description) + "</p>" : "") +
      '<dl class="fde-facts">' + Object.entries(node.detail).filter(([, value]) => value)
        .map(([key, value]) => {
          const shown = key === "classification" ? (value === "implicit" ? "隐性约束" : "显性制度")
            : key === "conflictsWithOfficialRule" ? "有冲突" : value;
          return "<dt>" + esc(fieldNames[key]) + "</dt><dd>" + esc(shown) + "</dd>";
        }).join("") + "</dl>" + sources(node.evidenceRefs);
  }
  function edges(rows, editable = true) {
    return '<ul class="fde-rows">' + rows.map((edge) =>
      '<li><div class="fde-relation">' + nodeButton(edge.from) + "<span>" +
      esc(edgeNames[edge.kind]) + "</span>" + nodeButton(edge.to) +
      (write() && editable ? btn("编辑关系", "graph.edgeEdit", edge.id, "textbtn") : "") +
      "</div>" + sources(edge.evidenceRefs) + "</li>").join("") + "</ul>";
  }
  function pending() {
    return drafts().map((row) => '<article class="fde-graph-row" id="graph-proposal-' + esc(row.id) + '">' +
      (row.entity === "node" ? nodeDetails(row) : edges([row], false)) +
      (row.sourceRunId && S().tasks.some((task) => task.id === row.sourceRunId)
        ? btn("查看来源会话", "task", row.sourceRunId, "textbtn") : "") +
      (write() ? '<div class="fde-row-actions">' + btn("驳回", "graph.reject", row.id) +
        btn("确认合入", "graph.confirm", row.id, "btn primary") + "</div>" : "") +
      "</article>").join("") || '<p class="fde-muted">新的助手提案会在这里等待确认。</p>';
  }
  function tracePanel(view) {
    if (!view.root) return "";
    const node = graph().nodes.find((entry) => entry.id === view.root);
    if (!node) return "";
    const trace = view.trace;
    return '<aside data-fde-scroll="trace" class="fde-trace" aria-label="上下游关系"><header class="fde-panelhead"><div><h2>' +
      esc(node.title) + "</h2><small>上下游关系</small></div>" +
      ib("close", "关闭追溯", "graph.closeTrace") + "</header>" +
      '<div class="fde-pad">' + nodeDetails(node) +
      (view.loading ? '<p role="status">正在查询上下游…</p>' : "") +
      (view.error ? '<p class="fde-error" role="alert">' + esc(view.error) + "</p>" + btn("重新查询", "graph.focus", node.id) : "") +
      (trace ? [["upstream", "上游"], ["downstream", "下游"]].map(([key, label]) =>
        "<section><h3>" + label + "</h3>" + (trace[key].length
          ? '<ul class="fde-rows">' + trace[key].map(({ id, distance }) =>
            "<li>" + nodeButton(id) + "<small>" + distance + " 步</small></li>").join("") + "</ul>"
          : '<p class="fde-muted">暂无已确认节点。</p>') + "</section>").join("") +
        (trace.edges.length ? "<section><h3>相关关系</h3>" + edges(trace.edges) + "</section>" : "") +
        (trace.truncated ? '<p class="fde-muted">节点较多，可以选择分支继续追溯。</p>' : "") : "") +
      "</div></aside>";
  }
  function main() {
    const view = panel();
    const { nodes, edges: relations } = graph();
    const q = view.q.trim().toLocaleLowerCase();
    const visible = nodes.filter((node) =>
      (view.kind === "process" ? !["term", "rule"].includes(node.kind) : node.kind === view.kind) &&
      (!q || [node.title, node.description, ...Object.values(node.detail)]
        .some((value) => String(value).toLocaleLowerCase().includes(q))),
    );
    const query = new URLSearchParams({ space: S().id }).toString();
    const proposals = view.kind === "proposals";
    const showingTrace = !proposals && view.root;
    return '<header class="panehead">' + ib("menu", "切换图谱栏目", "sidebar") +
      '<div><h1>' + esc(views.find(([id]) => id === view.kind)[1]) + "</h1><small>" +
      esc(S().name) + '</small></div><div class="headright">' +
      (write() && !proposals ? btn("新增节点", "graph.nodeAdd") +
        (nodes.length > 1 ? btn("添加关系", "graph.edgeAdd") : "") : "") + "</div></header>" +
      '<div data-fde-scroll="workspace" class="fde-workgrid' + (showingTrace ? " with-diagnosis" : "") + '">' +
      '<div data-fde-scroll="main" class="fde-loop-canvas scrollarea"><div class="fde-pad">' +
      (proposals ? pending() :
        '<div class="fde-graph-toolbar"><label class="desk-query"><input id="enterpriseGraphQuery" type="search" ' +
        'aria-label="搜索图谱" placeholder="搜索图谱" value="' + esc(view.q) + '"></label>' +
        '<a class="btn" href="/api/graph/export?' + esc(query + "&format=markdown") + '">导出 Markdown</a>' +
        '<a class="btn" href="/api/graph/export?' + esc(query + "&format=json") + '">导出 JSON</a></div>' +
        (visible.map((node) => '<article class="fde-graph-row">' + nodeDetails(node) +
          '<div class="fde-row-actions">' + btn("追溯上下游", "graph.focus", node.id) +
          (write() ? btn("编辑节点", "graph.nodeEdit", node.id) : "") + "</div></article>").join("") ||
          '<p class="fde-muted">' + (q ? "没有找到匹配的节点。" : !write() ? "这里还没有可见记录，请联系空间编辑者。" :
            sharedDocs().length ? "点「新增节点」，把业务步骤和原文出处关联起来。" : "先在资料库添加共享原文，再新增节点。") + "</p>") +
        (view.kind === "process" && relations.length
          ? '<section class="fde-section"><h2>节点关系</h2>' +
            edges(relations.filter((edge) => !q || visible.some((node) =>
              node.id === edge.from || node.id === edge.to))) + "</section>" : "")
      ) + "</div></div>" + (showingTrace ? tracePanel(view) : "") + "</div>";
  }
  function refRow(ref = {}) {
    return '<div class="fde-form-pair">' + select("来源资料", "refDoc",
      [["", "选择共享资料"], ...sharedDocs().map((doc) => [doc.id, doc.title])], ref.sourceDocId) +
      text("原文位置", "refLocation", ref.location, 200) + "</div>";
  }
  function refs(rows) {
    return '<fieldset id="fde-graph-refs"><legend>原文来源</legend>' +
      (rows.length ? rows : [{}]).map(refRow).join("") +
      btn("添加出处", "graph.refAdd", "", "textbtn") + "</fieldset>";
  }
  function readRefs(form) {
    const locations = form.getAll("refLocation");
    return form.getAll("refDoc").map((sourceDocId, i) => ({ sourceDocId, location: locations[i] }))
      .filter((ref) => ref.sourceDocId || ref.location.trim());
  }
  function nodeModal(kind, row = null) {
    const fields = details[kind].map((key) => {
      const value = row?.detail[key];
      if (key === "classification")
        return select("制度类别", key, [["official", "显性制度"], ["implicit", "隐性约束"]], value);
      if (key === "conflictsWithOfficialRule")
        return '<label><input type="checkbox" name="' + key + '"' + (value ? " checked" : "") + "> 与正式制度冲突</label>";
      return text(fieldNames[key], key, value, 2000);
    }).join("");
    modal(row ? "编辑图谱节点" : "新增" + nodeNames[kind],
      text("节点名称", "title", row?.title, 120, true) +
      '<label>说明<textarea name="description" rows="3" maxlength="4000">' + esc(row?.description) +
      "</textarea></label>" + fields + refs(row?.evidenceRefs || []) + asideError,
    (f) => cmd("graph.nodeSave", {
      id: row?.id, expectedRevision: row?.revision, kind,
      title: f.get("title"), description: f.get("description"),
      detail: Object.fromEntries(details[kind].map((key) =>
        [key, key === "conflictsWithOfficialRule" ? f.has(key) : f.get(key)])),
      evidenceRefs: readRefs(f),
    }));
  }
  function edgeModal(row = null) {
    const options = graph().nodes.map((node) => [node.id, node.title + " · " + nodeNames[node.kind]]);
    modal(row ? "编辑节点关系" : "添加节点关系",
      select("起点", "from", options, row?.from) +
      select("关系方向", "kind", Object.entries(edgeNames), row?.kind) +
      select("终点", "to", options, row?.to || options[1]?.[0]) +
      refs(row?.evidenceRefs || []) + asideError,
    (f) => cmd("graph.edgeSave", {
      id: row?.id, expectedRevision: row?.revision, kind: f.get("kind"),
      from: f.get("from"), to: f.get("to"), evidenceRefs: readRefs(f),
    }));
  }
  async function focus(id) {
    const view = panel(), space = S().id;
    view.root = id;
    view.trace = null;
    view.loading = true;
    view.error = "";
    const generation = Symbol();
    view.traceRequest = generation;
    render();
    try {
      const response = await fetch("/api/graph/trace?" + new URLSearchParams({ space, node: id }), { signal: AbortSignal.timeout(12000) });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      if (view.traceRequest === generation) view.trace = result;
    } catch (error) {
      if (view.traceRequest === generation) view.error = error.name === "TimeoutError"
        ? "查询超时，请重新查询。" : "无法读取上下游关系，请检查连接或访问权限。";
    } finally {
      if (view.traceRequest === generation) {
        view.loading = false;
        if (S().id === space && location.hash === "#graph") render();
      }
    }
  }
  async function act(name, id) {
    switch (name) {
      case "graph.view":
        Object.assign(panel(), { kind: id, q: "", root: "", loading: false, traceRequest: null, trace: null });
        document.body.classList.remove("menuopen");
        render();
        break;
      case "graph.focus": return focus(id);
      case "graph.closeTrace":
        Object.assign(panel(), { root: "", loading: false, traceRequest: null, trace: null });
        render(); break;
      case "graph.nodeAdd":
        if (!sharedDocs().length) throw Error("请先在资料库添加可引用的共享资料");
        if (["rule", "term"].includes(panel().kind)) return nodeModal(panel().kind);
        modal("选择节点类别", Object.entries(nodeNames).map(([kind, title]) =>
          btn(esc(title), "graph.nodeKind", kind)).join(" "));
        break;
      case "graph.nodeKind": nodeModal(id); break;
      case "graph.nodeEdit": {
        const row = graph().nodes.find((node) => node.id === id);
        nodeModal(row.kind, row);
        break;
      }
      case "graph.edgeAdd": edgeModal(); break;
      case "graph.edgeEdit": edgeModal(graph().edges.find((edge) => edge.id === id)); break;
      case "graph.refAdd": {
        const container = document.getElementById("fde-graph-refs");
        if (container.querySelectorAll("select").length >= 30) throw Error("每条图谱记录最多关联 30 处原文");
        const button = container.querySelector('[data-act="graph.refAdd"]');
        button.insertAdjacentHTML("beforebegin", refRow());
        button.previousElementSibling.querySelector("select").focus();
        break;
      }
      case "graph.reject":
      case "graph.confirm": {
        const confirm = name === "graph.confirm";
        const row = drafts().find((proposal) => proposal.id === id);
        modal(confirm ? "确认合入企业图谱？" : "驳回图谱提案？",
          (row.entity === "node" ? nodeDetails(row) : edges([row], false)) + asideError, async () => {
            await cmd(name, { id });
            toast(confirm ? "已合入企业图谱" : "已驳回提案");
          }, confirm ? "确认合入" : "驳回");
        break;
      }
    }
  }
  return {
    side, main, act,
    input(el) {
      if (el.id !== "enterpriseGraphQuery") return;
      panel().q = el.value;
      render();
    },
  };
}
