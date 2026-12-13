import { responseTimeEvidence } from "./response-time.mjs";
import { bindTurnModel, freezeModel } from "./model-selection.mjs";
import { canPlanTeam, teamSignature, grantRevision } from "./public/team-plans.js";

function ensure(ok, text) {
  if (!ok) throw Error(text);
}
const closed = new Set(["completed", "revoked", "canceled"]);
const assistant = (s, id) => s.assistants.find((a) => a.id === id);
const document = (s, id) => s.docs.find((d) => d.id === id);
const task = (s, id) => s.tasks.find((t) => t.id === id);
const writer = (s, room, id) =>
  room.team?.members.includes(id) &&
  (id === "owner" || s.members?.some((m) => m.id === id && m.role !== "viewer"));

function validGrant(s, room, entry, step) {
  const bot = assistant(s, step.assistant);
  return (
    bot &&
    (bot.profileRevision || 0) === step.profileRevision &&
    room.team.assistants.includes(bot.id) &&
    step.docs.every(({ id, revision }) => {
      const d = document(s, id);
      return (
        d &&
        entry.docs?.includes(id) &&
        !d.deletedAt &&
        (!d.privateOwner || d.privateOwner === room.privateOwner) &&
        revision === grantRevision(d)
      );
    })
  );
}

function prepare(s, room, entry, p, models) {
  const team = room.team;
  ensure(p.modelSelection === undefined, "请按助手发送群聊模型选择。");
  ensure(
    canPlanTeam(room, entry, p.actorId) &&
      !s.tasks.some((t) => t.origin === entry.id) &&
      p.expectedRevision === (entry.editRevision || 0) &&
      p.signature === teamSignature(room),
    "消息或群成员已变化，请回原话题重新确认",
  );
  ensure(
    Array.isArray(p.steps) && p.steps.length >= 2 && p.steps.length <= team.assistants.length,
    "请至少选择两位助手",
  );
  ensure(
    p.summaryAssistant === undefined || p.summaryAssistant === "" || team.assistants.includes(p.summaryAssistant),
    "请选择本群的汇总助手",
  );
  // Older clients omitted this field and always scheduled a lead summary.
  const summary = p.summaryAssistant ?? team.lead;
  ensure(
    Number.isSafeInteger(p.budget) && p.budget >= p.steps.length + Number(Boolean(summary)) && p.budget <= 100,
    "调用预算至少覆盖已选分工，最多 100 次",
  );
  ensure(["pause", "continue"].includes(p.stop), "请选择停止条件");
  const keys = new Set(p.steps.map((step) => step.assistant));
  ensure(keys.size === p.steps.length && keys.has(p.primary), "请指定一位参与者主责，每人只可参与一次");
  const steps = p.steps.map((row) => {
    ensure(
      typeof row.instruction === "string" && row.instruction.trim() && row.instruction.length <= 1000,
      "每位助手需填写 1 到 1000 字的安排",
    );
    ensure(!row.after || keys.has(row.after), "依赖的助手须参与协作");
    ensure(
      Array.isArray(row.docs) &&
        row.docs.length <= (entry.docs?.length || 0) &&
        new Set(row.docs.map((d) => d.id)).size === row.docs.length,
      "请确认本条消息的附件",
    );
    return {
      key: row.assistant,
      assistant: row.assistant,
      profileRevision: row.profileRevision,
      title: row.instruction.trim(),
      after: row.after || "",
      docs: row.docs.map(({ id, revision }) => ({ id, revision })),
      attempts: 0,
    };
  });
  for (const step of steps) {
    const seen = new Set();
    for (let next = step; next; next = steps.find((x) => x.key === next.after)) {
      ensure(!seen.has(next.key), "分工存在循环依赖，请调整先后顺序");
      seen.add(next.key);
    }
  }
  for (const step of steps) {
    ensure(assistant(s, step.assistant)?.engine !== "local" || step.docs.length || step.after,
      "本地归档需要勾选附件或等待其他助手交稿");
  }
  if (summary) steps.push({
    key: "summary",
    assistant: summary,
    profileRevision: p.leadRevision,
    attempts: 0,
    docs: [],
    title: "按各份交稿汇总贡献、分歧和待决项。逐项标明来自哪份稿件。材料不足时说明未知，不得编造一致意见。",
  });
  ensure(
    steps.every((row) => validGrant(s, room, entry, row)),
    "助手或附件不属于本次授权，或版本有更新，请重新确认",
  );
  const refs = new Map();
  for (const step of steps) {
    if (!refs.has(step.assistant))
      refs.set(step.assistant, freezeModel(s, assistant(s, step.assistant), p, models));
    Object.assign(step, bindTurnModel(refs.get(step.assistant), p.actorId));
  }
  return {
    lead: team.lead,
    actor: p.actorId,
    signature: p.signature,
    revision: p.expectedRevision,
    primary: p.primary,
    unassigned: team.assistants.filter((id) => !steps.some((step) => step.assistant === id)),
    budget: p.budget,
    used: 0,
    stop: p.stop,
    status: "active",
    steps,
  };
}

