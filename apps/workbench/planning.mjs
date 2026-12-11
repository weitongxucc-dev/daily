import { randomUUID } from "node:crypto";

const priorities = ["", "urgent", "high", "medium", "low"];
const open = ["todo", "doing", "review"];
function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}
function text(value, name, limit, optional = false) {
  requireValue(
    typeof value === "string" &&
      value.length <= limit &&
      (optional || value.trim()),
    name + "为空或过长",
  );
  return value.trim();
}
function find(rows, id, label) {
  const row = rows?.find((x) => x.id === id);
  requireValue(row, label + "已不存在");
  return row;
}
function values(s, p) {
  const title = text(p.title, "事项标题", 120),
    body = text(p.body ?? "", "说明", 16000, true);
  const owner = p.owner || "",
    due = p.due || "",
    priority = p.priority || "";
  requireValue(
    !owner ||
      owner === "owner" ||
      [...s.assistants, ...(s.members || [])].some((a) => a.id === owner),
    "负责人不属于当前空间",
  );
  requireValue(priorities.includes(priority), "优先级无效");
  if (due) {
    const date = new Date(due + "T12:00:00Z");
    requireValue(
      /^\d{4}-\d{2}-\d{2}$/.test(due) &&
        Number.isFinite(+date) &&
        date.toISOString().startsWith(due),
      "截止日期无效",
    );
  }
  requireValue(
    Array.isArray(p.labels ?? []) && (p.labels || []).length <= 16,
    "标签最多 16 个",
  );
  const labels = [...new Set((p.labels || []).map((x) => text(x, "标签", 32)))];
  return { title, body, owner, due, priority, labels };
}

export function linkReferencedItem(space, task, prompt, actor) {
  const refs = new Set(Array.from(prompt.matchAll(/(?<![\w-])T-(\d+)(?![\w-])/gi), (match) => Number(match[1])));
  if (refs.size !== 1) return;
  const item = space.items?.find((row) => refs.has(row.seq) && row.channel === task.channel &&
    (!row.privateOwner || row.privateOwner === (actor.actorId || "owner")));
  if (!item || item.task || item.delegation?.state === "pending" || !open.includes(item.status)) return;
  itemCommand(space, "item.link", { id: item.id, task: task.id, actorName: actor.actorName });
}

