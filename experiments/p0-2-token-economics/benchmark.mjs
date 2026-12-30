import { pathToFileURL } from 'node:url'
import { temporaryLedger } from './ledger.mjs'
import { approved, calculate, event, evidence, review } from './scenario.mjs'

export const modes = ['single', 'independent', 'parallel', 'watcher']
const cases = ['clean', 'recovery', 'aborted']

// All times, token blocks and prices are synthetic. No provider calls.
function diagnose(db, id, mode, scenario, shared, start) {
  let clock = start
  const parallel = mode === 'parallel'
  const independent = parallel || mode === 'independent'
  function model(bot, title, output, size, reason = 'base', raw = true) {
    const inputTokens = 200 + (shared ? 300 + (raw ? 600 : 0) : 4000)
    const startMs = clock
    clock += 300 + inputTokens + 4 * size
    db.transaction(() => db.record(id, {
      bot, title, startMs, endMs: clock, inputTokens, outputTokens: size,
      status: output ? 'done' : 'error', bucket: 'estimated', amount: inputTokens + 3 * size,
      payload: { reason, raw: !shared || raw, ref: evidence.ref, output }
    }))
    return output
  }
  function human(verdict) {
    const startMs = clock
    clock += 30000
    db.transaction(() => db.record(id, {
      bot: 'fde', title: 'manual_check', lane: 'tool', bucket: 'local',
      startMs, endMs: clock, payload: { verdict }
    }))
  }

  const author = parallel ? 'calculator' : 'writer'
  // Once dispatched, the parallel branch costs tokens even if the writer aborts.
  let challenge
  if (parallel) {
    challenge = model('challenger', 'challenge', { ref: evidence.ref,
      openQuestions: ['clock_alignment', 'delivery_vs_open'] }, 160, 'base', false)
  }
  const challengeEnd = clock
  clock = start
  if (scenario !== 'clean') {
    model(author, 'draft', null, 40, 'failure')
    if (scenario === 'aborted') return
  }
  const diagnosis = calculate(evidence)
  const recovery = scenario === 'recovery'
  let draft = model(author, 'draft', { ...diagnosis, author, version: 1,
    write: recovery ? 480 : diagnosis.write }, parallel ? 120 : 300, recovery ? 'retry' : 'base')

  clock = Math.max(clock, challengeEnd)
  for (let round = 1; round <= 2; round++) {
    const verdict = review(draft, independent ? 'reviewer' : 'fde', evidence)
    if (independent) model('reviewer', 'review', verdict, 100, round === 1 ? 'base' : 'rework')
    else human(verdict)
    if (approved(verdict)) {
      const result = parallel ? model('editor', 'merge', { ...draft, challenge,
        reviewedVersion: verdict.targetVersion }, 280, 'base', false) : draft
      const accepted = result.write === diagnosis.write && result.notify === diagnosis.notify
        && result.ref === evidence.ref && result.version === verdict.targetVersion
      db.transaction(() => db.record(id, { bot: 'fixture', title: 'acceptance', lane: 'tool',
        bucket: 'local', startMs: clock, endMs: clock, payload: { accepted, result } }))
      return
    }
    if (round === 2 || !verdict.checks.some(c => c.status === 'conflict')) return
    draft = model(author, 'correct', { ...diagnosis, author, version: 2 }, parallel ? 120 : 300, 'rework')
  }
}

export function run(db, mode, scenario, shared) {
  const id = [mode, scenario, shared ? 'shared' : 'full'].join('/')
  db.message(id)
  const dispatch = at => diagnose(db, id, mode, scenario, shared, at)
  if (mode === 'watcher') {
    db.write("INSERT INTO watchers VALUES(?,0,'watching')", id)
    for (let t = 10000; t < 60000; t += 10000) event(db, id, 'tick', t, dispatch)
    event(db, id, 'client_reply', 60000, dispatch)
  } else dispatch(0)
  return db.trace(id)
}

const sum = (rows, key) => rows.some(row => row[key] == null)
  ? 'unknown' : rows.reduce((total, row) => total + row[key], 0)

export function summarize(trials) {
  const spans = trials.flat()
  const models = spans.filter(s => s.lane === 'model')
  const accepted = trials.filter(trial => trial.some(s => s.title === 'acceptance' && s.payload.accepted)).length
  const cost = rows => rows.some(s => s.bucket !== 'estimated' || s.amount === 'unknown')
    ? 'unknown' : sum(rows, 'amount')
  const estimated = cost(models)
  const losses = {}
  for (const reason of ['failure', 'retry', 'rework']) {
    const rows = models.filter(s => s.payload.reason === reason)
    losses[reason] = { calls: rows.length, amount: cost(rows) }
  }
  return {
    trials: trials.length, accepted, calls: models.length, input: sum(models, 'inputTokens'),
    output: sum(models, 'outputTokens'), estimated,
    perAccepted: accepted && estimated !== 'unknown' ? estimated / accepted : 'unknown',
    losses, interventions: spans.filter(s => s.title === 'manual_check').length,
    latencyMs: trials.map(trial => Math.max(...trial.map(s => s.endMs))),
    waitingCalls: trials.reduce((total, trial) => {
      const wake = trial.find(s => s.title === 'client_reply')
      return total + trial.filter(s => s.lane === 'model' && s.startMs < (wake?.endMs ?? 0)).length
    }, 0)
  }
}

export function benchmark(db) {
  return modes.map(mode => {
    const measure = shared => summarize(cases.map(scenario => run(db, mode, scenario, shared)))
    const shared = measure(true)
    const full = measure(false)
    const saved = full.input - shared.input
    return { mode, shared, full, inputSavings: `${saved}/${full.input}`,
      totalSavings: `${saved + full.output - shared.output}/${full.input + full.output}` }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ledger, close } = temporaryLedger()
  try {
    console.log(JSON.stringify(benchmark(ledger), null, 2))
  } finally {
    close()
  }
}
