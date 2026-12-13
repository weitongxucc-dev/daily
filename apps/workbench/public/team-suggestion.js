// No network or content reads while allocating work. Only compare the request
// with the names and public responsibilities already displayed in this room.
const specialties = [
  { work: /翻译|译稿|本地化|双语|英文/, role: /翻译|译稿|本地化|双语/,
    instruction: "给出目标语言版本，保留专有名词，单列需要确认的术语。" },
  { work: /表格|台账|数据|统计|核算|时间差|单元格/, role: /表格|核算|数据|统计|台账/,
    instruction: "核对数据口径，列明原始数值和计算过程，注明工作表及单元格。缺少样本时不要推断整体。" },
  { work: /访谈|录音|语音|转录|原话/, role: /录音|转录|访谈|纪要/,
    instruction: "摘出与问题相关的原话和时间点，区分亲历事实与回忆。没有转录时说明缺口。" },
  { work: /通知|文案|邮件|发言稿|公告|邀请函|撰写|写(?:作|一[篇份]|.*?成稿)|草稿|作品|作文|\.md\b/i,
    role: /写作|文案|编辑|撰写|内容运营/,
    instruction: "写出收件人可直接阅读的草稿。先写行动和时间，缺失的信息标为待定，不对外发送。" },
  { work: /排期|策划|活动|议程|读书会|安排/, role: /活动|议程|策划|会务|排期/,
    instruction: "列出时间、地点、参加者和准备事项，标出安排冲突与缺少的确认。" },
  { work: /核对|争议|分歧|审查|验收|不一致|风险|复核/, role: /核对|争议|审查|验收|风险|复核/,
    instruction: "独立复核关键说法，逐条列出证据、分歧和待决项，明确哪些判断仍需要人确认。" },
  { work: /调研|调查|研究|对比|分析/, role: /分析|调研|研究|对比/,
    instruction: "比较各项说法，标明资料出处、尚缺的证据和下一步要问的问题。" },
];

export function suggestDivision(text, people, lead, hasFiles = true) {
  const matches = specialties.filter(rule => rule.work.test(text));
  const scored = people.map(person => {
    const focus = matches.filter(rule => rule.role.test(person.name + " " + person.role));
    const rank = focus.length + (focus.some(rule => rule.role.test(person.name)) ? 2 : 0);
    return { person, focus, rank };
  });
  // Prefer a complementary specialty, with the coordinator as a tie breaker.
  function pick(except, covered) {
    const writer = !except && /请写|帮我写|撰写|成稿|写一[篇份]|作文/.test(text);
    const score = row => (!hasFiles && row.person.engine === "local" ? -100 : 0) + row.rank + (row.person.id === lead ? .5 : 0) +
      (writer && /写作|文案|编辑/.test(row.person.name) ? 8 : 0) +
      (row.focus.some(rule => !covered.includes(rule)) ? 4 : 0);
    return scored.filter(row => row !== except).sort((a,b) => score(b) - score(a))[0];
  }
  const first = pick(null, []);
  const second = pick(first, first.focus);
  return scored.map(row => {
    const primary = row === first;
    const rule = (primary ? null : row.focus.find(r => !first.focus.includes(r))) || row.focus[0];
    const fallback = primary ? "给出可执行的初稿，列出待确认事项。" : "独立核对原需求，标明不同意见、风险与待决项。";
    return { id: row.person.id, primary, selected: primary || row === second,
      instruction: rule?.instruction || fallback };
  });
}