function terminate(s, run, status, reason) {
  run.status = status;
  run.reason = reason;
  for (const step of run.steps) {
    const t = task(s, step.task);
    if (!t) continue;
    if (!step.result) {
      t.epoch++;
      t.status = "archived";
      step.status = "stopped";
      const reply = s.channels.find(room => room.id === t.channel)?.messages.find(row => row.id === t.replyMessage);
      if (reply && !reply.artifact) Object.assign(reply, { body: status === "revoked" ? "授权已撤销" : "已停止", turnState: "paused" });
    }
    if (status === "revoked") {
      t.revokedInputs = t.inputs.map((d) => d.id);
      t.inputs = [];
      t.initialInputCount = 0;
    }
  }
}

export function teamCommand(s, op, p, makeTask, pending, models) {
  const room = s.channels.find((c) => c.id === p.channel);
  const entry = pending || room?.messages.find((m) => m.id === p.id);
  const actor = p.actorId || "owner";
  ensure(room?.team && entry && writer(s, room, actor), "需要本群的操作权限");
  if (op === "team.confirm") {
    entry.teamRun = prepare(s, room, entry, { ...p, actorId: actor }, models);
    if (pending) room.messages.push(entry);
    advance(s, room, entry, makeTask);
    return entry.id;
  }
  const run = entry.teamRun;
  ensure(run && !closed.has(run.status), "这次协作已结束或不存在");
  if (op === "team.cancel" || op === "team.revoke") {
    ensure(actor === run.actor || actor === "owner" || actor === room.team.creator, "请由发起人或群主处理");
    if (op === "team.revoke") terminate(s, run, "revoked", "已撤回本轮授权，不再执行和汇总");
    else terminate(s, run, "canceled", "已取消本轮协作，已完成稿件保留在话题里");
  } else if (op === "team.stopStep") {
    ensure(actor === run.actor || actor === "owner" || actor === room.team.creator, "请由发起人或群主处理");
    const step = run.steps.find(row => row.key === p.step);
    const current = step?.task && task(s, step.task);
    ensure(step && step.attempts === p.expectedAttempts && !step.result && current &&
      ["running", "queued", "ready"].includes(current.status), "这一步已变化，请刷新协作进度");
    current.epoch++;
    current.status = "paused";
    step.stoppedByUser = true;
    const reply = room.messages.find(row => row.id === current.replyMessage && !row.artifact);
    if (reply) Object.assign(reply, { body: "此步骤已停止", turnState: "paused" });
    advance(s, room, entry, makeTask);
  } else {
    ensure(op === "team.retry" && run.actor === actor, "仅发起人可重试");
    const step = run.steps.find((row) => row.key === p.step);
    ensure(step?.status === "failed" && step.attempts === p.expectedAttempts, "该步骤已开始或无需重试");
    ensure(run.used < run.budget, "本次调用预算已用完");
    const prior = task(s, step.task);
    ensure(["failed", "paused"].includes(prior?.status), "请刷新群内进度");
    delete step.stoppedByUser;
    step.attempts++;
    run.used++;
    prior.status = "queued";
    step.status = "queued";
    advance(s, room, entry, makeTask);
  }
  return entry.id;
}

