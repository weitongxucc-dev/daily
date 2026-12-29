PRAGMA busy_timeout = 3000;
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sessions (
  sessionId TEXT PRIMARY KEY, projectId TEXT NOT NULL, botId TEXT NOT NULL,
  origin TEXT NOT NULL, capabilitySnapshot TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('ready','running','waiting_for_peer','needs_fde')),
  checkpoint TEXT NOT NULL, UNIQUE(projectId, botId)
) STRICT;
-- One execution slot per synthetic project. Waiting sessions never hold it.
CREATE UNIQUE INDEX IF NOT EXISTS execution_slot ON sessions(projectId) WHERE status='running';

CREATE TABLE IF NOT EXISTS evidence (
  ref TEXT PRIMARY KEY, projectId TEXT NOT NULL, times TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS facts (
  revision TEXT PRIMARY KEY, projectId TEXT NOT NULL, rule TEXT NOT NULL,
  value TEXT NOT NULL, validFrom INTEGER NOT NULL, recordedAt INTEGER NOT NULL,
  validTo INTEGER, supersededBy TEXT REFERENCES facts(revision),
  evidenceRef TEXT NOT NULL REFERENCES evidence(ref), UNIQUE(projectId,rule,recordedAt)
) STRICT;

CREATE TABLE IF NOT EXISTS mail (
  messageId TEXT PRIMARY KEY, projectId TEXT NOT NULL, threadId TEXT NOT NULL,
  sender TEXT NOT NULL REFERENCES sessions, recipient TEXT NOT NULL REFERENCES sessions,
  origin TEXT NOT NULL, hopCount INTEGER NOT NULL CHECK(hopCount BETWEEN 1 AND 2),
  kind TEXT NOT NULL CHECK(kind IN ('Consult','Work','Review')), question TEXT NOT NULL,
  capabilitySnapshot TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('sent','replied','escalated')),
  answer TEXT, evidenceRefs TEXT, evidenceGrade TEXT
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS one_wait ON mail(sender) WHERE status='sent';
CREATE UNIQUE INDEX IF NOT EXISTS one_parent ON mail(recipient) WHERE status='sent';

CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY, projectId TEXT NOT NULL, author TEXT NOT NULL REFERENCES sessions,
  origin TEXT NOT NULL, artifactId TEXT NOT NULL, version INTEGER NOT NULL,
  body TEXT NOT NULL, evidenceRefs TEXT NOT NULL, UNIQUE(projectId,artifactId,version)
) STRICT;
CREATE TABLE IF NOT EXISTS handoffs (
  messageId TEXT PRIMARY KEY REFERENCES mail, versionId TEXT NOT NULL REFERENCES artifacts,
  status TEXT NOT NULL CHECK(status IN ('offered','accepted','needs_review','stale')),
  checks TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS tool_attempts (
  projectId TEXT NOT NULL, idempotencyKey TEXT NOT NULL, sessionId TEXT NOT NULL,
  targetSystem TEXT NOT NULL, actionKind TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','succeeded','unknown')),
  receiptRef TEXT, PRIMARY KEY(projectId,idempotencyKey)
) STRICT;
CREATE TABLE IF NOT EXISTS spans (
  id INTEGER PRIMARY KEY, projectId TEXT NOT NULL, sessionId TEXT NOT NULL,
  title TEXT NOT NULL, messageId TEXT REFERENCES mail, status TEXT NOT NULL,
  startMs INTEGER NOT NULL, endMs INTEGER NOT NULL, detail TEXT NOT NULL,
  botId TEXT NOT NULL, origin TEXT NOT NULL, capabilitySnapshot TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS costs (
  spanId INTEGER PRIMARY KEY REFERENCES spans,
  bucket TEXT NOT NULL CHECK(bucket IN ('subscription','api_actual','estimated','local')),
  amount REAL CHECK(amount >= 0)
) STRICT;
