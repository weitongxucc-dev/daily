import { isEvidenceStatus, isIssueStatus, isRunStatus } from './index.ts';

const assertions: Array<[boolean, string]> = [
  [isIssueStatus('in_progress'), 'issue status'],
  [!isIssueStatus('unknown'), 'invalid issue status'],
  [isRunStatus('awaiting_approval'), 'run status'],
  [!isRunStatus('started'), 'invalid run status'],
  [isEvidenceStatus('approved'), 'evidence status'],
  [!isEvidenceStatus('pending'), 'invalid evidence status'],
];

for (const [condition, label] of assertions) {
  if (!condition) throw new Error(`Contract assertion failed: ${label}`);
}
