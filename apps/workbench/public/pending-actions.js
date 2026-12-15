const labels = { write: "待审批 · 本机写入", question: "待答复", handoff: "待本人操作", approval: "待审批", receipt: "待核对引导回执" };
const priority = { write: 0, approval: 0, question: 1, handoff: 1, receipt: 2 };

// Consume the same permission-scoped space used by the message and session views.
export function pendingActions(space, { id = "owner", role = "owner" } = {}) {
  if (role === "viewer") return [];
  const rooms = new Map((space.channels || []).map(room => [room.id, room]));
  const tasks = new Map((space.tasks || []).map(task => [task.id, task]));
  const bots = new Map((space.assistants || []).map(bot => [bot.id, bot.name]));
  const actions = new Map();
  function origin(task) {
    if (!task?.origin) return undefined;
    const room = rooms.get(task.channel);
    const entry = room?.messages.find(message => message.id === task.origin &&
      !message.deleted && !message.withdrawn && message.teamRun?.status !== "revoked");
    if (!entry) return null;
    const byId = new Map(room.messages.map(message => [message.id, message]));
    let root = entry;
    const seen = new Set([entry.id]);
    while (root.reply && byId.has(root.reply) && !seen.has(root.reply)) {
      root = byId.get(root.reply);
      seen.add(root.id);
    }
    if (root.withdrawn || root.deleted || root.teamRun?.status === "revoked") return null;
    return { room, entry, root: root.id };
  }
  function add(kind, item, task, source, title, detail, at, epoch = task?.epoch) {
    const key = JSON.stringify([space.id, source?.room.id || "", source?.root || "", task?.id || "", epoch ?? 0, kind, item]);
    if (actions.has(key)) return;
    actions.set(key, { key, kind, item, epoch, label: labels[kind], task: task?.id, channel: source?.room.id,
      origin: source?.entry.id, topic: source?.root, room: source?.room.name, assistant: bots.get(task?.assistant),
      space: space.id, spaceName: space.name, title, detail, at });
  }
  for (const task of tasks.values()) {
    const source = origin(task);
    if (source === null || task.revokedInputs?.length) continue;
    const q = task.question;
    if (task.status === "waiting" && q && (!q.assignee || q.assignee === id || q.kind === "handoff" && id === "owner"))
      add(q.kind === "handoff" ? "handoff" : "question", q.id, task, source, task.title, q.text, task.updated);
    if (task.teamOrigin || ["archived", "accepted"].includes(task.status) ||
        id !== "owner" && source?.entry.authorId !== id) continue;
    for (const followup of task.followups || [])
      if (followup.steerUncertain)
        add("receipt", followup.id, task, source, task.title, "接收情况未知，请先核对处理过程。", followup.at,
          followup.receiptEpoch ?? (task.steerReceipt?.id === followup.id ? task.steerReceipt.epoch : task.epoch));
  }
  // mayDecideReview comes from the server's scoped item, never infer it from assignment.
  for (const issue of space.items || []) {
    if (!issue.mayDecideReview || ["done", "canceled"].includes(issue.status)) continue;
    for (const write of issue.reviewWrites || []) {
      if (write.status !== "awaiting_approval" || write.origin !== issue.message || write.channel !== issue.channel) continue;
      const task = tasks.get(write.run);
      const source = origin({ channel: write.channel, origin: write.origin });
      if (!source || !task || task.revokedInputs?.length) continue;
      const key = JSON.stringify([space.id, "write", issue.id, write.id]);
      actions.set(key, { key, kind: "write", label: labels.write, item: write.id, issue: issue.id,
        space: space.id, spaceName: space.name, task: task.id, channel: write.channel, room: source.room.name,
        origin: write.origin, topic: source.root, title: "T-" + issue.seq + " · " + write.ticket,
        detail: "核对工作簿与写入范围，再批准或取消。", at: write.history?.at(-1)?.at });
    }
  }
  for (const proposal of space.pendingProposals || []) {
    const task = tasks.get(proposal.sourceRunId);
    if ((proposal.sourceRunId && !task) || task?.revokedInputs?.length) continue;
    const source = origin(task);
    if (source === null) continue;
    add("approval", proposal.id, task, source, proposal.title || "企业图谱提案",
      proposal.description || "核对后决定是否合入企业图谱。", proposal.createdAt);
  }
  return [...actions.values()].sort((a, b) => priority[a.kind] - priority[b.kind] ||
    (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0) || a.key.localeCompare(b.key));
}
