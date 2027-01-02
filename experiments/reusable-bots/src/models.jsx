import React from 'react'
import { ChevronsUpDown, Plug, WifiOff } from 'lucide-react'
import { ModelPicker } from '@provider/picker'
import { roles, scopes, billing, privacy, check } from '@provider/contract'
import { brand } from '@provider/ui'
import { T, P, B, S, pause } from './store'
import { options, service, resolveModel, context, modelError } from './model-contract'
import { draw, change } from './ui'
export const slotNames = Object.values(roles)
export function Connect() {
  return (
    <button className="outline" onClick={() => change(T(), { service: service(true) })}>
      <Plug />
      接入演示服务
    </button>
  )
}
export function ModelButton({ b = B(), seat = S(b), mode = 'chat', q, review, slot }) {
  const backup = mode === 'backup',
    defaults = mode === 'defaults',
    edit = mode === 'edit'
  const current = resolveModel(b, q, seat, review)
  const stored = defaults
    ? P().defaults[slot] || (P().restricted ? T().service.local : T().service.defaults[slot])
    : backup
      ? seat.backup
      : current
  const selected = options().find(
    (x) => x.connectionId === stored?.connectionId && x.modelId === stored.modelId,
  )
  const c = context(b, review?.author)
  const models = options().filter(
    (m) =>
      !backup ||
      (m.connectionId !== current.connectionId && m.sourceKind === current.sourceKind && !check(m, c)),
  )
  const scopeKeys = defaults
    ? P().restricted
      ? ['project_role_default']
      : ['project_role_default', 'global_role_default']
    : review
      ? ['turn_once']
      : edit || backup
        ? ['bot_project_default']
        : ['turn_once', 'thread', 'bot_project_default']
  const apply = (key, value) => {
    if (defaults) (key === 'global_role_default' ? T().service.defaults : P().defaults)[slot] = value
    else if (review) review.model = value
    else if (backup) seat.backup = value
    else if (key === 'turn_once') q.turn = value
    else if (key === 'thread') {
      q.session = value
      if (value) q.turn = null
    } else {
      seat.model = value
      seat.backup = null
      if (q && value) q.turn = q.session = null
    }
    draw()
  }
  const label = backup
    ? '同范围备选'
    : defaults
      ? slotNames[slot]
      : review
        ? '复核模型'
        : edit
          ? '助手默认'
          : '切换模型'
  function pick(e) {
    const dialog = ModelPicker({
      anchor: e.currentTarget,
      models,
      context: c,
      current: stored,
      scopeKeys,
      label,
      onApply: (v) => apply(v.overrideScope, v),
      onFollow: (k) => apply(k, null),
    })
    dialog.addEventListener('keydown', (e) => e.stopPropagation())
  }
  if (!backup && current.localEngineering)
    return (
      <button className={q ? 'model' : 'line'} aria-label="配置本机模型" onClick={pick}>
        <span className="grow">
          {!q && <b>{modelError(current)}</b>}
          <small>本项目仅允许已验证的本机模型</small>
        </span>
        <span className="link">配置本机模型</span>
      </button>
    )
  return (
    <button
      className={edit || backup || defaults ? 'line' : 'model'}
      aria-label={label}
      onClick={pick}
      disabled={backup && !!current.failureCode}
    >
      {selected && <span dangerouslySetInnerHTML={{ __html: brand(selected.providerBrand, 18) }} />}
      <span className="grow">
        {(edit || backup || defaults) && <small>{label}</small>}
        {selected?.modelId || (backup ? '未指定' : modelError(current) || '选择模型')}
        {selected && q && <span className="scope"> · {scopes[current.overrideScope]}</span>}
        {selected && (edit || backup || defaults || review) && (
          <small>
            {[
              selected.accountLabel,
              billing[selected.billingBucket],
              stored.effort,
              !defaults && !backup && scopes[current.overrideScope],
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        )}
      </span>
      <ChevronsUpDown />
    </button>
  )
}
export function DemoService() {
  const svc = T().service
  return (
    <>
      <p>仅在浏览器内演练，未连接真实账户，不产生费用。</p>
      {!svc.ready ? (
        <Connect />
      ) : (
        <>
          <button
            className="outline"
            onClick={() => {
              svc.offline = !svc.offline
              svc.models.forEach((m) => {
                if (svc.offline) {
                  m.previous = m.healthState
                  m.healthState = 'disabled'
                } else m.healthState = m.previous
              })
              if (svc.offline)
                for (const p of T().projects) for (const b of T().bots) pause(b, '服务断连', p)
              draw()
            }}
          >
            <WifiOff />
            {svc.offline ? '恢复连接' : '模拟断连'}
          </button>
          <details>
            <summary>单个账户断连演练</summary>
            {svc.models
              .filter((m, i, a) => a.findIndex((v) => v.connectionId === m.connectionId) === i)
              .filter((m) => m.lost || m.healthState === 'capability_verified')
              .map((m) => (
                <button
                  disabled={svc.offline}
                  className="line"
                  key={m.connectionId}
                  onClick={() => {
                    for (const x of svc.models.filter((x) => x.connectionId === m.connectionId)) {
                      x.lost = !x.lost
                      x.healthState = x.lost ? 'disabled' : 'capability_verified'
                    }
                    if (m.lost)
                      for (const p of T().projects)
                        for (const b of T().bots) {
                          if (
                            resolveModel(b, null, S(b, p), null, p).failureCode === 'connection_removed'
                          )
                            pause(b, '模型账户断连', p)
                        }
                    draw()
                  }}
                >
                  <span className="grow">
                    {m.modelId} · {m.accountLabel}
                  </span>
                  {m.lost ? '恢复账户' : '断开账户'}
                </button>
              ))}
          </details>
        </>
      )}
    </>
  )
}
export function Service() {
  return (
    <>
      <h2>模型与执行引擎</h2>
      {!T().service.ready && !P().restricted ? (
        <p>尚未配置模型</p>
      ) : (
        <>
          {' '}
          <h3>默认分配 · {P().restricted ? '仅本机离线' : '常规'}</h3>
          {slotNames.map((name, i) => (
            <ModelButton
              key={name}
              mode="defaults"
              slot={i}
              seat={{}}
              b={{ id: 'defaults', slot: i, revs: [] }}
            />
          ))}
        </>
      )}
    </>
  )
}
export function ModelInfo({ m }) {
  return (
    <>
      {m.modelId} · {m.accountLabel} · {m.familyKey || '家族待确认'}
      <small>
        {scopes[m.overrideScope]} · 思考 {m.effort} · {billing[m.billingBucket]} ·{' '}
        {privacy[m.privacyTier]} · {roles[m.roleSlot]}
      </small>
    </>
  )
}
