import { publicTrace } from "./task-trace.mjs";
import { randomUUID } from "node:crypto";
import { projectPoll } from "./polls.mjs";
import { projectSourceRecords } from "./source-records.mjs";
import { scopedSpace } from "./privacy.mjs";
import { projectTaskEvents } from "./public/agent-turn.js";
import { mayDecideReview } from "./delegation.mjs";
import { pendingActions } from "./public/pending-actions.js";

const roles = new Set(["admin", "member", "viewer"]);
const personal = new Set([
  "filedesk.personal",
  "mailbox.read",
  "mailbox.unread",
  "mailbox.pref",
  "mailbox.keywords",
  "mailbox.seen",
  "mailbox.bookmark",
  "mailbox.sticker",
]);
const managedPrefixes = [
  "item.rule",
  "tool.",
  "assistant.",
  "schedule.",
  "publish.",
  "channel.create",
  "space.profile",
  "skill.",
];
const hostOnly = new Set([
  "usage.rate",
  "space.create",
  "member.save",
  "member.remove",
  "workspace.attach",
  "workspace.detach",
]);
export function forbidden(reason = "当前身份没有此操作权限") {
  const error = new Error(reason);
  error.httpStatus = 403;
  throw error;
}
export function identity(state, device) {
  if (!device) return { id: "owner", name: "我", role: "owner", local: true };
  if (device.revoked || device.expires <= Date.now())
    forbidden("设备需要重新配对");
  const space = state.spaces.find((s) => s.id === device.space);
  if (!space) forbidden("配对空间不存在");
  if (device.member === "owner")
    return {
      id: "owner",
      name: "我",
      role: "owner",
      space: space.id,
      local: false,
    };
  const member = space.members?.find((m) => m.id === device.member);
  if (!member) forbidden("成员已移出空间");
  return { ...member, space: space.id, local: false };
}
export function authorize(actor, op, p) {
  if (actor.local) return;
  if (actor.space !== p.space) forbidden("设备未获此空间授权");
  if (hostOnly.has(op)) forbidden("此操作需要在宿主电脑上执行");
  if (personal.has(op)) return;
  if (actor.role === "viewer") forbidden("访客仅可查看内容");
  if (
    actor.role === "member" &&
    (managedPrefixes.some((prefix) => op.startsWith(prefix)) ||
      (op.startsWith("mesh.") && op !== "mesh.dispatch"))
  )
    forbidden("请联系空间管理员");
}
function nameOf(value, max = 48) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw new Error("名称为空或过长");
  return value.trim();
}
export function manageSpace(s, op, p) {
  if (op === "space.profile") {
    s.name = nameOf(p.name, 64);
    if (typeof p.description !== "string" || p.description.length > 1000)
      throw new Error("空间说明最多 1000 字");
    s.description = p.description.trim();
    return s.id;
  }
  s.members ??= [];
  if (op === "member.remove") {
    const idx = s.members.findIndex((m) => m.id === p.id);
    if (idx < 0) throw new Error("成员不存在");
    for (const room of s.channels) {
      const team = room.team;
      if (!team?.members.includes(p.id)) continue;
      team.members = team.members.filter(id => id !== p.id);
      if (team.creator === p.id) {
        // Do not silently grant anyone new access to group history.
        team.creator = team.members.find(id => id === "owner" || s.members.some(m => m.id === id && m.role !== "viewer")) || null;
      }
      team.revision++;
    }
    s.members.splice(idx, 1);
    return p.id;
  }
  if (!roles.has(p.role)) throw new Error("成员角色无效");
  const name = nameOf(p.name);
  if (name === "我" || s.members.some((m) => m.id !== p.id && m.name === name))
    throw new Error("成员名称已使用");
  let m = p.id ? s.members.find((m) => m.id === p.id) : { id: randomUUID() };
  if (!m) throw new Error("成员不存在");
  Object.assign(m, { name, role: p.role });
  if (!p.id) s.members.push(m);
  return m.id;
}
export function publicSpace(space, actor) {
  space=scopedSpace(space,actor.id);
  // A user's notification settings and read positions are private to that identity.
  const key = "u:" + actor.id;
  function projection(value) {
    const { mailboxes, ...rest } = value;
    return mailboxes
      ? { ...rest, mailboxes: mailboxes[key] ? { [key]: mailboxes[key] } : {} }
      : rest;
  }
  const { pollBoxes, modelProviders, itemViews = [], ...shared } = projection(space),
    now = Date.now();
  const visibleDocs = new Set(space.docs.filter(doc => !doc.deletedAt).map(doc => doc.id));
  const revokedByOrigin = new Map();
  const byTask = new Map(space.tasks.map(task => [task.id, task]));
  for (const task of space.tasks) {
    if (!task.origin || !task.revokedInputs?.length) continue;
    const key = task.channel + ":" + task.origin;
    const restricted = revokedByOrigin.get(key) || new Set();
    for (const id of task.revokedInputs) restricted.add(id);
    revokedByOrigin.set(key, restricted);
  }
  const approvedWrites = new Set(space.items.filter(item => mayDecideReview(space, item, actor.id))
    .flatMap(item => (item.reviewWrites || []).map(write => write.id)));
  const revokedTeams = new Set(space.channels.flatMap(room => room.messages)
    .filter(message => message.teamRun?.status === "revoked").map(message => message.id));
  const approvals = new Set(pendingActions(space, actor).filter(row => row.kind === "approval").map(row => row.item));
  return {
    ...shared,
    pendingProposals: (space.pendingProposals || []).filter(proposal => approvals.has(proposal.id)),
    tasks: space.tasks.map(task => ({
      ...projectTaskEvents(task),
      trace: publicTrace(task, { visibleDocs, approvedWrites, actor, teamRevoked: revokedTeams.has(task.teamOrigin), providerVisible: (id, generation) => {
        // Injected protocol fixtures have no persisted provider generation.
        if (generation == null) return true;
        const provider = modelProviders?.find?.(entry => entry.id === id);
        return Boolean(provider?.enabled && provider.generation === generation &&
          ((actor.local && actor.role === "owner") || provider.access === "members"));
      } }),
    })),
    items: space.items.map((item) => ({ ...item, mayDecideReview: mayDecideReview(space, item, actor.id) })),
    itemViews: itemViews.filter((view) => view.author === actor.id),
    channels: space.channels.map((room) => ({
      ...projection(room),
      messages: room.messages.map((message) =>
        projectSourceRecords(projectPoll(message, pollBoxes, actor, now), visibleDocs,
          revokedByOrigin.get(room.id + ":" + message.id) ||
          (message.relatedTask && new Set(byTask.get(message.relatedTask)?.revokedInputs || []))),
      ),
    })),
  };
}
