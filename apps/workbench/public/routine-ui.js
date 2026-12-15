import { localScheduleTime } from "./schedule-time.js";

export function routineTime(value, zone) {
  return new Intl.DateTimeFormat("zh-CN", { timeZone: zone, dateStyle: "full", timeStyle: "long", hourCycle: "h23" })
    .format(new Date(value));
}

export function routineState(job) {
  if (job.archived) return "已归档";
  if (job.revoked) return "授权已撤回";
  if (job.blocked) return "执行已阻止";
  if (job.authorization?.used >= job.authorization?.maxRuns) return "执行额度已用完";
  if (job.active) return "已启用";
  return job.paused ? "已暂停" : "已结束";
}

export function routineTrigger(run, task) {
  if (run?.manual === true || task?.scheduleManual === true) return "手动试跑";
  if (run?.reason?.startsWith("已补跑一次错过的触发")) return "错过后补跑";
  return run?.manual === false || task?.scheduleManual === false ? "定时触发" : "触发方式未记录";
}

export function routineSource(space, room, message) {
  if (message.withdrawn || message.deleted) return null;
  const task = space.tasks.find(row => row.schedule && row.channel === room.id &&
    (row.id === message.task && row.origin === message.id ||
      row.id === message.relatedTask && (row.replyMessage === message.id || row.origin === message.reply)));
  if (!task) return null;
  const origin = room.messages.find(row => row.id === task.origin && !row.withdrawn && !row.deleted);
  const job = space.schedules.find(row => row.id === task.schedule);
  const run = job?.runs?.find(row => row.task === task.id);
  return { task, job, run, origin, isOrigin: origin?.id === message.id };
}

