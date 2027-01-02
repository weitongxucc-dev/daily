let before = ['读取订单实付金额', '直接使用商品合计作为应退金额', '按一次确认提交退款', '记录门店处理结果'],
  after = ['读取订单实付金额', '全额退款以实付金额为上限', '提交前检查优惠抵扣和实付金额', '记录门店处理结果']
mounts[7] = (p, k) => {
  const decisions = [null, null, null, null]
  let h = bar(p, '退款规则 · 逐项审阅'),
    area = scroll(p),
    f = foot(p),
    textmode = !k.project.demo,
    base = k.project.demo && before.join('\n'),
    other = k.project.demo && after.join('\n'),
    left,
    right
  if (!k.project.demo) {
    base = other = ''
    h.firstChild.textContent = '自由文本对比'
  } else {
    fill(h)
    opt(h, ['逐项审阅', '自由文本对比'], (i) => {
      textmode = !!i
      draw()
    })
  }
  function draw() {
    area.replaceChildren()
    f.replaceChildren()
    if (textmode) {
      let cols = div(area, 'cols pad')
      const field = (n, v) => {
        let w = div(cols)
        N(w, 'b', n)
        let t = N(w, 'textarea', v, 'code')
        t.rows = 7
        t.style.width = '100%'
        t.oninput = () => {
          k.dirty(true)
          compare()
        }
        return t
      }
      left = field('原文', base)
      right = field('修订稿', other)
      let view = div(area, 'patch')
      function compare() {
        base = left.value
        other = right.value
        view.replaceChildren()
        let d = diffLines(base, other, { timeout: 300 })
        if (!d) return blank(view, '内容过长，请分段比较')
        for (let v of d)
          div(view, 'code ' + (v.added ? 'ins' : v.removed ? 'out' : ''), (v.added ? '+ ' : v.removed ? '− ' : '  ') + v.value)
      }
      compare()
      sm(f, '以行为单位')
      fill(f)
      btn(f, '下载修订稿', () => dl('修订稿.txt', other), 'Download')
    } else {
      let a = div(area, 'paper')
      sm(a, '工作稿　·　2 处修订')
      N(a, 'h1', '全额退款处理规则')
      before.forEach((s, i) => {
        let d = div(a, 'change')
        let r = row(d)
        sm(r, '第 ' + (i + 1) + ' 条')
        fill(r)
        if (s === after[i]) {
          sm(r, i === 0 ? '人工锁定' : '无改动')
          N(d, 'p', s)
          return
        }
        sm(r, decisions[i] === null ? '待决定' : decisions[i] ? '已采纳' : '已保留原文')
        N(d, 'p', s, 'out')
        N(d, 'p', after[i], 'ins')
        if (decisions[i] !== null) d.classList.add(decisions[i] ? 'accepted' : 'kept')
        let tools = row(d)
        for (const yes of [false, true]) {
          const chosen = decisions[i] === yes
          const choice = btn(
            tools,
            yes ? '采纳' : '保留原文',
            () => {
              decisions[i] = yes
              k.dirty(true)
              draw()
            },
            chosen ? 'Check' : '',
            chosen ? 'primary' : ''
          )
          choice.setAttribute('aria-pressed', String(chosen))
        }
        ib(tools, 'MessageSquarePlus', '添加审阅意见', async () => {
          let v = await ask('第 ' + (i + 1) + ' 条', [['意见', '', true]])
          if (v)
            k.cite(7, '第 ' + (i + 1) + ' 条', v[0], () => {
              h.querySelector('button').click()
              highlight(area.querySelectorAll('.change')[i])
            })
        })
      })
      sm(f, decisions.filter((x) => x !== null).length + ' / 2 已审阅')
      fill(f)
      btn(f, '重置', () => {
        decisions.fill(null)
        k.dirty(false)
        draw()
      })
      const exportReview = btn(
        f,
        '导出已审稿',
        () => {
          if (decisions.slice(1, 3).includes(null)) return tip('请先处理两处建议')
          dl('退款规则.md', before.map((s, i) => i + 1 + '. ' + (decisions[i] ? after[i] : s)).join('\n'))
        },
        'Download',
        'primary'
      )
      exportReview.disabled = decisions.slice(1, 3).includes(null)
    }
  }
  draw()
}
