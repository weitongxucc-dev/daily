export const fieldPermissions = {
  collect: "派发现场采集卡",
  propose: "提交企业图谱提案",
};

// Assistants and sessions saved before permissions existed retain the two
// original actions. A saved empty list explicitly disables both actions.
export function allowedFieldActions(profile) {
  return profile?.fieldActions ?? Object.keys(fieldPermissions);
}

export function addedFieldActions(previous, next) {
  return Object.keys(fieldPermissions).filter(key => next.includes(key) && !previous.includes(key));
}

export function effectiveFieldActions(space, task) {
  const assistant = space.assistants.find((a) => a.id === task.assistant);
  if (!assistant) return [];
  const current = allowedFieldActions(assistant);
  return allowedFieldActions(task).filter((key) => current.includes(key));
}

export const profileFields = {
  shape: "头像形状", tone: "头像颜色",
  name: "名字", role: "职责", engine: "引擎", model: "模型", effort: "推理强度", modelSelection: "默认模型",
  memory: "空间背景", lessons: "工作经验", skillIds: "技能", fieldActions: "现场权限",
};

export function recordProfileChange(assistant, fields, actor) {
  assistant.profileRevision = (assistant.profileRevision || 0) + 1;
  (assistant.profileHistory ??= []).push({
    revision: assistant.profileRevision, at: new Date().toISOString(), actorId: actor.actorId || "owner", fields,
  });
}