export function routineEditor({ state, space, esc, btn, field, select, modal, preview, cmd }) {
  function edit(id, preset = {}) {
    const s = space(), who = state().actorId;
    const existing = s.schedules.find(row => row.id === id);
    const job = preset.resumeEditing ? { ...existing, ...preset } : existing || preset;
    const zone = job.timeZone || state().timezone || "UTC";
    const mode = job.mode || (job.cron ? "cron" : job.minutes ? "interval" : "once");
    const assistant = job.assistant || s.channels.find(row => row.id === job.channel)?.assistantId;
    const at = Number.isFinite(job.at) && (!existing || job.at > Date.now()) ? job.at : Date.now() + 300000;
    const initial = job.wallAt ?? (job.ambiguous ? "" : localScheduleTime(at, zone));
    const sameScope = () => space().id === s.id && state().actorId === who;
    const priorRoom = existing && s.channels.find(room => room.id === existing.channel);
    const destinations = s.channels.filter(room => !existing || room.privateOwner === priorRoom?.privateOwner);
    modal(existing ? "编辑自动化" : "创建自动化",
      (job.ambiguous ? '<p role="status">时间不够明确，请补充具体时间。</p>' : "") +
      field("任务要求", "prompt", job.prompt || "", true) +
      select("执行助手", "assistant", s.assistants.map(row => [row.id, row.name]), assistant) +
      select("回传频道或私信", "channel", destinations.map(row => [row.id, row.name + (row.assistantId ? " · 私信" : "")]), job.channel) +
      field("时区", "timeZone", zone) +
      select("触发方式", "mode", [["once", "指定时间"], ["periodic", "每天或每周"], ["interval", "固定间隔"], ["cron", "Cron"]], mode) +
      '<div data-when="periodic"><label>执行时刻<input type="time" name="clock" value="' + esc(job.clock || "") + '"></label>' +
        select("重复日期", "days", [["*", "每天"], ["1-5", "工作日"], ...Array.from("日一二三四五六", (day, i) =>
          [String(i), "每周" + day])], job.days || "*") + '</div>' +
      '<label data-when="at">起始时间<input type="datetime-local" name="wallAt" step="1" value="' + esc(initial) + '"></label>' +
      '<label data-when="interval">间隔（分钟）<input type="number" name="minutes" min="1" max="525600" value="' +
        (job.minutes || 60) + '"></label>' +
      '<label data-when="cron">Cron（分 时 日 月 周）<input name="cron" value="' + esc(job.cron || "0 9 * * 1-5") + '"></label>' +
      select("运行条件", "condition", [["always", "每次到点执行"], ["pending-evidence", "仅当空间有待补的现场证据"]],
        job.condition || "always") +
      select("错过时间", "missed", [["catch-up", "15 分钟内只补跑一次"], ["skip", "跳过错过的执行"]], job.missed || "catch-up") +
      '<label>授权执行次数上限<input type="number" name="maxRuns" min="1" max="1000" required value="' +
        (job.maxRuns ?? job.authorization?.maxRuns ?? (mode === "once" ? 1 : 30)) + '"></label>' +
      '<p data-form-error role="alert"></p>',
      async f => {
        if (!sameScope()) throw Error("空间或身份已经切换，请重新开始。");
        const mode = f.get("mode");
        const [hour, minute] = (f.get("clock") || "").split(":");
        const plan = {
          id, mode, prompt: f.get("prompt"), assistant: f.get("assistant"), channel: f.get("channel"),
          timeZone: f.get("timeZone").trim(), wallAt: f.get("wallAt"), condition: f.get("condition"), missed: f.get("missed"),
          maxRuns: Number(f.get("maxRuns")), cron: mode === "cron" ? f.get("cron") :
            mode === "periodic" ? [Number(minute), Number(hour), "*", "*", f.get("days")].join(" ") : "",
          minutes: mode === "interval" ? Number(f.get("minutes")) : 0,
        };
        const review = await preview(plan);
        if (!sameScope()) return;
        const model = [review.source, review.model, review.effort].filter(Boolean).join(" · ");
        const info = [
          ["下次执行", routineTime(review.at, review.timeZone) + " · " + review.timeZone],
          ["执行助手", review.assistant], ["模型与来源", model],
          ["结果回到", review.destination + " · " + review.scope],
          ["授权次数", String(review.maxRuns) + " 次，包含手动试跑"], ["错过时间", review.missed === "skip"
            ? "跳过错过的执行" : "15 分钟内只补跑一次"],
          ["授权内容", plan.condition === "pending-evidence" ? "任务要求、助手职责和待采集卡标题" : "任务要求和助手职责"],
        ];
        modal("核对自动化授权", '<div class="op-summary">' + info.map(([label, value]) =>
          "<p><b>" + esc(label) + "</b>　" + esc(value) + "</p>").join("") +
          "<p>" + esc(plan.prompt) + '</p></div>' + btn("返回修改", "routine.back") + '<p data-form-error role="alert"></p>',
        () => {
          if (!sameScope()) throw Error("空间或身份已经切换，请重新开始。");
          return cmd(existing ? "schedule.edit" : "schedule.create", { ...plan, review: review.review });
        }, "确认授权");
        document.querySelector('#modalForm [data-act="routine.back"]').onclick = event => {
          event.stopPropagation();
          edit(id, { ...plan, clock: f.get("clock"), days: f.get("days"), resumeEditing: true });
        };
      }, "核对执行计划");
    const form = document.getElementById("modalForm");
    const trigger = form.elements.mode, maxRuns = form.elements.maxRuns;
    let former = trigger.value;
    function change() {
      if (former !== trigger.value && Number(maxRuns.value) === (former === "once" ? 1 : 30))
        maxRuns.value = trigger.value === "once" ? 1 : 30;
      former = trigger.value;
      for (const el of form.querySelectorAll("[data-when]")) {
        const visible = el.dataset.when === trigger.value ||
          (el.dataset.when === "at" && ["once", "interval"].includes(trigger.value));
        el.hidden = !visible;
        for (const control of el.querySelectorAll("input, select")) {
          control.disabled = !visible;
          control.required = visible;
        }
      }
    }
    trigger.onchange = change;
    change();
  }
  return edit;
}
