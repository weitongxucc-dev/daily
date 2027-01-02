// Provider owns models, eligibility and snapshots. This adapter owns only target bindings.
import { ModelSelectionContract, resolve, check, failures, snapshot } from '@provider/contract'
import { reset, S as source, variants, capabilities } from '@provider/state'
import { T, P, S, copy } from './store'

export function service(ready = false) {
  if (!ready) return { models: [], defaults: [], ready: false }
  reset(true)
  const models = source.models
    .filter((m) => !m.owner)
    .flatMap(variants)
    .map((m) => ({ ...m, capabilities: capabilities(m) }))
  return {
    ready: true,
    models,
    defaults: copy(source.defaults),
    local: copy(source.projects[1].overrides['project_role_default:0']),
  }
}
export function options(p = P()) {
  return T().service.models.filter(
    (m) => !p.restricted || (m.sourceKind === 'local_runtime' && m.routeVerified),
  )
}
export function context(b, author = null, p = P()) {
  return {
    botId: b.id,
    roleRev: b.revs.length + 1,
    grantVersion: p.seats[b.id]?.version || 0,
    authorized: true,
    projectId: p.id,
    allowedIds: options(p).map((x) => x.connectionId),
    strict: true,
    author,
    roleSlot: ModelSelectionContract.roleSlot[author ? 3 : b.slot],
    privacyTier: p.restricted ? 'local_offline_only' : 'standard',
  }
}
export function resolveModel(b, q = null, seat = S(b), review = null, p = P()) {
  const i = review ? 3 : b.slot,
    source = T().service
  const selection = resolve({
    turn_once: review ? review.model : q?.turn,
    thread: review ? null : q?.session,
    bot_project_default: review ? null : seat.model,
    project_role_default: p.defaults[i] ?? (p.restricted ? source.local : null),
    global_role_default: source.defaults[i],
  })
  const c = context(b, review?.author, p)
  const m = source.models.find(
    (x) => x.connectionId === selection?.connectionId && x.modelId === selection?.modelId,
  )
  const failureCode = check(m, {
    ...c,
    hasBinding: !!selection,
    overrideScope: selection?.overrideScope,
  })
  if (failureCode)
    return {
      failureCode,
      localEngineering:
        p.restricted && c.roleSlot === 'engineering_exec' && !options(p).some((x) => !check(x, c)),
    }
  return { ...m, ...selection, privacyTier: c.privacyTier, roleSlot: c.roleSlot, failureCode }
}
export function freezeModel(b, selection, author = null) {
  const c = context(b, author)
  c.authorized = !!(b.active && S(b).joined && S(b).grant)
  const m = options().find(
    (x) => x.connectionId === selection.connectionId && x.modelId === selection.modelId,
  )
  return { ...snapshot(m, c, selection), healthState: m.healthState, failureCode: null }
}
export const modelError = (m) =>
  m.localEngineering ? '工程执行暂无合规本机模型' : m.failureCode ? failures[m.failureCode] : ''
