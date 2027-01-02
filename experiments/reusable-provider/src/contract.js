export const health = {
  not_found:'未发现', detected:'已检测工具', unauthenticated:'待登录',
  configured_untested:'已配置未测', text_verified:'文本测试通过', capability_verified:'能力已核验',
  auth_expired:'凭据失效', rate_limited_or_quota:'限流或额度不足', disabled:'已停用'
}
export const scopes = {turn_once:'仅本轮',thread:'当前会话',bot_project_default:'助手默认',
  project_role_default:'项目默认',global_role_default:'全局默认'}
export const roles = {deep_analysis:'深度分析',fast_response:'快速响应',engineering_exec:'工程执行',independent_review:'独立复核'}
export const privacy = {standard:'常规',approved_gateway_only:'仅指定网关',local_offline_only:'仅本机离线'}
export const billing = {subscription:'订阅额度',api_actual:'服务报告金额',estimated:'按量估算',
  client_billed:'客户结算',local_compute:'本机计算',unknown:'费用待确认'}
export const failures = {
  self_review:'作者不能复核自己的稿件',in_progress:'当前工作尚未结束',
  connection_removed:'原连接已停用或删除',invalid_selection:'选择已失效，请重新选择模型',
  unconfigured:'尚未配置或测试',unauthenticated:'请重新登录或更新凭据引用',
  scope_blocked:'超出项目允许的去向',material_blocked:'制度仅限本机检索，不能交给模型',
  family_conflict:'与作者属于同一家族',family_unknown:'无法确认模型家族',
  missing_capability:'尚未验证所需能力',budget_exceeded:'超过可用预算',
  rate_limited:'限流或额度不足',revoked:'授权已撤销或连接已停用',
  unknown_side_effect:'结果待核对，请先查阅外部回执'
}
export const ModelSelectionContract = Object.freeze({
  identity:['connectionId','accountLabel','providerBrand','modelId'],
  sourceKind:['cli_engine','provider_api','custom_gateway','local_runtime'],
  modelFamily:['confirmed','unknown'], billingBucket:Object.keys(billing),healthState:Object.keys(health),
  privacyTier:Object.keys(privacy),overrideScope:Object.keys(scopes),roleSlot:Object.keys(roles),
  failureCode:Object.keys(failures),
  executionSnapshot:'botId roleRev connectionId accountLabel modelId modelFamily effort overrideScope privacyTier billingBucket costSource grantVersion acknowledgedRisk'.split(' ')
})
export function resolve(layers) {
  const overrideScope = ModelSelectionContract.overrideScope.find(key=>layers[key]!=null)
  return overrideScope ? {...layers[overrideScope],overrideScope} : null
}
export function familyRisk(a,b) {
  if(!a || !b || [a,b].some(m=>m.modelFamily!=='confirmed'||!m.familyKey||!m.familySource)) return 'family_unknown'
  return a.familyKey===b.familyKey ? 'family_conflict' : null
}
export function check(m,c) {
  if(c.pendingWrite) return 'unknown_side_effect'
  if(!c.authorized) return 'revoked'
  if(c.overrideScope!=null&&!Object.hasOwn(scopes,c.overrideScope))return 'invalid_selection'
  if(m?.healthState==='disabled'||m?.enabled===false||(!m&&c.hasBinding))return 'connection_removed'
  if(c.localSearchOnly) return 'material_blocked'
  if(!m) return 'unconfigured'
  if(!ModelSelectionContract.sourceKind.includes(m.sourceKind)||!m.connectionId||!m.modelId||!c.projectId||!c.allowedIds?.includes(m.connectionId) || (m.owner && (m.owner!==c.projectId || c.overrideScope==='global_role_default')) ||
    !Object.hasOwn(privacy,c.privacyTier) ||
    (c.privacyTier==='approved_gateway_only' && !(m.sourceKind==='custom_gateway' && m.connectionId===c.gateway && m.routeVerified)) ||
    (c.privacyTier==='local_offline_only' && !(m.sourceKind==='local_runtime' && m.routeVerified && !m.cloud))) return 'scope_blocked'
  if(['auth_expired','unauthenticated'].includes(m.healthState)) return 'unauthenticated'
  if(m.healthState==='rate_limited_or_quota') return 'rate_limited'
  if(!['text_verified','capability_verified'].includes(m.healthState)) return 'unconfigured'
  if(!Object.hasOwn(roles,c.roleSlot) || (c.roleSlot==='engineering_exec' && m.sourceKind!=='cli_engine') ||
    (c.roleSlot!=='deep_analysis' && m.healthState!=='capability_verified') ||
    !m.slots?.includes(c.roleSlot)) return 'missing_capability'
  if(c.roleSlot==='independent_review' && c.author) {
    if(c.botId===c.author.botId) return 'self_review'
    if(c.strict && familyRisk(c.author,m)) return familyRisk(c.author,m)
  }
  if(c.overBudget) return 'budget_exceeded'
  return null
}
export function snapshot(m,c,selection) {
  const error=check(m,{...c,overrideScope:selection?.overrideScope})
  if(error) throw Error(error)
  if(!selection||!Object.hasOwn(scopes,selection.overrideScope)||
    (m.owner&&selection.overrideScope==='global_role_default')||
    (selection.connectionId&&selection.connectionId!==m.connectionId)||
    (selection.modelId&&selection.modelId!==m.modelId))throw Error('Invalid selection')
  const values={...m,...c,familyKey:m.familyKey??null,familySource:m.familySource??null,
    acknowledgedRisk:c.acknowledgedRisk===true,effort:selection.effort,overrideScope:selection.overrideScope}
  const keys=[...ModelSelectionContract.executionSnapshot,'familyKey','familySource','providerBrand','sourceKind','roleSlot','projectId']
  if(keys.some(k=>values[k]===undefined)) throw Error('Incomplete snapshot')
  return Object.freeze(Object.fromEntries(keys.map(k=>[k,values[k]])))
}
