// Deterministic local Bot fixture. Each worker owns a separate SQLite connection.
import { parentPort, workerData } from 'node:worker_threads';
import { openBoard } from './board.mjs';

const { file, projectId, itemId, assignmentId, now } = workerData;
const host = openBoard(file, [projectId], () => now);
const project = host.project(projectId);
try {
  project.accept(itemId, assignmentId);
  const lease = project.start(itemId, assignmentId);
  const { title, executorId } = project.get(itemId);
  project.save(lease, executorId + ' 核对稿 · ' + title);
  parentPort.postMessage(lease);
  // Hold every worker at the barrier until all six leases are visible.
  parentPort.once('message', () => host.close());
} catch (error) {
  host.close();
  throw error;
}
