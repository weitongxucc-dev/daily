PRAGMA busy_timeout=5000;
PRAGMA synchronous=FULL;

CREATE TABLE IF NOT EXISTS Member(
  projectId TEXT NOT NULL, botId TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('execute','review')),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  PRIMARY KEY(projectId,botId)
) STRICT;

-- One row per formal item. Neither the board column nor the Home queue is writable.
CREATE TABLE IF NOT EXISTS WorkItem(
  projectId TEXT NOT NULL, itemId TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('meeting','chat','board')),
  sourceId TEXT NOT NULL, title TEXT NOT NULL,
  phase TEXT NOT NULL DEFAULT 'open' CHECK(phase IN (
    'open','offered','accepted','running','manual','submitted','done',
    'changed','failed','rejected','disputed','approval','sending','unknown','linked'
  )),
  revision INTEGER NOT NULL DEFAULT 0,
  dependencyId TEXT, inputRevision INTEGER,
  executorId TEXT, requestId TEXT, assignmentId TEXT, acceptedAt INTEGER,
  fencingToken INTEGER NOT NULL DEFAULT 0, expires INTEGER,
  draft TEXT NOT NULL DEFAULT '', reviewerId TEXT, detail TEXT,
  idempotencyKey TEXT, externalId TEXT,
  PRIMARY KEY(projectId,itemId),
  UNIQUE(projectId,source,sourceId),
  UNIQUE(projectId,requestId),
  UNIQUE(idempotencyKey),
  FOREIGN KEY(projectId,dependencyId) REFERENCES WorkItem(projectId,itemId),
  CHECK(dependencyId IS NULL OR dependencyId<>itemId),
  CHECK((phase IN ('running','sending','approval')) = (expires IS NOT NULL))
) STRICT;
