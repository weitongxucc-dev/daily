import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync,
  unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { workspace } from './workspace-fixture.ts'
import { actions, digest, manifest, produce, sign } from './delivery-fixture.ts'
import { createDelivery } from '../src/service/delivery-record.ts'
import { csvCell, escapeHtml } from '../src/service/export-format.ts'
import { modelEvaluator, runEvalSuite } from '../src/service/evals.ts'

test('H1 evidence gate, project-local sources, append-only scope versions and fenced suite binding', async t => {
  const { db, call, projectId, other } = await workspace(t)
  const base = '/projects/' + projectId + '/problems'
  const input = { title: '提醒延迟', sourceKey: '会议一', evidenceRefs: [] }
  const draft = await call(base, input)
  assert.equal(draft.status, 'draft')
  assert.equal((await call(base, input, 409)).code, 'DUPLICATE_PROBLEM')
  assert.deepEqual(await call(base), [draft])
  const path = base + '/' + draft.problemId
  const foreign = path.replace(projectId, other)
  const refs = { evidenceRefs: ['会议一#58'] }
  await call(foreign, undefined, 403)
  await call(foreign + '/confirm', refs, 403)
  const second = await call(base.replace(projectId, other), { ...input, ...refs })
  assert.equal((await call(base.replace(projectId, other) + '/' + second.problemId + '/confirm', {})).status, 'confirmed')
  const criteria = [{ acId: 'AC1', description: '及时送达', sampleRef: '样本一' }]
  await call(path + '/scopes', { criteria }, 409)
  for (const evidenceRefs of [[], ['  '], [null]]) await call(path + '/confirm', { evidenceRefs }, 400)
  assert.equal((await call(path)).status, 'draft')
  assert.equal((await call(path + '/confirm', refs)).status, 'confirmed')
  await call(foreign + '/scopes', { criteria }, 403)
  await call(foreign + '/scopes', undefined, 403)
  for (const invalid of [[], [{}], [...criteria, ...criteria]]) await call(path + '/scopes', { criteria: invalid }, 400)
  const first = await call(path + '/scopes', { criteria })
  assert.equal(first.version, 'S-01')
  assert.equal(first.status, 'active')
  const original = () => db.prepare('SELECT * FROM acceptance_scopes WHERE scopeId=?').get(first.scopeId)
  const snapshot = original()
  const next = await call(path + '/scopes', { criteria: [{ ...criteria[0], sampleRef: '样本二' }] })
  assert.equal(next.version, 'S-02')
  assert.deepEqual(original(), snapshot)
  assert.deepEqual(await call(path + '/scopes'), [{ ...first, status: 'superseded' }, next])
  for (const sql of ['UPDATE acceptance_scopes SET revision=9', 'DELETE FROM acceptance_scopes',
    'INSERT OR REPLACE INTO acceptance_scopes SELECT * FROM acceptance_scopes']) assert.throws(() => db.exec(sql))
  const suite = { name: '是否送达', scopeId: next.scopeId }
  await call('/projects/' + other + '/evals/suites', suite, 403)
  assert.equal((await call('/projects/' + projectId + '/evals/suites', suite)).scopeId, next.scopeId)
})

