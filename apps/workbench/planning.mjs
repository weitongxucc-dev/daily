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

export function itemCommand(space, op, p, makeTask) {
  const items = (space.items ??= []);
  const actor = p.actorName || "我";
  const at = new Date().toISOString();
  function record(item, text, type = "event") {
    item.log.push({ id: randomUUID(), at, author: actor, type, text });
    item.updated = at;
    item.revision++;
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
        i.task === task.id &&
        (!i.privateOwner || i.privateOwner === (p.actorId || "owner")),
    );
    if (existing) return existing.id;
    const id = itemCommand(
      space,
      "item.create",
      {
        actorId: p.actorId,
        actorName: p.actorName,
        channel: task.channel,
        task: task.id,
        title: task.title,
        body: task.prompt,
        owner: task.assistant,
      },
      makeTask,
    );
    const item = find(items, id, "事项");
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
        source && !source.task ? source : null,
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
