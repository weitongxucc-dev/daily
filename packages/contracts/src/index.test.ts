import { isEvidenceStatus, isIssueStatus, isRunStatus, isSquadExecutionStrategy, isSquadRunStatus } from './index.ts';

const assertions: Array<[boolean, string]> = [
  [isIssueStatus('in_progress'), 'issue status'],
  [!isIssueStatus('unknown'), 'invalid issue status'],
  [isRunStatus('awaiting_approval'), 'run status'],
  [!isRunStatus('started'), 'invalid run status'],
  [isEvidenceStatus('approved'), 'evidence status'],
  [!isEvidenceStatus('pending'), 'invalid evidence status'],
  [isSquadExecutionStrategy('parallel'), 'squad strategy'],
  [!isSquadExecutionStrategy('round_robin'), 'invalid squad strategy'],
  [isSquadRunStatus('running'), 'squad run status'],
  [!isSquadRunStatus('dispatched'), 'invalid squad run status'],
];

for (const [condition, label] of assertions) {
  if (!condition) throw new Error(`Contract assertion failed: ${label}`);
}
