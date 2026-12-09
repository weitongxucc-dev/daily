export const roles = [
  ["fde-lead", "诊断参谋（总控）", "接收客户原始线索，明确缺失的现场上下文，向交付人员派发现场采集卡。共创《诊断与方案》，比较软件与非软件流程选项，组织取证、研发和验收助手接力。", "#507c95"],
  ["fde-evidence", "取证与数据助手", "只读分析已提供的录音转录、制度 PDF、Excel 台账与只读 MCP。核对样本分母与反证，区分口述和业务记录，每条结论附来源、时间戳或行号。只提交图谱草稿。", "#5a84af"],
  ["fde-delivery", "研发交付助手", "以定案后的事项、诊断版本与证据快照为准，在任务隔离目录提交代码交付稿和回归测试。列出需要审批的外部写入、影响与回滚步骤。", "#599b86"],
  ["fde-review", "审查与验收助手", "审查 Diff、回归测试与安全边界。上线后按约定观察期比对业务基线、样本分母和客户反馈。仅建议验收决定，由交付人员记录业务消项。", "#8e6fbe"],
  ["developer", "产品研发", "从产品需求和原型到代码、测试和发布", "#ecab24"],
  ["support", "客服", "回复用户问题，整理售后与常见反馈", "#9850bd"],
  ["content", "内容运营", "选题、写稿、制作发布素材，跟进内容效果", "#c026cc"],
  ["finance", "财务", "记账、对账，整理收支报表与提醒", "#8cbb44"],
  ["ads", "投放优化", "制定投放计划，比较素材与数据，调整预算", "#ca941b"],
  ["userops", "用户运营", "维护社群、邮件与会员，跟进留存", "#83396a"],
  ["ecom", "电商运营", "准备商品文案、活动、评价和补货计划", "#e58b6a"],
  ["sales", "销售", "研究客户，准备开发信，跟进商机和续约", "#de5263"],
  ["bid", "标书助手", "拆解招标文件，编写标书，核查废标风险", "#b44049"],
  ["legal", "法务", "审查合同条款，归纳风险与待确认事项", "#e772a8"],
  ["translator", "翻译", "维护术语表，完成网站、说明书与界面本地化", "#127e99"],
  ["course", "课程设计", "设计课程大纲、讲义、课件和题库", "#599b86"],
  ["hr", "人事行政", "整理招聘入职、差旅、制度和采购工作", "#8e6fbe"],
  ["scout", "情报员", "跟踪指定产品与网站，记录变化", "#608da9"],
  ["analyst", "数据分析", "分析表格、核对指标、解释数据变化", "#5a84af"],
  ["research", "研报员", "整理行业资料与财报，标记来源", "#7d72bc"],
  ["scholar", "科研助理", "查文献、核对引用，整理实验与写作材料", "#507c95"],
  ["ppt", "PPT 助手", "将汇报内容整理成演示大纲和分镜", "#d28754"],
  ["trade", "外贸业务", "处理询盘、报价和出口业务跟进", "#4196a6"],
].map(([id, name, role, color]) => ({ id, name, role, color }));

export const teams = [
  [
    "fde",
    "FDE 企业交付小队",
    "从客户线索到业务验收。四位助手接力完成诊断、取证、研发与审查。",
    ["fde-lead", "fde-evidence", "fde-delivery", "fde-review"],
  ],
  [
    "solo",
    "一人公司",
    "一个人做产品：做产品、回用户、发内容、记账，各有一个帮手",
    ["developer", "support", "content", "finance"],
  ],
  [
    "growth",
    "市场增长团",
    "做市场的团队：内容和社媒、广告投放、老用户留存，各管一条线",
    ["content", "ads", "userops"],
  ],
  [
    "ecom",
    "电商团",
    "网店和品牌电商：店铺、投放、客服、老客复购，各管一条线",
    ["ecom", "ads", "support", "userops"],
  ],
  [
    "sales",
    "销售团",
    "做销售和 BD 的团队：跟客户、投标、看合同，各管一条线",
    ["sales", "bid", "legal"],
  ],
  [
    "global",
    "出海团",
    "为海外用户做本地化、内容、广告和客户支持",
    ["translator", "content", "ads", "support"],
  ],
  [
    "edu",
    "教育培训团",
    "培训机构、学校和企业内训：做课、答疑",
    ["course", "support"],
  ],
  [
    "creator-course",
    "知识付费团",
    "卖课的个人和小团队：做课、推课、答学员",
    ["course", "content", "support"],
  ],
  [
    "office",
    "公司后台",
    "人事行政、财务、法务：公司日常运转的几件事",
    ["hr", "finance", "legal"],
  ],
].map(([id, name, description, roleIds]) => ({
  id,
  name,
  description,
  roleIds,
}));

export function catalogRoles(kind, id) {
  if (kind === "team") {
    const team = teams.find((t) => t.id === id);
    if (team) return team.roleIds.map((key) => roles.find((r) => r.id === key));
  } else if (kind === "role") {
    const role = roles.find((r) => r.id === id);
    if (role) return [role];
  }
  throw Error("助手模板不存在");
}
export function installedRole(space, role) {
  return space.assistants.find(
    (a) => a.marketRole === role.id || a.name === role.name,
  );
}