test('H2 deterministic replay counts FN, FP, regressions and only known costs within the suite', async t => {
  const predictions: Record<string, boolean[]> = {
    first: [true,true,false,false], next: [false,true,true,false], failed: [false,false,true,true],
    unknown: [true,true,false,false]
  }
  const { db, projectId, other, call } = await workspace(t, ({ input, label }) => {
    const i = Number(input.at(-1))
    return { actual: predictions[label][i], costCents: label === 'unknown' && i === 0 ? null : i + 1 }
  })
  const base = '/projects/' + projectId + '/evals/suites'
  const suite = await call(base, { name: '是否准时' })
  assert.deepEqual(await call(base), [suite])
  const path = base + '/' + suite.suiteId
  const foreign = path.replace(projectId, other)
  await call(path + '/run', { label: 'first' }, 400)
  for (const input of ['credential=value', '/Users/me/x', 'x/etc/passwd', 'session: value', 'Bearer opaque',
    '{"tokens":["example"]}', 'credentialRef:example', 'passwordHash=example']) {
    await call(path + '/cases', { input, expected: true }, 400)
  }
  await call(path + '/cases', { input: '样本', expected: 'false' }, 400)
  const cases = []
  for (let i = 0; i < 4; i++) cases.push(await call(path + '/cases', { input: '样本' + i, expected: i < 2 }))
  assert.deepEqual(await call(path + '/cases'), cases)
  await call(path + '/cases', { input: '样本0', expected: false }, 409)
  await call(foreign + '/cases', { input: '其他', expected: true }, 403)
  await call(foreign + '/cases', undefined, 403)
  await call(foreign + '/run', { label: 'first' }, 403)
  await call(foreign + '/runs', undefined, 403)
  const run = (label: string) => call(path + '/run', { label })
  const a = await run('first')
  assert.equal(a.passRate, 1)
  assert.equal(a.regressionCount, 0)
  const b = await run('next')
  assert.deepEqual([b.total,b.passed,b.failed,b.missed,b.falsePositives,b.regressionCount], [4,2,2,1,1,2])
  assert.deepEqual([b.passRate,b.missRate,b.falsePositiveRate,b.totalCostCents,b.avgCostCentsPerPassed],
    [0.5,0.5,0.5,10,5])
  const c = await run('failed')
  assert.deepEqual([c.passed,c.regressionCount,c.totalCostCents,c.avgCostCentsPerPassed], [0,2,10,null])
  const d = await run('unknown')
  assert.deepEqual([d.totalCostCents,d.avgCostCentsPerPassed], [null,null])
  assert.deepEqual(await call(path + '/runs'), [a,b,c,d])
  assert.equal(db.prepare('SELECT count(*) n FROM eval_case_results').get()!.n, 16)
  for (const table of ['eval_runs','eval_case_results']) {
    assert.throws(() => db.exec('UPDATE ' + table + ' SET runId=runId'))
    assert.throws(() => db.exec('DELETE FROM ' + table))
    assert.throws(() => db.exec('INSERT OR REPLACE INTO ' + table + ' SELECT * FROM ' + table))
  }
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON eval_case_results BEGIN SELECT RAISE(ABORT,'disk'); END")
  await call(path + '/run', { label: 'first' }, 500)
  assert.deepEqual(await call(path + '/runs'), [a,b,c,d])
})

test('H2 structured model sees only the sample and criterion, malformed output leaves no run', async t => {
  const { call, db, projectId } = await workspace(t)
  const base = '/projects/' + projectId + '/evals/suites'
  const { suiteId } = await call(base, { name: '是否送达' })
  const path = base + '/' + suiteId
  await call(path + '/cases', { input: '已送达', expected: true })
  await call(path + '/run', { label: '未配置' }, 409)
  let output = '{"actual":true,"costCents":0}'
  const evaluate = modelEvaluator(() => ({
    id: 'offline', capabilities: [], requiredPermissions: [],
    async execute(context) {
      assert.doesNotMatch(context.prompt, /expected|回放一/)
      assert.match(context.prompt, /是否送达.*已送达/)
      assert.equal(context.workMode, 'read_only')
      return output
    }
  }))
  const run = () => runEvalSuite(db, projectId, suiteId, { label: '回放一' }, evaluate)
  await assert.rejects(run, { code: 'INVALID_MODEL_OUTPUT' })
  assert.deepEqual(await call(path + '/runs'), [])
  output = '{"actual":true}'
  const result = await run()
  assert.deepEqual([result.passed,result.totalCostCents,result.falsePositiveRate], [1,null,null])
})

