import assert from 'node:assert/strict'

async function reader({ p, l, click, button, demo, tab, open, toggle }) {
  await demo()
  await toggle()
  await open(9, true)
  const area = l('.page2:visible .gray')
  async function settled() {
    await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    await l('.page2:visible:not([inert]) .pdf:not([aria-busy])').waitFor()
    return area.evaluate((n) => n.scrollTop)
  }
  for (const name of ['退款核对.pdf', '门店记录.docx', '退款页面.png']) {
    await click('[aria-label=打开启动台]')
    const data = await p.evaluate((n) => {
      if (!n.endsWith('.docx')) return assets[n]
      // Extend the short local fixture in memory to test a scrollable Word document.
      const doc = zip.unzipSync(sample(n)),
        path = 'word/document.xml'
      const xml = new DOMParser().parseFromString(decode(doc[path]), 'application/xml')
      const first = xml.getElementsByTagName('w:p')[0]
      for (let i = 0; i < 25; i++) first.after(first.cloneNode(true))
      doc[path] = new TextEncoder().encode(new XMLSerializer().serializeToString(xml))
      return btoa(Array.from(zip.zipSync(doc), (b) => String.fromCharCode(b)).join(''))
    }, name)
    await l('.launcher input[type=file]').setInputFiles({
      name,
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(data, 'base64')
    })
    await settled()
    const id = await l('.tab.active').getAttribute('data-key')
    assert.equal(await tab(id).innerText(), name)
    for (let i = 0; i < 8 && (await area.evaluate((n) => n.scrollHeight - n.clientHeight < 132)); i++) {
      await button('放大').click()
      await settled()
    }
    const set = async (y) =>
      assert.equal(
        await area.evaluate((n, y) => {
          n.scrollTop = y
          return n.scrollTop
        }, y),
        y,
        name + ' scroll range'
      )
    await set(129)
    await tab(9).click()
    await tab(id).click()
    assert.equal(await settled(), 129, name + ' tab')
    await set(132)
    await l('.project').nth(2).click()
    await demo()
    assert.equal(await settled(), 132, name + ' project')
    await p.setViewportSize({ width: 1492, height: 435 })
    assert.equal(await settled(), 132, name + ' resize')
    await p.setViewportSize({ width: 1452, height: 435 })
    assert.equal(await settled(), 132, name + ' restore width')
    if (name.endsWith('.pdf')) {
      await button('下一页').click()
      assert.equal(await settled(), 0)
      assert.match(await l('.page2:visible').innerText(), /2 \/ 2/)
      await set(94)
      await button('上一页').click()
      assert.equal(await settled(), 0)
    }
  }
  console.log('复检 P2-1 PDF / DOCX / PNG 切标签 129px、切项目和改宽 132px 保留，PDF 前后翻页归顶')
}
async function draft({ p, l, click, toggle, button, key }) {
  await toggle()
  await click('.quick button')
  const body = l('.draft .paper')
  const state = () => p.evaluate(() => [active.project.files.length, active.active.file.temporary, active.active.dirty])
  for (const contents of ['临时内容', '再次输入']) {
    await body.fill(contents)
    assert.deepEqual(await state(), [1, false, true])
    await body.fill('')
    assert.deepEqual(await state(), [0, true, false])
  }
  const closeEmpty = async () => {
    await click('.tab.active button+button')
    assert.equal(await l('.files button,.tab,.draft').count(), 0)
    assert.match(await l('.files').innerText(), /还没有项目文件/)
  }
  await closeEmpty()
  await click('.quick button')
  await button('源码').click()
  await l('.cm-content').click()
  await p.keyboard.insertText('一行源码')
  assert.deepEqual(await state(), [1, false, true])
  await key('ControlOrMeta+a')
  await key('Backspace')
  assert.deepEqual(await state(), [0, true, false])
  await closeEmpty()
  await l('.launcher input[type=file]').setInputFiles({
    name: '已命名.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('保留文件')
  })
  await body.fill('')
  assert.deepEqual(await state(), [1, false, true])
  await click('.tab.active button+button')
  assert.match(await l('.files').innerText(), /已命名\.md/)
  console.log('复检 P2-2 富文本与源码输入 → 清空 → 关闭，零残留，重输不重复建档，保留具名导入稿')
}
async function sheet({ p, l, click, button, key, open }) {
  await open(3, true)
  const value = l('[aria-label=单元格内容]')
  await value.fill('217')
  await value.press('Enter')
  const replace = async () => {
    // Import opens a separate tab. Only the carrier's in-place read replaces the working copy.
    await p.evaluate(() => {
      window.reading = active.active.api.read('新表.csv', new TextEncoder().encode('项目,金额\n核对,77'))
    })
    await l('dialog[open]').waitFor()
    assert.match(await l('dialog').innerText(), /替换.*工作副本/)
    assert.equal(await l('dialog .primary').innerText(), '继续打开')
    assert.equal(await l('dialog button:not(.primary)').innerText(), '取消')
    assert.ok(
      await l('dialog').evaluate(
        (n) => getComputedStyle(n).backgroundColor === getComputedStyle(document.querySelector('.page3 .bar')).backgroundColor
      )
    )
  }
  for (const cancel of [() => click('dialog button:not(.primary)'), () => key('Escape')]) {
    await replace()
    await cancel()
    await p.evaluate(() => window.reading)
    assert.equal(await l('dialog[open]').count(), 0)
    assert.ok(await value.isVisible())
    assert.equal(await value.inputValue(), '217')
    assert.ok(await button('撤销修改').isEnabled())
    await click('.theme')
  }
  await replace()
  await click('dialog .primary')
  await p.evaluate(() => window.reading)
  assert.equal(await l('.page3 [data-at=B2]').innerText(), '77')
  assert.ok(await button('撤销修改').isDisabled())
  console.log('复检 P2-4 表格原位替换使用应用弹窗，浅深主题、取消 / Esc 保留修改、继续打开替换通过')
}
export async function polish(session) {
  const tools = await session(1452, 435)
  await draft(tools)
  await reader(tools)
  await sheet(tools)
  await tools.p.close()
}
