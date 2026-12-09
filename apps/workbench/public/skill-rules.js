import { randomUUID } from "node:crypto";

function text(value, label, limit) {
  if (typeof value !== "string" || !value.trim() || value.length > limit)
    throw new Error(label + "为空或过长");
  return value.trim();
}
export function skillSelection(space, ids) {
  if (!Array.isArray(ids)) throw new Error("技能选择格式错误");
  const selected = [...new Set(ids)];
  if (
    selected.length > 16 ||
    selected.some((id) => !(space.skills || []).some((s) => s.id === id))
  )
    throw new Error("技能不存在或启用数量超过 16 项");
  return selected;
}
export function snapshotSkills(space, assistant) {
  return (assistant.skillIds || []).map((id) => {
    const skill = space.skills?.find((s) => s.id === id);
    if (!skill) throw new Error("助手绑定的技能不存在，请重新配置");
    const { name, body, version } = skill.versions.at(-1);
    return { id, name, body, version };
  });
}
export function skillCommand(space, op, params) {
  const library = space.skills || [];
  if (op === "skill.assign") {
    const assistant = space.assistants.find((a) => a.id === params.assistant);
    const skill = library.find((s) => s.id === params.id);
    if (!assistant || !skill || typeof params.enabled !== "boolean")
      throw new Error("助手、技能或启用状态无效");
    const ids = (assistant.skillIds || []).filter((id) => id !== skill.id);
    if (params.enabled) ids.push(skill.id);
    assistant.skillIds = skillSelection(space, ids);
    return assistant.id;
  }
  if (op !== "skill.create" && op !== "skill.update")
    throw new Error("未知的技能操作");
  const name = text(params.name, "技能名称", 80),
    body = text(params.body, "Markdown 规则", 16000);
  if (
    library.some(
      (s) =>
        s.id !== params.id &&
        s.versions.at(-1).name.toLowerCase() === name.toLowerCase(),
    )
  )
    throw new Error("已有同名技能");
  const skill =
    op === "skill.create"
      ? { id: randomUUID(), versions: [] }
      : library.find((s) => s.id === params.id);
  if (!skill) throw new Error("技能不存在");
  if (
    op === "skill.update" &&
    params.expectedVersion !== skill.versions.at(-1).version
  )
    throw new Error("该技能已有新修订，请重新打开再编辑");
  const prev = skill.versions.at(-1);
  if (prev?.name === name && prev.body === body) return skill.id;
  skill.versions.push({
    name,
    body,
    version: skill.versions.length + 1,
    at: new Date().toISOString(),
    by: params.actorName || "我",
  });
  if (op === "skill.create") (space.skills ??= []).push(skill);
  return skill.id;
}