// Reconciliation runs inside the host transaction that completes a draft, changes
// access or recovers an interrupted worker. Only confirmed edges deliver inputs.
function advance(s, room, entry, makeTask) {
  const run = entry.teamRun;
  if (closed.has(run.status)) return;
  if (
    entry.withdrawn ||
    (entry.editRevision || 0) !== run.revision ||
    !writer(s, room, run.actor) ||
    teamSignature(room) !== run.signature ||
    room.team.members.some((id) => id !== "owner" && !s.members?.some((m) => m.id === id)) ||
    !run.steps.every((step) => validGrant(s, room, entry, step))
  ) {
    terminate(s, run, "revoked", "成员、原消息、助手或材料已变化，本轮授权已停止");
    return;
  }
  for (const step of run.steps) {
    if (!step.task || step.result) continue;
    const t = task(s, step.task);
    if (t.versions.length) {
      step.result = t.versions.at(-1);
      step.status = "done";
    } else if (["failed", "paused"].includes(t.status)) step.status = "failed";
    else step.status = t.status;
  }
  if (run.steps.every((step) => step.result)) {
    run.status = "completed";
    return;
  }
  const failed = run.steps.some((row) => row.status === "failed");
  const pause = failed && run.stop === "pause";
  for (const step of run.steps) {
    if (step.task) {
      const t = task(s, step.task);
      if (pause && t.status === "queued") t.status = step.status = "ready";
      if (!pause && t.status === "ready") t.status = step.status = "queued";
      continue;
    }
    const summary = step.key === "summary";
    const needs = summary ? run.steps.slice(0, -1) : run.steps.filter((t) => t.key === step.after);
    step.status = "blocked";
    if (pause || run.used >= run.budget || needs.some((dep) => !dep.result)) continue;
    const subject = summary ? "汇总" : run.primary === step.key ? "交稿" : "复核";
    const inputs = [...step.docs.map((d) => d.id), ...needs.map((dep) => dep.result)];
    const t = makeTask(
      s,
      room,
      assistant(s, step.assistant),
      step.title,
      inputs,
      entry,
      { modelSelection: step.modelSelection, modelBinding: step.modelBinding, actorId: run.actor },
      { linkOrigin: false },
    );
    Object.assign(t, {
      teamOrigin: entry.id,
      teamStep: step.key,
      ...(run.primary === step.key && !run.steps.some((part) => part.key === "summary") && { teamDelivery: true }),
      repository: null,
      tools: [],
      fieldActions: [],
      chatAttachments: !summary,
      memory: "",
      lessons: "",
      skills: [],
      title: subject + " · " + entry.body.slice(0, 64),
    });
    t.notes.push("原需求：" + entry.body);
    needs.forEach((dep, index) => {
      const input = t.inputs[step.docs.length + index];
      input.title = assistant(s, dep.assistant).name + " · " + input.title;
      input.files = [];
    });
    step.task = t.id;
    step.attempts = 1;
    step.status = "queued";
    run.used++;
  }
  const busy = run.steps.some((row) => ["running", "queued"].includes(row.status));
  run.status = run.used >= run.budget && !busy ? "budget" : failed ? "failed" : "active";
}
export function advanceTeams(s, makeTask) {
  for (const room of s.channels) {
    if (!room.team) continue;
    for (const entry of room.messages) if (entry.teamRun) advance(s, room, entry, makeTask);
  }
}

