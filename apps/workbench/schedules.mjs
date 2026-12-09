function parseField(text, min, max) {
  const values = new Set();
  for (const part of text.split(",")) {
    const match = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!match)
      throw new Error("Cron 使用五个数字字段，支持 *、范围、列表和步长");
    const [start, end] =
      match[1] === "*" ? [min, max] : match[1].split("-").map(Number);
    const last = end ?? (match[2] ? max : start),
      step = Number(match[2] || 1);
    if (
      start < min ||
      last > max ||
      start > last ||
      step < 1 ||
      step > max - min + 1
    )
      throw new Error("Cron 字段超出范围");
    for (let n = start; n <= last; n += step) values.add(n);
  }
  return values;
}
export function nextCron(expression, after) {
  const fields = String(expression).trim().split(/\s+/);
  if (fields.length !== 5)
    throw new Error("Cron 需要分、时、日、月、星期五个字段");
  const [minute, hour, day, month, week] = [
    [0, 59],
    [0, 23],
    [1, 31],
    [1, 12],
    [0, 7],
  ].map(([min, max], i) => parseField(fields[i], min, max));
  const date = new Date(Math.floor(after / 60000) * 60000 + 60000),
    limit = date.getFullYear() + 9;
  while (date.getFullYear() < limit) {
    const dom = day.has(date.getDate()),
      dow = week.has(date.getDay()) || (date.getDay() === 0 && week.has(7));
    const dayMatches =
      fields[2] === "*" || fields[4] === "*" ? dom && dow : dom || dow;
    if (!month.has(date.getMonth() + 1) || !dayMatches) {
      date.setHours(24, 0, 0, 0);
      continue;
    }
    if (hour.has(date.getHours()) && minute.has(date.getMinutes()))
      return date.getTime();
    date.setTime(date.getTime() + 60000);
  }
  throw new Error("Cron 表达式没有可执行日期");
}
export function configureSchedule(p, time = Date.now()) {
  const cron = String(p.cron || "").trim();
  if (cron.length > 140) throw new Error("Cron 表达式过长");
  const minutes = Number(p.minutes || 0);
  if (!Number.isSafeInteger(minutes) || minutes < 0 || minutes > 525600)
    throw new Error("重复间隔无效");
  if (cron && minutes) throw new Error("Cron 与分钟间隔只能选一个");
  const at = cron ? nextCron(cron, time) : Date.parse(p.at);
  if (!Number.isFinite(at) || at < time - 1000)
    throw new Error("请选择将来时间");
  const condition = p.condition || "always";
  if (!["always", "pending-evidence"].includes(condition)) throw new Error("未知的触发条件");
  return { cron, minutes, at, condition };
}

function advanceSchedule(job, time) {
  if (job.cron) job.at = nextCron(job.cron, time);
  else if (job.minutes) {
    const interval = job.minutes * 60000;
    job.at += (Math.floor((time - job.at) / interval) + 1) * interval;
  } else job.active = false;
}
export function fireSchedule(
  s,
  job,
  makeTask,
  { manual = false, note = "", time = Date.now() } = {},
) {
  const channel = s.channels.find((c) => c.id === job.channel),
    assistant = s.assistants.find((a) => a.id === job.assistant);
  if (!channel || !assistant) throw new Error("定时任务的频道或助手不存在");
  let prompt = job.prompt;
  if (job.condition === "pending-evidence") {
    const lines = [];
    let count = 0;
    for (const loop of s.loops || []) {
      if (loop.privateOwner || loop.deletedAt || loop.stage === "closed") continue;
      for (const card of loop.collectionCards || []) {
        if (card.status !== "pending" || card.privateOwner) continue;
        count++;
        if (lines.length < 20) lines.push(loop.title + " · " + (card.title || card.prompt).slice(0, 120));
      }
    }
    job.lastCheck = { at: new Date(time).toISOString(), count };
    if (!count) {
      if (!manual) advanceSchedule(job, time);
      return null;
    }
    prompt += "\n\n本次检查发现 " + count + " 张待采集卡（最多列出 20 张）\n" + lines.join("\n");
  }
  const task = makeTask(s, channel, assistant, prompt, [], null, {
    actorName: "自动化",
    actorId: "automation",
  });
  if (note) task.notes.push(note);
  task.schedule = job.id;
  job.runs ??= job.lastTask
    ? [{ task: job.lastTask, at: null, manual: false, note: "" }]
    : [];
  job.runs.unshift({
    task: task.id,
    at: new Date(time).toISOString(),
    manual,
    note,
  });
  job.lastTask = task.id;
  if (!manual) advanceSchedule(job, time);
  return task;
}
