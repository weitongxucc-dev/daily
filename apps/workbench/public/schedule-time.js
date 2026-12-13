const minuteMs = 60000;
const dayMs = 24 * 60 * minuteMs;

export function scheduleZone(value) {
  try { return new Intl.DateTimeFormat("en", { timeZone: value || undefined }).resolvedOptions().timeZone; }
  catch { throw Error("请输入有效的时区，例如 Asia/Shanghai 或 UTC。"); }
}

function wallClock(zone) {
  const format = new Intl.DateTimeFormat("en-GB", { timeZone: scheduleZone(zone), year: "numeric",
    month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" });
  return ms => {
    const parts = Object.fromEntries(format.formatToParts(ms).map(part => [part.type, +part.value]));
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  };
}

function offsets(wall, day) {
  return [...new Set([-36, -12, 12, 36].map(hour => {
    const instant = day + hour * 60 * minuteMs;
    return wall(instant) - instant;
  }))];
}

function instants(wall, target, shift) {
  return shift.map(offset => target - offset).filter(ms => wall(ms) === target).sort((a, b) => a - b);
}

export function localScheduleTime(ms, zone) {
  return new Date(wallClock(zone)(ms)).toISOString().slice(0, 19);
}

export function resolveScheduleTime(value, zone) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(value || ""))
    throw Error("请填写明确的执行日期和时间。");
  const wall = wallClock(zone), target = Date.parse(value + "Z");
  if (!Number.isFinite(target) || !new Date(target).toISOString().startsWith(value))
    throw Error("日期或时间无效。");
  const day = Math.floor(target / dayMs) * dayMs;
  const matches = instants(wall, target, offsets(wall, day));
  if (matches.length !== 1) throw Error(matches.length ?
    "该时间在夏令时切换时出现两次，请另选时间。" : "该时间因时区时钟切换而不存在，请另选时间。");
  return matches[0];
}

function cronField(text, min, max) {
  const values = new Set();
  for (const part of text.split(",")) {
    const match = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!match) throw Error("Cron 使用五个数字字段，支持 *、范围、列表和步长。");
    const [start, end] = match[1] === "*" ? [min, max] : match[1].split("-").map(Number);
    const last = end ?? (match[2] ? max : start), step = Number(match[2] || 1);
    if (start < min || last > max || start > last || step < 1 || step > max - min + 1)
      throw Error("Cron 字段超出范围。");
    for (let n = start; n <= last; n += step) values.add(n);
  }
  return values;
}

export function nextCron(expression, after, zone) {
  const fields = String(expression).trim().split(/\s+/);
  if (fields.length !== 5) throw Error("Cron 需要分、时、日、月、星期五个字段。");
  const [minute, hour, day, month, week] = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]]
    .map(([min, max], i) => cronField(fields[i], min, max));
  const times = [...hour].flatMap(h => [...minute].map(m => (h * 60 + m) * minuteMs)).sort((a, b) => a - b);
  const wall = wallClock(zone), first = Math.floor(wall(after) / dayMs) * dayMs;
  for (let date = first; date < first + 9 * 366 * dayMs; date += dayMs) {
    const civil = new Date(date);
    const dom = day.has(civil.getUTCDate()), dow = week.has(civil.getUTCDay()) || (!civil.getUTCDay() && week.has(7));
    if (!month.has(civil.getUTCMonth() + 1) || !(fields[2] === "*" || fields[4] === "*" ? dom && dow : dom || dow)) continue;
    const shift = offsets(wall, date);
    for (const time of times) {
      if (date + time - Math.min(...shift) <= after) continue;
      // Execute only once when clocks repeat a wall minute; nonexistent minutes are skipped.
      const occurrence = instants(wall, date + time, shift)[0];
      if (occurrence > after) return occurrence;
    }
  }
  throw Error("Cron 表达式没有可执行日期。");
}

export function parsePlan(text, now = Date.now(), timeZone) {
  let str = text.trim();
  const explicit = /^(?:时区\s*([\w+\-/]+)\s+|(北京时间|UTC)\s*[，,：:\s]*)/u.exec(str);
  if (explicit) {
    timeZone = explicit[1] || (explicit[2] === "UTC" ? "UTC" : "Asia/Shanghai");
    str = str.slice(explicit[0].length);
  }
  timeZone = scheduleZone(timeZone);
  let match = /^(\d+)\s*(秒|分钟)后[，,\s]*(.+)$/u.exec(str);
  if (match) {
    const amount = Number(match[1]), factor = match[2] === "秒" ? 1000 : minuteMs;
    if (!Number.isSafeInteger(amount) || amount < 1 || amount * factor > 366 * dayMs)
      throw Error("延时时间须在 1 秒至 366 天之间。");
    return { prompt: match[3], timeZone, at: Math.ceil(now / 1000) * 1000 + amount * factor };
  }
  match = /^每(?:隔)?\s*(\d+)\s*分钟[，,\s]*(.+)$/u.exec(str);
  if (match) {
    const minutes = Number(match[1]);
    if (!minutes || minutes > 525600) throw Error("分钟间隔须在 1 至 525600 之间。");
    return { prompt: match[2], timeZone, minutes, at: Math.ceil(now / 1000) * 1000 + minutes * minuteMs };
  }
  match = /^(每天|每个?工作日|每周[一二三四五六日天]|今天|明天)\s*(凌晨|早上|上午|中午|下午|晚上)?\s*(\d{1,2})\s*(?:(?:点\s*(?:(\d{1,2})\s*分|半)?)|(?:[:：]\s*(\d{2})))[，,\s]*(.+)$/u.exec(str);
  if (!match) {
    const partial = /^(每天|每个?工作日|每周[一二三四五六日天])[，,\s]*(.+)$/u.exec(str);
    if (!partial) return null;
    const [, frequency, prompt] = partial;
    const days = frequency.startsWith("每周") ? "日一二三四五六".indexOf(frequency.at(-1).replace("天", "日")) :
      frequency.endsWith("工作日") ? "1-5" : "*";
    return { mode: "periodic", days: String(days), prompt, timeZone, ambiguous: true };
  }
  const [, frequency, period, hourText, chineseMinutes, colonMinutes, prompt] = match;
  let hour = Number(hourText);
  const minute = Number(chineseMinutes || colonMinutes || (/点\s*半/u.test(str) ? 30 : 0));
  if (hour > 23 || minute > 59 || (period && (hour > 12 || hour < 1)))
    throw Error("时间无效，请核对小时与分钟。");
  if (["下午", "晚上", "中午"].includes(period) && hour < 12) hour += 12;
  if (["凌晨", "上午", "早上"].includes(period) && hour === 12) hour = 0;
  if (frequency === "今天" || frequency === "明天") {
    const date = new Date(localScheduleTime(now, timeZone) + "Z");
    if (frequency === "明天") date.setUTCDate(date.getUTCDate() + 1);
    date.setUTCHours(hour, minute, 0, 0);
    const at = resolveScheduleTime(date.toISOString().slice(0, 19), timeZone);
    if (at <= now) throw Error("这个时间已经过去，请选择未来时间。");
    return { prompt, timeZone, at };
  }
  const dow = frequency.startsWith("每周") ? "日一二三四五六".indexOf(frequency.at(-1).replace("天", "日")) :
    frequency.endsWith("工作日") ? "1-5" : "*";
  return { prompt, timeZone, cron: [minute, hour, "*", "*", dow].join(" ") };
}
