import { appendFileSync, readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

export const catalog = [
  { providerId: "fixture-write", providerName: "测试写作源", engine: "claude",
    modelId: "classroom-model", displayName: "课堂模型", efforts: [], sources: [], available: true },
  { providerId: "fixture-research", providerName: "测试研究源", engine: "codex",
    modelId: "classroom-model", displayName: "课堂模型", efforts: [], sources: [], available: true },
  { providerId: "fixture-spare", providerName: "测试备用源", engine: "claude",
    modelId: "classroom-model", displayName: "课堂模型", efforts: [], sources: [], available: true },
];
export const reference = ({ providerId, engine, modelId }) => ({ providerId, engine, modelId });
const reported = { "fixture-write": "fixture-write-reported-7", "fixture-research": "fixture-research-reported-9",
  "fixture-spare": "fixture-spare-reported-1" };

export function modelSelectionFixture(control, journal) {
  const options = () => JSON.parse(readFileSync(control, "utf8"));
  function validate(_space, actorId, selection) {
    const row = catalog.find((entry) => entry.providerId === selection.providerId && entry.modelId === selection.modelId &&
      entry.engine === selection.engine);
    if (!row || options().disabled.includes(row.providerId)) throw Error("已选模型来源停用，请重新选择");
    if (options().revoked.includes(actorId)) throw Error("已选模型授权已撤回");
    return row;
  }
  return {
    catalog(_space, actor) {
      const { disabled, revoked } = options();
      if (actor.role === "viewer" || revoked.includes(actor.id)) return [];
      return catalog.map((row) => disabled.includes(row.providerId)
        ? { ...row, available: false, unavailableReason: "测试供应商已停用" } : row);
    },
    validate,
    async execute({ space, task, actorId, selection, signal, measure }) {
      validate(space, actorId, selection);
      const call = { task: task.id, epoch: task.epoch, origin: task.origin, assistant: task.assistant, actorId,
        ...reference(selection), phase: task.teamOrigin ? task.prompt : task.notes.at(-1) || task.prompt };
      const record = (event) => appendFileSync(journal, JSON.stringify({ event, ...call }) + "\n");
      record("start");
      try {
        while (options().blocked.includes(call.phase)) await delay(40, undefined, { signal });
        signal.throwIfAborted();
        if (options().quota.includes(call.phase)) {
          record("quota");
          throw Error("429 供应商额度不足");
        }
        measure({ model: reported[selection.providerId], fromResponse: true,
          ...(selection.providerId === "fixture-write" && { input: 37, output: 11 }) });
        record("completed");
        return "合成反馈：" + call.phase;
      } catch (error) {
        if (signal.aborted) record("canceled");
        throw error;
      }
    },
  };
}
