import { createHmac, randomBytes } from "node:crypto";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
function check(condition, reason) {
  if (!condition) throw new Error(reason);
}
function label(value, limit, name) {
  check(typeof value === "string", name + "无效");
  const result = value.trim();
  check(
    result.length > 0 &&
      result.length <= limit * 16 &&
      Array.from(segmenter.segment(result)).length <= limit,
    name + "为空或过长",
  );
  return result;
}
function ended(poll, now) {
  return Boolean(poll.closedAt || (poll.due && Date.parse(poll.due) <= now));
}
function ballotKey(box, id) {
  return createHmac("sha256", box.key).update(id).digest("hex");
}
function messageOf(space, params) {
  const room = space.channels.find((c) => c.id === params.channel);
  check(room && !room.assistantId, "请选择空间频道");
  return room;
}
export function pollCommand(space, op, p, post) {
  const room = messageOf(space, p),
    actor = p.actorId || "owner",
    now = Date.now();
  if (op === "poll.create") {
    const question = label(p.question, 300, "投票主题");
    check(
      Array.isArray(p.options) &&
        p.options.length >= 2 &&
        p.options.length <= 50,
      "投票需要 2–50 个选项",
    );
    const options = p.options.map((v) => label(v, 100, "选项"));
    check(
      new Set(options.map((v) => v.normalize().toLowerCase())).size ===
        options.length,
      "选项重复",
    );
    const max = p.max ?? 1;
    check(
      Number.isInteger(max) && max >= 1 && max <= options.length,
      "最多选择数无效",
    );
    let due = null;
    if (p.due) {
      const end = Date.parse(p.due);
      check(
        Number.isFinite(end) && end > now && end <= now + 90 * 86400000,
        "截止时间须在未来 90 天内",
      );
      due = new Date(end).toISOString();
    }
    const poll = {
      options,
      max,
      anonymous: p.anonymous === true,
      changeable: p.changeable !== false,
      due,
      closedAt: null,
    };
    const message = post(room, question, p.actorName || "我", {
      authorId: actor,
      poll,
    });
    (space.pollBoxes ??= {})[message.id] = {
      key: randomBytes(32).toString("hex"),
      ballots: {},
    };
    return message.id;
  }
  const message = room.messages.find((m) => m.id === p.id && !m.withdrawn);
  const poll = message?.poll,
    box = space.pollBoxes?.[p.id];
  check(poll && box, "投票已不存在");
  check(!ended(poll, now), "投票已结束");
  if (op === "poll.close") {
    check(message.authorId === actor, "只有发起人可结束投票");
    poll.closedAt = new Date(now).toISOString();
    return message.id;
  }
  check(op === "poll.vote", "未知投票操作");
  const key = ballotKey(box, actor);
  check(!box.ballots[key] || poll.changeable, "此投票不允许改选或撤回");
  check(
    Array.isArray(p.choices) && p.choices.length <= poll.max,
    "超过最多选择数",
  );
  const picks = [...new Set(p.choices)].sort((a, b) => a - b);
  check(
    picks.length === p.choices.length &&
      picks.every(
        (i) => Number.isInteger(i) && i >= 0 && i < poll.options.length,
      ),
    "选项无效",
  );
  if (picks.length)
    box.ballots[key] = poll.anonymous
      ? { picks }
      : { name: p.actorName || "我", picks };
  else delete box.ballots[key];
  return message.id;
}

// The ballot box and its per-poll lookup key never enter a client snapshot.
export function projectPoll(message, boxes, actor, now) {
  if (!message.poll) return message;
  const { poll, ...rest } = message;
  if (message.withdrawn) return rest;
  const box = boxes?.[message.id],
    mine = box?.ballots[ballotKey(box, actor.id)]?.picks || [];
  const ballots = Object.values(box?.ballots || {}),
    closed = ended(poll, now),
    creator = message.authorId === actor.id;
  const visible =
    closed || creator || mine.length > 0 || actor.role === "viewer";
  const result = {
    ...poll,
    mine,
    ended: closed,
    creator,
    turnout: ballots.length,
  };
  if (visible) {
    result.counts = poll.options.map(() => 0);
    if (!poll.anonymous) result.voters = poll.options.map(() => []);
    for (const vote of ballots)
      for (const option of vote.picks) {
        result.counts[option]++;
        result.voters?.[option].push(vote.name);
      }
  }
  return { ...rest, poll: result };
}
