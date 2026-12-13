import { modelDisplay } from "./chat-model-picker.js";
import { modelUnavailable, providerNotices } from "./agent-turn.js";

export function firstModelState({ bot, selection, catalog, engines }) {
  if (bot.engine === "local") return {
    detail: "本地归档可用，无需模型。适合整理原文和保存记录。",
  };
  if (selection) {
    const { invalid, label } = modelDisplay(catalog, selection);
    return invalid ? { detail: invalid, choose: true } : {
      detail: "已选 " + label + "。发送后才知道这次能否取得答复。",
    };
  }
  if (engines[bot.engine] === false) return {
    detail: "启动时未找到这个助手的本机引擎。可选已配置的模型，或换一位助手。",
    choose: true,
    alternative: true,
  };
  return {
    detail: engines[bot.engine] === true
      ? "已检测到本机引擎。发送后可确认登录与模型是否可用。"
      : "还未确认执行状态。可先发送一句请求，或查看可用模型。",
    choose: engines[bot.engine] !== true,
  };
}

export function turnRecovery(notice, frozenModel) {
  if ([providerNotices.auth, providerNotices.disabled, providerNotices.unreachable].includes(notice))
    return { action: "routine.providers", label: "检查模型供应商" };
  if (notice === modelUnavailable && !frozenModel)
    return { action: "routine.repair", label: "更换本轮模型" };
  if ([modelUnavailable, providerNotices.unavailable, providerNotices.revoked, providerNotices.removed,
    providerNotices.rotated].includes(notice) || /未找到所选引擎|请检查引擎的登录/.test(notice))
    return { action: "routine.choose", label: "为下一条消息选模型" };
  return null;
}