test('I1–I2 renders only portal data, privately publishes and verifies bytes, detects tampering', async t => {
  const { db, projectId, other, host, itemId, call, dir } = await workspace(t)
  await produce(host, projectId, itemId)
  const delivery = createDelivery(db, projectId, manifest(itemId))
  const path = '/projects/' + projectId + '/deliveries/' + delivery.deliveryId + '/exports'
  const foreign = path.replace(projectId, other)
  const data = { format: 'markdown', targetDir: join(dir, 'markdown') }
  await call(path, data, 409)
  await call(foreign, data, 403)
  await call(foreign, undefined, 403)
  assert.deepEqual(await call(path), [])
  const { change, complete } = actions(db, delivery)
  const effective = complete()
  for (const format of ['markdown','html','csv']) {
    if (format === 'html') change('sign', sign(effective))
    const targetDir = join(dir, format)
    const saved = await call(path, { format, targetDir })
    const name = 'delivery.' + (format === 'markdown' ? 'md' : format)
    const file = join(targetDir, name), index = join(targetDir, 'manifest.json')
    assert.deepEqual(readdirSync(targetDir).sort(), [name,'manifest.json'])
    assert.equal(statSync(targetDir).mode & 0o777, 0o700)
    for (const f of [file,index]) assert.equal(statSync(f).mode & 0o777, 0o600)
    const content = readFileSync(file, 'utf8'), bytes = readFileSync(index, 'utf8')
    assert.deepEqual(saved, { exportId: saved.exportId, format, manifestSha256: digest(bytes), fileCount: 1, verified: true })
    assert.deepEqual(JSON.parse(bytes).files, [{ name, size: Buffer.byteLength(content), sha256: digest(content) }])
    assert.doesNotMatch(content + bytes, /prompt|diff|Bot讨论|cost|terminal|\/Users|secret|周总|BX-0681|AC1|RET-02|内部/)
    assert.match(content, /离线制品/)
    if (format === 'html') {
      assert.match(content, /客户当面确认/)
      assert.doesNotMatch(content, /<script|https?:|href=|src=/i)
    }
    if (format === 'csv') assert.match(content, /^"项目","结果"\r\n/)
    const check = '/' + saved.exportId + '/verify'
    await call(foreign + check, {}, 403)
    const verify = () => call(path + check, {})
    assert.deepEqual(await verify(), { exportId: saved.exportId, manifestSha256: digest(bytes),
      verified: true, mismatchedFiles: [] })
    await call(path, { format, targetDir }, 409)
    appendFileSync(file, 'changed')
    assert.deepEqual((await verify()).mismatchedFiles, [name])
    writeFileSync(file, content)
    writeFileSync(index, '{"files":[{"name":"/Users/private"}]}')
    assert.deepEqual((await verify()).mismatchedFiles, ['manifest.json'])
    unlinkSync(file)
    symlinkSync(index, file)
    const broken = await verify()
    assert.equal(broken.verified, false)
    assert.deepEqual(broken.mismatchedFiles, [name,'manifest.json'])
  }
  const history = await call(path)
  assert.equal(history.length, 3)
  assert.doesNotMatch(JSON.stringify(history), /targetDir/)
  for (const targetDir of ['relative',dir + '/folder/../traversal']) await call(path, { ...data, targetDir }, 400)
  const empty = join(dir, 'empty'), link = join(dir, 'link'), file = join(dir, 'file')
  mkdirSync(empty)
  symlinkSync(empty, link)
  writeFileSync(file, 'protected')
  for (const targetDir of [empty,link,file]) await call(path, { ...data, targetDir }, 409)
  await call(path, { ...data, targetDir: join(link, 'child') }, 400)
  assert.equal(readFileSync(file, 'utf8'), 'protected')
  assert.deepEqual(readdirSync(empty), [])
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON delivery_exports BEGIN SELECT RAISE(ABORT,'disk'); END")
  const before = readdirSync(dir)
  await call(path, { ...data, targetDir: join(dir, 'failure') }, 500)
  assert.deepEqual(readdirSync(dir), before)
  assert.deepEqual(await call(path), history)
})

test('CSV escapes quotes and prefixes formulas, HTML escapes markup and attribute delimiters', () => {
  for (const prefix of ['=','+','-','@','\t','\r']) assert.equal(csvCell(prefix + '1'), '"\'' + prefix + '1"')
  assert.equal(csvCell('a,"b"'), '"a,""b"""')
  assert.equal(escapeHtml('<"x" & \'y\'>'), '&lt;&quot;x&quot; &amp; &#39;y&#39;&gt;')
})
