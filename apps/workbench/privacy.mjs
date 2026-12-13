import { randomUUID } from "node:crypto";

function deny(reason = "此内容不在当前成员的访问范围内") {
  const error = new Error(reason);
  error.httpStatus = 403;
  throw error;
}
// A team label is a stable audience, never a list of people copied onto
// individual messages. Membership changes therefore cover old snapshots too.
function audienceCheck(space, actor) {
  const labels = new Set([actor]);
  for (const channel of space.channels) {
    if (channel.team?.members.includes(actor) &&
        (actor === "owner" || space.members?.some(member => member.id === actor)))
      labels.add("team:" + channel.id);
  }
  return row => !row?.privateOwner || labels.has(row.privateOwner);
}
export function destinationOwner(space, channelId, actorId) {
  if (!channelId) return null;
  const room = space.channels.find((r) => r.id === channelId);
  if (!room || !audienceCheck(space, actorId)(room)) deny();
  return room.privateOwner || null;
}

// A DM is keyed by (space, assistant, person). Preserve historical room IDs,
// since tasks, schedules, bookmarks and messages use them as stable references.
export function synchronizePrivacy(s) {
  const legacy = !s.privacyVersion;
  const people = ["owner", ...(s.members || []).map((m) => m.id)];
  const pairs = new Map();
  for (const room of s.channels)
    if (room.assistantId) {
      room.privateOwner ||= "owner";
      pairs.set(room.assistantId + ":" + room.privateOwner, room);
    }
  for (const a of s.assistants)
    for (const person of people) {
      const key = a.id + ":" + person;
      const room = pairs.get(key);
      if (room) room.name = a.name;
      else
        s.channels.push({
          id: randomUUID(),
          name: a.name,
          assistantId: a.id,
          privateOwner: person,
          messages: [],
        });
    }

  // Relate immutable snapshots as well as live references. Older releases
  // allowed forwards and attachments to cross rooms, so checking channel alone
  // would expose copies, replies, archived versions and release previews.
  const nodes = new Map(),
    dependents = new Map(),
    pending = [];
  function register(row) {
    nodes.set(row.id, row);
    if (row.privateOwner) pending.push(row);
  }
  function inherits(child, sourceId) {
    if (!sourceId) return;
    if (!dependents.has(sourceId)) dependents.set(sourceId, []);
    dependents.get(sourceId).push(child);
  }
  for (const room of s.channels) {
    register(room);
    for (const m of room.messages) {
      register(m);
      inherits(m, room.id);
      inherits(m, m.forward?.id);
      for (const id of m.bundle?.ids || []) inherits(m, id);
      for (const hit of m.lookup || []) inherits(m, hit.doc || hit.id);
      inherits(m, m.reply);
      for (const id of [m.task, m.relatedTask, m.artifact, ...(m.docs || [])])
        inherits(m, id);
    }
  }
  for (const t of s.tasks) {
    register(t);
    for (const id of [
      t.channel,
      t.origin,
      t.parent,
      t.schedule,
      ...(t.inputs || []).map((d) => d.id),
    ])
      inherits(t, id);
  }
  for (const d of s.docs) {
    register(d);
    inherits(d, d.task);
    inherits(d, d.reviewedSource?.item);
  }
  for (const i of s.items || []) {
    register(i);
    inherits(i, i.channel);
    inherits(i, i.message);
    inherits(i, i.task);
    inherits(i, i.sourceSession?.task);
    inherits(i, i.sourceSession?.doc);
    inherits(i, i.reviewedSource?.item);
  }
  for (const j of s.schedules) {
    register(j);
    inherits(j, j.channel);
    for (const id of [j.lastTask, ...(j.runs || []).map((r) => r.task)])
      inherits(j, id);
  }
  for (const pub of s.publications || []) {
    register(pub);
    for (const id of [pub.doc, ...(pub.versions || []).map((v) => v.doc)])
      inherits(pub, id);
  }
  if (legacy) {
    // Old uploads did not record an audience. Protect documents traced to a DM
    // even if another room also attached them before the migration.
    for (const room of s.channels)
      if (room.privateOwner) {
        for (const m of room.messages)
          for (const id of m.docs || []) {
            const d = nodes.get(id);
            if (d) inherits(d, room.id);
          }
        for (const t of s.tasks.filter((t) => t.channel === room.id))
          for (const input of t.inputs || []) {
            const d = nodes.get(input.id);
            if (d) inherits(d, room.id);
          }
      }
  }
  for (let idx = 0; idx < pending.length; idx++) {
    const src = pending[idx];
    for (const child of dependents.get(src.id) || []) {
      if (
        child.privateOwner === src.privateOwner ||
        child.privateOwner === "!conflict"
      )
        continue;
      child.privateOwner = child.privateOwner ? "!conflict" : src.privateOwner;
      pending.push(child);
    }
  }
  s.privacyVersion = 1;
}

