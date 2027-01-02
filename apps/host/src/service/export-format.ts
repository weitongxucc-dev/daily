import type { portal } from './portal.ts'

type Snapshot = ReturnType<typeof portal>
export type Format = 'markdown' | 'html' | 'csv'

const names: Record<string, string> = {
  effective: '已生效', signed: '已签收', improved: '已改善', frozen: '已冻结',
  online_software: '在线软件', offline_artifact: '离线制品', system_update: '系统更新',
  business_rule: '业务规则', policy_process: '制度流程',
  pass: '通过', return: '退回', env_blocked: '环境受限', needs_review: '待复核',
  client_in_person: '客户当面确认', external_receipt: '外部书面回执',
  pending_observation: '待观察', insufficient_evidence: '证据不足', worsened: '已恶化',
  unchanged: '未改善', improved_below_target: '已改善未达标', improved_on_target: '已改善且达标'
}
const label = (value: unknown) => names[String(value)] ?? '待核对'

function rows(snapshot: Snapshot) {
  const { version, stage, items, clauses, handovers, signature, outcome } = snapshot
  const data = [
    ['交付版本', '第 ' + version + ' 版'],
    ['当前状态', label(stage)],
    ...items.map(item => ['交付件 ' + item.position, label(item.kind) + (item.documented ? '（有凭据）' : '（待补凭据）')]),
    ...clauses.map(clause => ['验收条款 ' + clause.position, label(clause.status)]),
    ['交接完成数', handovers.completed + ' / ' + handovers.total],
    ['客户签收', signature ? label(signature.source) : '尚未签收']
  ]
  if (signature) data.push(['签收时间', new Date(Number(signature.signedAt)).toISOString()])
  data.push(['业务效果', label(outcome)])
  return data
}

export function csvCell(text: string) {
  const value = /^[=+@\-\t\r\n]/.test(text) ? "'" + text : text
  return '"' + value.replaceAll('"', '""') + '"'
}

export function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

export function render(snapshot: Snapshot, format: Format) {
  const data = rows(snapshot)
  if (format === 'csv') {
    return [['项目','结果'], ...data].map(row => row.map(csvCell).join(',') + '\r\n').join('')
  }
  if (format === 'html') {
    return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>交付清单</title>' +
      '<body><h1>交付清单</h1><table>' + data.map(([key, value]) =>
        '<tr><th scope="row">' + escapeHtml(key) + '</th><td>' + escapeHtml(value) + '</td></tr>').join('') +
      '</table></body></html>\n'
  }
  return '# 交付清单\n\n' + data.map(([key, value]) => '- ' + key + '　' + value + '\n').join('')
}
