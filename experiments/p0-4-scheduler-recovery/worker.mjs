import assert from 'node:assert/strict';
import { Host } from './host.mjs';
import { approved, suspended, checkDraft } from './workload.mjs';

const [file, route, mode, target] = process.argv.slice(2);
const port = Number(target);
const host = new Host(file);
if (mode === 'write') {
  await suspended(host, 'interrupt', route);
  const lease = await approved(host, 'crash', route);
  await host.tick(lease, { port });
  throw new Error('Expected SIGKILL before receipt');
}
host.recover();
host.recover();
const crash = host.read('crash');
const wait = host.read('interrupt');
assert.equal(crash.status, 'reconcile');
assert.equal(host.attempt('crash').status, 'unknown');
assert.equal(host.attempt('crash').receipt, null);
assert.equal(await host.tick(crash, { port }), 'reconcile');
await assert.rejects(host.tick(crash, { resume: true, port }), /Invalid resume/);
assert.equal(wait.status, 'waiting');
checkDraft(crash.checkpoint);
checkDraft(wait.checkpoint);
if (route === 'B') assert.deepEqual(wait.checkpoint.interrupt, { version: 1 });
assert.equal(await host.tick(wait, { resume: true }), 'active');
assert.equal(await host.tick(wait, { port }), 'active');
assert.equal(await host.tick(wait), 'done');
assert.equal(host.attempt('interrupt').status, 'succeeded');
host.db.close();