// Compute only on a participant's frozen workbook. The lead sees the check
// in the submitted draft, never an extra grant to the underlying workbook.
export function checkedResponseTimes(inputs, citations) {
  const checks = [];
  for (const input of inputs) {
    if (input.original?.kind !== "sheet" || input.original.truncated) continue;
    const cited = new Set(citations.filter(c => c.doc === input.id).map(c => c.sheet + "!" + c.cell));
    const entries = input.original.entries;
    const headers = entries.filter(e => /^[A-Z]+1$/.test(e.cell) && e.quote === "工单");
    for (const header of headers) {
      const col = header.cell.slice(0,-1);
      const rows = entries.filter(e => e.sheet === header.sheet && e.cell.replace(/[0-9]+$/, "") === col &&
        e.cell !== header.cell && e.quote);
      for (const row of rows) {
        if (checks.length === 10) return checks;
        const index = row.cell.slice(col.length);
        if (!citations.some(c => c.doc === input.id && c.sheet === row.sheet && c.cell?.match(/\d+$/)?.[0] === index)) continue;
        let result;
        try { result = responseTimeEvidence(entries, row.quote); }
        catch { continue; } // Missing, ambiguous, overnight or invalid row.
        const cells = result.cells.slice(1);
        if (!cells.every(c => cited.has(result.sheet + "!" + c))) continue;
        const { minutes, submittedAt, respondedAt, limit } = result;
        checks.push({ late: minutes > limit, text: input.title + " · " + result.sheet + "!" + cells.join("、") +
          "　" + submittedAt + " → " + respondedAt + "，耗时 " + minutes + " 分钟，时限 " + limit + " 分钟，" +
          (minutes > limit ? "超过时限" : "未超过时限") + "。" });
      }
    }
  }
  return checks;
}

export function summarizeTeam(s, t, body) {
  const room = s.channels.find((c) => c.id === t.channel);
  const run = room.messages.find((m) => m.id === t.teamOrigin).teamRun;
  const drafts = run.steps.slice(0, -1).map((step, index) => ({
    line:
      "[" + (index + 1) + "] " + assistant(s, step.assistant).name + (step.key === run.primary ? "（主责）" : ""),
    text: document(s, step.result).body,
    checks: document(s, step.result).responseChecks || [],
  }));
  const lines = (regex) =>
    drafts
      .flatMap((d) =>
        d.text
          .split("\n")
          .filter((line) => regex.test(line))
          .slice(0, 2)
          .map((line) => "- " + d.line + "　" + line.slice(0, 180)),
      )
      .join("\n");
  const checks = drafts.flatMap(d => d.checks);
  const claimsLate = /(?:确超|确实超|已超|均超|全部超|均为超|都超|响应超时|响应时间超|超过\s*\d+\s*分钟时限)/.test(body);
  const claimsOnTime = /(?:未超|没有超|均在时限内|按时响应|并未超)/.test(body);
  // Do not promote a model's contradictory verdict to a delivery.
  const disputed = t.engine !== "local" && checks.some(c => c.late ? claimsOnTime : claimsLate);
  const verified = checks.length ? "### 表格核算\n\n" + checks.map(c => "- " + c.text).join("\n") +
    "\n\n仅核对以上记录，不能据此判断全部工单。" +
    (disputed ? "模型说法与记录可能冲突，已保留各方原稿，请核对原声、日期和样本范围后再定案。" : "") + "\n\n" : "";
  function excerpts() {
    // Combine identical excerpts, not verdicts. Preserve every source and never merge by prefix.
    const groups = new Map();
    for (const d of drafts) {
      const text = d.text.replace(/^#{1,6} +/gm, "").replace(/〔[^〕\n]+〕 (?=[^\n]+ = )/g, "")
        .trim().replace(/\s+/g, " ");
      if (!groups.has(text)) groups.set(text, []);
      groups.get(text).push(d.line);
    }
    return Array.from(groups, ([text, names]) =>
      "- " + names.join("、") + "　" + text.slice(0, 180) + (text.length > 180 ? "…" : ""));
  }
  const report =
    t.engine !== "local" && !disputed
      ? body
      : [
          "### 各方贡献",
          ...excerpts(),
          "### 分歧线索",
          lines(/(?:分歧|冲突|不一致|相反|异议)[：:]/) || "未见明确标记的分歧，仍需人工比对。",
          "### 待决项",
          lines(/(?:待定|待决项?|待确认|尚未|未知)[：:]|[？?]/) || "请确认各稿是否满足原需求。",
          disputed ? "已改用原稿摘录，未采纳有争议的模型汇总。" : "本地归档按标记摘录，未使用模型判断。",
        ].join("\n\n");
  return "## 协作汇总\n\n" + verified + report + "\n\n### 贡献来源\n\n" + drafts.map((d) => d.line).join("\n\n");
}