export function itemCommand(space, op, p, makeTask) {
  const items = (space.items ??= []);
  const actor = p.actorName || "我";
  const at = new Date().toISOString();
  function record(item, text, type = "event") {
    item.log.push({ id: randomUUID(), at, author: actor, type, text });
    item.updated = at;
    item.revision++;
  }
  if (op === "item.bulkMove") {
    requireValue(open.includes(p.status) || (p.status === "" && p.owner !== undefined),
      "请选择新的事项状态或负责人");
    if (p.owner !== undefined)
      requireValue(p.owner === "" || p.owner === "owner" ||
        [...space.assistants, ...(space.members || [])].some((row) => row.id === p.owner),
        "负责人不属于当前空间");
    requireValue(Array.isArray(p.selection) && p.selection.length > 0 && p.selection.length <= 100,
      "每次请选择 1 至 100 项");
    const seen = new Set();
    const rows = p.selection.map((entry) => {
      const row = items.find((item) => item.id === entry?.id);
      requireValue(row && (!row.privateOwner || row.privateOwner === (p.actorId || "owner")), "事项不可访问");
      requireValue(row.delegation?.state !== "pending" || p.owner === undefined || p.owner === row.owner,
        "请先撤销委派再更换负责人");
      requireValue(!seen.has(row.id), "同一事项不能重复选择");
      seen.add(row.id);
      requireValue(open.includes(row.status) && row.revision === entry.revision,
        "所选事项已更新，请重新核对");
      return row;
    });
    for (const row of rows) {
      const changes = [];
      if (p.status && row.status !== p.status) {
        row.status = p.status;
        changes.push("状态改为" + ({ todo: "待办", doing: "进行中", review: "待过目" })[p.status]);
      }
      if (p.owner !== undefined && row.owner !== p.owner) {
        row.owner = p.owner;
        const person = [...space.assistants, ...(space.members || [])].find((member) => member.id === p.owner);
        changes.push("负责人改为" + (person?.name || (p.owner ? "本机所有者" : "未分配")));
      }
      if (changes.length) record(row, changes.join("，"));
    }
    return rows.length;
  }
  if (op === "item.goalCreate") {
    const goals = (space.itemGoals ??= []);
    const title = text(p.title, "目标", 120);
    requireValue(!goals.some((g) => g.title === title), "目标已存在");
    const goal = {
      id: randomUUID(),
      title,
      criteria: text(p.criteria ?? "", "完成条件", 2000, true),
    };
    goals.push(goal);
    return goal.id;
  }
  if (op === "item.trackTask") {
    const task = find(space.tasks, p.task, "会话");
    const existing = items.find(
      (i) =>
        (i.task === task.id || i.sourceSession?.task === task.id || i.reviews?.some((r) => r.task === task.id)) &&
        (!i.privateOwner || i.privateOwner === (p.actorId || "owner")),
    );
    if (existing) return existing.id;
    const channel = find(space.channels, task.channel, "会话来源");
    const origin = channel.messages.find((message) => message.id === task.origin);
    const versions = task.versions || [];
    if (p.doc) requireValue(versions.includes(p.doc), "所选稿次不属于此会话");
    const doc = space.docs.find((row) => row.id === (p.doc || versions.at(-1)));
    const id = itemCommand(
      space,
      "item.create",
      {
        actorId: p.actorId,
        actorName: p.actorName,
        channel: channel.id,
        task: task.id,
        title: p.title ?? task.title.slice(0, 120),
        body: p.body ?? task.prompt.slice(0, 16000),
        owner: p.owner ?? task.assistant,
        priority: p.priority, due: p.due, labels: p.labels,
      },
      makeTask,
    );
    const item = find(items, id, "事项");
    // Sibling assistants can share an origin message but have independent sessions and drafts.
    item.message = origin?.id ?? null;
    item.sourceSession = { task: task.id, ...(doc ? { doc: doc.id, version: doc.version } : {}) };
    item.status =
      {
        accepted: "done",
        archived: "done",
        waiting: "review",
        review: "review",
        failed: "review",
      }[task.status] || "doing";
    return id;
  }
  if (op === "item.fromDelivery") {
    const doc = find(space.docs, p.doc, "交付稿"), task = find(space.tasks, doc.task, "来源会话");
    const channel = find(space.channels, task.channel, "频道");
    const actorId = p.actorId || "owner";
    requireValue([doc, task, channel].every((row) => !row.privateOwner || row.privateOwner === actorId), "交付稿不可访问");
    requireValue(task.versions.includes(doc.id) && doc.version === p.version, "请重新核对稿次");
    const lines = doc.body.split(/\r?\n/);
    requireValue(Array.isArray(p.lines) && p.lines.length > 0 && p.lines.length <= 30, "请选择 1 至 30 条");
    if (p.goal) find(space.itemGoals, p.goal, "目标");
    const selected = [...new Set(p.lines)].map((index) => {
      requireValue(Number.isInteger(index) && lines[index]?.trim(), "所选原文行无效");
      const body = lines[index].trim();
      return { index, ...values(space, { title: body.slice(0, 120), body: body.slice(0, 16000), owner: p.owner, due: p.due }) };
    });
    return selected.map(({ index, ...fields }) => {
      const existing = items.find((row) => row.sourceDelivery?.doc === doc.id && row.sourceDelivery.line === index);
      if (existing) return existing.id;
      const id = itemCommand(space, "item.create", { ...fields, channel: channel.id, actorId, actorName: actor });
      const item = find(items, id, "事项");
      item.sourceDelivery = { doc: doc.id, line: index, version: doc.version };
      item.privateOwner = doc.privateOwner || task.privateOwner || channel.privateOwner || null;
      if (p.goal) item.goal = p.goal;
      record(item, "来自第 " + doc.version + " 稿第 " + (index + 1) + " 行");
      return id;
    });
  }
  if (op === "item.viewCreate") {
    const owner = p.owner || "";
    requireValue(!owner || owner === "mine", "视角负责人无效");
    requireValue(
      ["", "todo", "doing", "review", "done", "canceled"].includes(p.status),
      "视角状态无效",
    );
    const view = {
      id: randomUUID(),
      author: p.actorId || "owner",
      title: text(p.title, "视角名称", 60),
      query: text(p.query ?? "", "关键词", 120, true),
      owner,
      status: p.status,
    };
    (space.itemViews ??= []).push(view);
    return view.id;
  }
  if (op === "item.ruleCreate") {
    const keyword = text(p.keyword, "关键词", 60);
    const rule = {
      id: randomUUID(),
      keyword,
      owner: find(
        [...space.assistants, ...(space.members || []), { id: "owner" }],
        p.owner,
        "负责人",
      ).id,
    };
    const rules = (space.itemRules ??= []);
    requireValue(
      !rules.some((r) => r.keyword.toLowerCase() === keyword.toLowerCase()),
      "关键词已有规则",
    );
    rules.push(rule);
    return rule.id;
  }
  if (op === "item.ruleRemove") {
    find(space.itemRules, p.id, "规则");
    space.itemRules = space.itemRules.filter((r) => r.id !== p.id);
    return p.id;
  }
  if (op === "item.import") {
    const channel = find(space.channels, p.channel, "频道");
    const source = new URL(text(p.url, "工单链接", 1800));
    requireValue(
      source.protocol === "https:" &&
        !source.search &&
        !source.hash &&
        !source.username &&
        !source.password &&
        /\/(?:issues?\/\d+|browse\/[\w-]+)\/?$/i.test(source.pathname),
      "请输入完整的 HTTPS 工单链接",
    );
    const url = source.href.replace(/\/$/, "");
    const title = text(p.title, "事项标题", 120);
    const existing = items.find(
      (i) =>
        i.channel === channel.id &&
        i.externalUrl === url &&
        (!i.privateOwner || i.privateOwner === (p.actorId || "owner")),
    );
    if (existing) {
      if (existing.title !== title) {
        existing.title = title;
        record(existing, "重新导入工单标题");
      }
      return existing.id;
    }
    const id = itemCommand(
      space,
      "item.create",
      {
        actorId: p.actorId,
        actorName: p.actorName,
        channel: channel.id,
        title,
      },
      makeTask,
    );
    find(items, id, "事项").externalUrl = url;
    return id;
  }
  if (op === "item.create") {
    const fields = values(space, p),
      channel = find(space.channels, p.channel, "频道");
    if (!fields.owner) {
      const validOwners = new Set([
        "owner",
        ...space.assistants.map((a) => a.id),
        ...(space.members || []).map((m) => m.id),
      ]);
      const body = (fields.title + "\n" + fields.body).toLowerCase();
      const rule = (space.itemRules || []).find(
        (r) =>
          validOwners.has(r.owner) && body.includes(r.keyword.toLowerCase()),
      );
      if (rule) fields.owner = rule.owner;
    }
    const origin = p.message
      ? find(channel.messages, p.message, "来源消息")
      : null;
    const task = p.task ? find(space.tasks, p.task, "会话") : null;
    if (origin) {
      const existing = items.find(
        (item) => item.channel === channel.id && item.message === origin.id,
      );
      if (existing) return existing.id;
    }
    const seq =
      (space.itemSequence ||
        items.reduce((max, i) => Math.max(max, i.seq), 0)) + 1;
    const item = {
      id: randomUUID(),
      seq,
      ...fields,
      status: "todo",
      channel: channel.id,
      message: origin?.id || null,
      task: task?.id || null,
      created: at,
      createdBy: actor,
      updated: at,
      revision: 0,
      log: [],
    };
    record(item, "创建了事项");
    items.unshift(item);
    space.itemSequence = seq;
    return item.id;
  }
  const item = find(items, p.id, "事项");
  if (p.expectedRevision !== undefined)
    requireValue(
      p.expectedRevision === item.revision,
      "事项已被更新，请重新打开后再试",
    );
  if (item.delegation?.state === "pending" &&
      (["item.link", "item.resolve", "item.dispatch", "item.update"].includes(op)))
    throw Error("请先撤销委派再修改事项或会话关联");
  switch (op) {
    case "item.goalLink":
      item.goal = p.goal ? find(space.itemGoals, p.goal, "目标").id : null;
      record(item, item.goal ? "关联了目标" : "移除了目标关联");
      break;
    case "item.update":
      Object.assign(item, values(space, p));
      record(item, "更新了事项资料");
      break;
    case "item.move": {
      requireValue(
        open.includes(item.status) && open.includes(p.status),
        "已结束的事项请先重新打开",
      );
      if (item.status === p.status) return item.id;
      item.status = p.status;
      record(
        item,
        { todo: "移到待办", doing: "移到进行中", review: "移到待过目" }[
          p.status
        ],
      );
      break;
    }
    case "item.resolve": {
      requireValue(open.includes(item.status), "事项已经结束");
      item.status = p.canceled === true ? "canceled" : "done";
      record(item, item.status === "done" ? "标记完成" : "取消了事项");
      break;
    }
    case "item.reopen":
      requireValue(
        ["done", "canceled"].includes(item.status),
        "此事项尚未结束",
      );
      item.status = "todo";
      record(item, "重新打开");
      break;
    case "item.comment":
      record(item, text(p.text, "评论", 4000), "comment");
      break;
    case "item.link": {
      item.task = p.task ? find(space.tasks, p.task, "会话").id : null;
      record(item, item.task ? "关联了会话" : "移除了会话关联");
      break;
    }
    case "item.dispatch": {
      requireValue(
        open.includes(item.status) && !item.task,
        "该事项已有会话或已结束",
      );
      const a = find(space.assistants, p.assistant, "助手");
      const channel = find(space.channels, item.channel, "频道");
      const source = item.message
        ? find(channel.messages, item.message, "来源消息")
        : null;
      const prompt = [item.title, item.body].filter(Boolean).join("\n\n");
      const task = makeTask(
        space,
        channel,
        a,
        prompt.length <= 16000 ? prompt : item.title,
        [],
        source,
        p,
      );
      if (prompt.length > 16000) task.notes.push(item.body);
      item.task = task.id;
      item.owner = a.id;
      item.status = "doing";
      record(item, "已派给" + a.name);
      return task.id;
    }
    default:
      throw new Error("未知事项操作");
  }
  return item.id;
}
