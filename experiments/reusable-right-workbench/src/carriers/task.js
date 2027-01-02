mounts[10] = (p, k) => {
  let h = bar(p, '工作项 · 本地记录')
  fill(h)
  const steps = ['完成编码', '工作项验收', '制品测试', '正式部署', '客户签收', '业务效果'],
    outcomes = ['待观察', '证据不足', '未改善', '已恶化', '已改善未达标', '已改善且达标']
  let tasks = ['退款金额超出实付', '核对部分退货规则', '补充无券订单样本'].map((n, i) => ({
      name: n,
      owner: '待分配',
      records: [],
      history: [],
      outcome: outcomes[0]
    })),
    curr = 0
  btn(
    h,
    '新建',
    async () => {
      let r = await ask('新建工作项', [['标题']])
      if (r) {
        k.dirty(true)
        tasks.push({ name: r[0], owner: '待分配', records: [], history: [], outcome: outcomes[0] })
        curr = tasks.length - 1
        draw()
      }
    },
    'Plus'
  )
  btn(h, '导出', () => json('工作项记录', tasks), 'Download')
  let split = div(p, 'split'),
    list = div(split, 'rail'),
    area = scroll(split)
  function draw() {
    let t = tasks[curr]
    list.replaceChildren()
    area.replaceChildren()
    tasks.forEach((x, i) =>
      btn(
        list,
        x.name,
        () => {
          curr = i
          draw()
        },
        '',
        i === curr ? 'on' : ''
      )
    )
    let a = div(area, 'paper')
    N(a, 'h1', t.name)
    let r = row(a)
    btn(
      r,
      t.owner,
      async () => {
        let x = await ask('编辑工作项', [
          ['标题', t.name],
          ['负责人', t.owner]
        ])
        if (x) {
          k.dirty(true)
          ;[t.name, t.owner] = x
          draw()
        }
      },
      'Pencil'
    )
    btn(r, '核对材料', k.tray, 'NotebookPen')
    let heading = row(a)
    heading.classList.add('stephead')
    N(heading, 'h2', '交付记录')
    fill(heading)
    sm(heading, t.records.length + ' / 6')
    steps.forEach((s, i) => {
      let l = div(a, 'line')
      l.classList.add('step', t.records[i] ? 'done' : i === t.records.length ? 'now' : 'later')
      let mark = div(l, 'point')
      mark.append(icon(t.records[i] ? 'CircleCheck' : i === t.records.length ? 'CircleDot' : 'Circle'))
      N(l, 'b', s)
      fill(l)
      let record = t.records[i]
      if (record) {
        let b = btn(
          l,
          '已记录',
          async () => {
            let v = await ask(s, [['核对依据', record.note, true]], '更新记录')
            if (v) {
              k.dirty(true)
              t.history.push({ ...record })
              record.note = v[0]
              draw()
            }
          },
          'Check',
          'link'
        )
        N(a, 'p', record.note, 'muted')
      } else if (i === 5) {
        let o = sel(l, outcomes, async (v) => {
          if (v === outcomes[0]) return
          let r = await ask('记录业务效果', [['比较依据与观察周期', '', true]])
          if (r) {
            k.dirty(true)
            t.outcome = v
            t.records[i] = { step: s, note: r[0], result: v }
            draw()
          } else o.selectedIndex = 0
        })
        o.title = '前五步完成后可记录业务效果'
        o.disabled = t.records.length < 5
        if (!o.disabled) o.title = '记录业务效果'
      } else {
        let b = btn(
          l,
          '记录依据',
          async () => {
            let r = await ask(s, [['依据或回执', k.refs.at(-1)?.content || '', true]], '记录')
            if (r) {
              k.dirty(true)
              t.records.push({ step: s, note: r[0], date: new Date().toLocaleString() })
              draw()
            }
          },
          'Plus'
        )
        b.disabled = i !== t.records.length
      }
    })
    if (t.records[5]) N(a, 'p', '业务效果　' + t.outcome, 'quote')
    if (t.records.length)
      btn(
        a,
        '撤回最近一项',
        () => {
          k.dirty(true)
          t.history.push(t.records.pop())
          t.outcome = outcomes[0]
          draw()
        },
        'Undo2'
      )
  }
  draw()
}
