CREATE TABLE project_repos (
  projectId TEXT PRIMARY KEY REFERENCES projects,
  path TEXT NOT NULL, bindingId TEXT NOT NULL UNIQUE
) STRICT;

CREATE TABLE action_approvals (
  approvalId TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects,
  itemId TEXT, action TEXT NOT NULL, summary TEXT NOT NULL,
  requestId TEXT NOT NULL, scopeHash TEXT NOT NULL, inputRevision TEXT NOT NULL,
  createdAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL CHECK(expiresAt>createdAt),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  decidedAt INTEGER, reason TEXT, runId TEXT UNIQUE,
  CHECK((status='pending')=(decidedAt IS NULL)),
  CHECK(runId IS NULL OR status='approved'),
  UNIQUE(projectId,requestId),
  FOREIGN KEY(projectId,itemId) REFERENCES work_items(projectId,itemId),
  FOREIGN KEY(projectId,runId) REFERENCES runs(projectId,runId)
) STRICT;
CREATE INDEX pending_approvals ON action_approvals(projectId,expiresAt) WHERE status='pending';

CREATE TABLE work_item_plans (
  planId TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects,
  goal TEXT NOT NULL, items TEXT NOT NULL CHECK(json_type(items)='array'),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','confirmed','rejected')),
  createdAt INTEGER NOT NULL, decidedAt INTEGER,
  CHECK((status='draft')=(decidedAt IS NULL))
) STRICT;
CREATE INDEX project_plans ON work_item_plans(projectId,createdAt);
