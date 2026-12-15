const validId = value => typeof value === "string" && value.length > 0 &&
  value.length <= 160 && value === value.trim() && !/[\x00-\x1f\x7f]/.test(value);

export function modelReference(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !["providerId", "engine", "modelId"].every(key => validId(value[key])) ||
      !["effort", "source", "sourceRevision"].every(key => value[key] === undefined || validId(value[key])) ||
      Object.keys(value).some(key => !["providerId", "engine", "modelId", "effort", "source", "sourceRevision"].includes(key)))
    throw Error("模型选择无效，请重新打开选择器。");
  return selectionReference(value);
}

function requestFor(params, id) {
  const grouped = params.modelSelections;
  if (grouped !== undefined && (!grouped || typeof grouped !== "object" || Array.isArray(grouped)))
    throw Error("助手模型列表无效。");
  return grouped && Object.hasOwn(grouped, id) ? grouped[id] : params.modelSelection;
}

export function freezeModel(space, assistant, params, models) {
  if (!assistant) {
    if (params.modelSelection || params.modelSelections) throw Error("助手已不可用。");
    return null;
  }
  const supplied = requestFor(params, assistant.id);
  const value = supplied === undefined ? assistant.modelSelection : supplied;
  if (value == null) return null;
  if (assistant.engine === "local") throw Error("本地归档助手使用本机执行。");
  const ref = modelReference(value);
  if (!models?.validate) throw Error("模型目录暂不可用，请检查供应商设置。");
  const actorId = params.actorId || "owner";
  validateReference(models, space, actorId, ref, assistant.id);
  const binding = models.bind?.(space, actorId, ref, assistant.id);
  return binding ? { ...ref, binding } : ref;
}

export function selectionReference(selection) {
  if (!selection) return null;
  const { providerId, engine, modelId, effort, source, sourceRevision } = selection;
  return { providerId, engine, modelId, ...(effort && { effort }), ...(source && { source }),
    ...(sourceRevision && { sourceRevision }) };
}

export function assistantModelDefault(space, assistant, params, models) {
  if (params.modelSelection === undefined && params.engine === assistant.engine) return {};
  return { modelSelection: selectionReference(freezeModel(space, { ...assistant, engine: params.engine },
    { ...params, modelSelection: params.modelSelection ?? null }, models)) };
}

export function applyTurnModel(task, turn) {
  if (turn.modelSelection) {
    task.modelSelection = turn.modelSelection;
    task.modelSelectionActorId = turn.modelSelectionActorId;
  } else {
    delete task.modelSelection;
    delete task.modelSelectionActorId;
  }
  if (turn.modelBinding) task.modelBinding = { ...turn.modelBinding, channel: task.channel };
  else delete task.modelBinding;
}

export function bindTurnModel(selection, actorId) {
  return selection ? { modelSelection: selectionReference(selection), modelSelectionActorId: actorId || "owner",
    ...(selection.binding && { modelBinding: selection.binding }) } : {};
}

export function projectModelCatalog(rows) {
  if (!Array.isArray(rows)) return [];
  const labels = value => Array.isArray(value) ? value.filter(validId) : [];
  return rows.filter(row => row && ["providerId", "providerName", "engine", "modelId", "displayName"]
    .every(key => validId(row[key]))).map(row => ({
    providerId: row.providerId, providerName: row.providerName, engine: row.engine,
    modelId: row.modelId, displayName: row.displayName, efforts: labels(row.efforts),
    sources: labels(row.sources), available: row.available === true,
    ...(typeof row.providerHost === "string" && /^[a-z\d.[\]:-]{1,255}$/i.test(row.providerHost) && {
      providerHost: row.providerHost, providerHttps: row.providerHttps === true,
    }),
    ...(["owner", "members"].includes(row.providerAccess) && { providerAccess: row.providerAccess }),
    ...(["selectable", "fixed"].includes(row.effortCapability) && { effortCapability: row.effortCapability }),
    ...(validId(row.sourceRevision) && { sourceRevision: row.sourceRevision }),
    ...(["untested", "passed", "failed"].includes(row.verification) && { verification: row.verification }),
    ...(validId(row.unavailableReason) && { unavailableReason: row.unavailableReason }),
  }));
}

function validateReference(models, space, actorId, ref, assistantId) {
  const result = models.validate(space, actorId, ref, assistantId);
  if (result === false || typeof result?.then === "function")
    throw Error("模型授权无法验证，请检查供应商设置。");
}

export function runSelectedModel(models, space, task, inputs) {
  if (!models?.validate || !models.execute)
    throw Error("已选模型目前不可用，请重新配置供应商。");
  const ref = modelReference(task.modelSelection);
  const actor = task.modelSelectionActorId;
  if (actor !== "owner" && !space.members?.some(row => row.id === actor && row.role !== "viewer"))
    throw Error("模型调用授权已撤回。");
  const room = space.channels.find(row => row.id === task.channel);
  if (room?.team && !room.team.members.includes(actor))
    throw Error("群成员权限已变化。");
  validateReference(models, space, actor, ref, task.assistant);
  inputs.signal.throwIfAborted();
  inputs.onRequest?.();
  return models.execute({ space, task, actorId: actor, selection: ref, ...inputs });
}
