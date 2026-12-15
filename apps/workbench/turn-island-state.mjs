import { pendingActions } from "./public/pending-actions.js";

export const quickReplyLimit = 280;
const recentFor = 15 * 60_000;
const stalledAfter = 4 * 60_000;
const attention = { write: "待审批 · 本机写入", approval: "待审批", question: "等你回复", handoff: "待本人操作", receipt: "待核对回执", collect: "待补采集卡" };
const relations = {
  upstream_of: "是上游", downstream_of: "是下游", operated_by: "由其操作",
  governed_by: "受其约束", uses_system: "使用系统", measured_by: "按其考核", blocks: "阻塞",
};
const order = ["write", "approval", "question", "handoff", "receipt", "collect", "failed", "done", "running"];
const time = (value) => Date.parse(value) || 0;
const line = (value = "") => value.trim().replace(/\s+/g, " ").slice(0, 240);

export function questionQuickReply(question) {
  if (!question || (question.kind && question.kind !== "ask")
    || !Array.isArray(question.options) || question.multiple || question.multiline)
    return false;
  return question.options.length <= 4;
}

export function validQuickAnswer(question, text) {
  return questionQuickReply(question) && typeof text === "string" &&
    (question.options.length
      ? question.options.includes(text)
      : text.trim().length > 0 && text.length <= quickReplyLimit && !/[\r\n\u2028\u2029]/.test(text));
}

export function turnIslandState(spaces, { now = Date.now(), actorId = "owner" } = {}) {
  const entries = [];
  const destinations = [];
  const runningBots = new Set();
  for (const space of spaces) {
    const { id: spaceId, name } = space;
    const teams = new Set((space.channels || []).filter(room => room.team?.members.includes(actorId)).map(room => "team:" + room.id));
    const visible = (row) => !row.privateOwner || row.privateOwner === actorId || teams.has(row.privateOwner);
    const tasks = new Map(space.tasks.filter(visible).map((task) => [task.id, task]));
    const bots = new Map(space.assistants.map((bot) => [bot.id, bot.name]));
    const versions = new Set([...tasks.values()].map((task) => task.versions?.at(-1)).filter(Boolean));
    const docs = new Map(space.docs.filter((doc) => versions.has(doc.id) && visible(doc)).map((doc) => [doc.id, doc]));
    const botName = (task) => bots.get(task?.assistant) || "工作台";
    function add(id, kind, task, title, summary, targetRoute, at, options = [], canQuickReply = false, key) {
      entries.push({ id, kind, botName: botName(task), title: line(title),
        summary: line(summary), canQuickReply, options, targetRoute: { space: spaceId, ...targetRoute }, at,
        ...(key && { key }) });
    }
    destinations.push({ space: spaceId, label: name + " / 资料库" });
    for (const loop of space.loops || []) {
      if (loop.deletedAt || loop.stage === "closed") continue;
      destinations.push({ space: spaceId, loop: loop.id, label: name + " / " + loop.title });
      for (const card of loop.collectionCards) {
        if (card.status !== "pending") continue;
        destinations.push({ space: spaceId, loop: loop.id, card: card.id,
          label: name + " / " + loop.title + " / " + (card.title || "现场采集卡") });
        add(card.id, "collect", tasks.get(card.sourceRunId), card.title || "现场采集卡", card.prompt,
          { view: "loop", id: loop.id, item: card.id }, time(loop.updatedAt));
      }
    }
    const nodes = new Map((space.enterpriseGraph?.nodes || []).map((node) => [node.id, node.title]));
    const pending = pendingActions({ ...space, tasks: [...tasks.values()] }, { id: actorId });
    for (const action of pending) {
      const source = tasks.get(action.task);
      if (action.kind !== "approval") {
        const q = action.kind === "question" ? source.question : null;
        add(action.item, action.kind, source, action.title, action.detail,
          { view: "session", id: source.id, item: action.item, ...(action.origin || action.kind === "receipt" ? { action: action.key } : {}) },
          time(action.at), q?.options || [], questionQuickReply(q), action.key);
        continue;
      }
      const proposal = space.pendingProposals.find(row => row.id === action.item);
      const relation = proposal.entity === "edge";
      const title = relation
        ? [nodes.get(proposal.from), relations[proposal.kind], nodes.get(proposal.to)].join(" · ")
        : proposal.title;
      const summary = proposal.description || proposal.detail?.definition || "允许后合入共享企业图谱";
      add(proposal.id, "approval", source, title, summary,
        { view: "approval", id: proposal.id, ...(action.origin && { action: action.key }) },
        time(proposal.createdAt), ["允许", "拒绝"], true, action.key);
    }
    for (const task of tasks.values()) {
      const route = { view: "session", id: task.id };
      const at = time(task.updated);
      const last = task.events?.at(-1)?.body;
      const autoPaused = task.status === "paused" && (task.stallReason ||
        /^(上次宿主在执行中退出|授权失效，已暂停执行)/.test(last || ""));
      const stalled = task.status === "running" && at > 0 && now - at >= stalledAfter;
      if (task.status === "failed" || stalled || autoPaused || task.status === "stalled") {
        add(task.id, "failed", task, task.title,
          stalled ? "已 4 分钟没有新进度" : last || "等待恢复", route, at);
      } else if (["running", "queued"].includes(task.status)) {
        runningBots.add(task.assistant || task.id);
        add(task.id, "running", task, task.title, last || (task.status === "queued" ? "等待执行" : "正在执行"), route, at);
      }
      const delivery = docs.get(task.versions?.at(-1));
      const delivered = time(delivery?.created);
      if (delivered > 0 && now >= delivered && now - delivered < recentFor) {
        const excerpt = delivery.body?.split(/\r?\n/).find((row) => row.trim() && !/^\s*#/.test(row));
        add(delivery.id, "done", task, task.title, excerpt || "已提交交付稿", route, delivered);
      }
    }
  }
  entries.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.at - a.at || a.id.localeCompare(b.id));
  const items = entries.map(({ at, ...item }) => item);
  const primary = items[0] || null;
  const pendingCount = items.filter((item) => Object.hasOwn(attention, item.kind)).length;
  const runningCount = runningBots.size;
  let status = "idle";
  let label = "暂无后台任务";
  if (pendingCount) {
    status = "needs_attention";
    label = attention[primary.kind] + " · " + primary.title;
  } else if (primary?.kind === "failed") {
    status = "failed_or_stalled";
    label = "执行异常 · " + primary.title;
  } else if (primary?.kind === "done") {
    status = "completed_recent";
    label = "刚完成 · " + primary.summary;
  } else if (runningCount) {
    status = "running";
    label = runningCount + " 个 Bot 推进中 · " + primary.summary;
  }
  return { status, label, primary, pendingCount, runningCount, items, destinations };
}