export function scopedSpace(s, actorId) {
  const canReadReceipt = actorId === "owner" || s.members?.some((m) => m.id === actorId && m.role !== "viewer");
  const allowed = audienceCheck(s, actorId);
  const visible = (r) => allowed(r) && (!r.networkJob || canReadReceipt);
  const channels = s.channels.filter(visible).map((room) => {
    const messages = room.messages.filter(visible);
    if (messages.length === room.messages.length) return room;
    const key = "u:" + actorId,
      original = room.mailboxes?.[key];
    if (!original) return { ...room, messages };
    const p = { ...original },
      positions = [0],
      ids = new Set(messages.map((m) => m.id));
    for (const m of room.messages)
      positions.push(positions.at(-1) + Number(visible(m)));
    for (const field of ["read", "manual", "inboxSeen"])
      if (p[field]) {
        const old = Math.min(p[field], room.messages.length);
        p[field] =
          field === "manual" && !visible(room.messages[old - 1])
            ? 0
            : positions[old];
      }
    for (const field of ["saved", "seenEntries"])
      if (p[field]) p[field] = p[field].filter((id) => ids.has(id));
    return { ...room, messages, mailboxes: { [key]: p } };
  });
  return {
    ...s,
    channels,
    tasks: s.tasks.filter(visible),
    docs: s.docs.filter(visible).map((doc) => {
      const team = doc.privateOwner?.startsWith("team:") &&
        channels.find((room) => room.id === doc.privateOwner.slice(5))?.team;
      if (!team && !doc.annotationReviews) return doc;
      return { ...doc, annotationReviews: (doc.annotationReviews || []).filter((row) => row.actor === actorId),
        ...(team && { annotationTeam: { revision: team.revision, assistants: team.assistants } }) };
    }),
    items: (s.items || []).filter(visible),
    loops: (s.loops || []).filter((loop) => !loop.deletedAt).map((loop) => ({
      ...loop,
      ...(loop.createdFromMessage && !visible(loop.createdFromMessage) ? { createdFromMessage: null } : {}),
      intakeMessages: loop.intakeMessages.filter(visible),
    })),
    schedules: s.schedules.filter(visible),
    publications: (s.publications || []).filter(visible),
  };
}

export function authorizeContent(s, actorId, op, p) {
  const room = s.channels.find((r) => r.id === p.channel);
  const rows = [
    ...s.channels,
    ...s.tasks,
    ...s.docs,
    ...(s.items || []),
    ...s.schedules,
    ...(s.publications || []),
  ];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const inScope = audienceCheck(s, actorId);
  function allowed(row) {
    if (!inScope(row)) deny();
    return row;
  }
  const get = (id) => allowed(byId.get(id));
  for (const id of [
    p.id,
    p.channel,
    p.to,
    p.task,
    p.doc,
    p.version,
    p.expectedVersion,
    ...(op.startsWith("annotation.") ? [p.target?.docId] : []),
    ...(Array.isArray(p.docs) ? p.docs : []),
  ])
    get(id);
  const msg = (id) => allowed(room?.messages.find((m) => m.id === id));
  const source = msg(p.origin) || msg(p.message) || msg(p.reply);
  const current = msg(p.id);
  if (op === "message.consultAnswer" && current?.consult?.recipient !== actorId)
    deny("只允许被请教的成员答复");
  const sameAudience = (privateOwner, targetOwner) => {
    if (privateOwner && privateOwner !== targetOwner)
      deny(privateOwner.startsWith("team:") ? "群内资料不能分享到此位置" : "私信内容不能分享到此位置");
  };
  if (op === "message.emote") {
    sameAudience(get(p.doc)?.privateOwner, room?.privateOwner);
    sameAudience(source?.privateOwner, room?.privateOwner);
  }
  if (op === "message.forward" || op === "message.toSession")
    sameAudience(
      current?.privateOwner || room?.privateOwner,
      get(p.to)?.privateOwner,
    );
  if (op === "message.send" || op === "message.post" || op === "team.confirm" || op === "task.create") {
    for (const id of p.docs || [])
      sameAudience(get(id)?.privateOwner, room?.privateOwner);
    if (source) sameAudience(source.privateOwner, room?.privateOwner);
  }
  if (op === "item.create" || op === "item.link") {
    const dest = op === "item.link" ? get(p.id) : room;
    sameAudience(get(p.task)?.privateOwner, dest?.privateOwner);
    sameAudience(source?.privateOwner, dest?.privateOwner);
  }
  if (op === "schedule.edit" && get(p.id)?.privateOwner !== room?.privateOwner)
    deny("请在同一可见范围内调整定时任务");
  if (op.startsWith("publish.") && op !== "publish.revoke") {
    if (get(p.id)?.privateOwner || get(p.doc)?.privateOwner)
      deny("私信资料无法发布到空间");
  }
}
