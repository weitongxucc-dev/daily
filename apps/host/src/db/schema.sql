CREATE TABLE projects (
  projectId TEXT PRIMARY KEY, name TEXT NOT NULL
) STRICT;

CREATE TABLE bots (
  botId TEXT PRIMARY KEY, name TEXT NOT NULL, roleRev INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL CHECK(active IN (0,1)), hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1)),
  always_active INTEGER NOT NULL DEFAULT 0 CHECK(always_active = (botId='fdeer')),
  CHECK(always_active=0 OR active=1)
) STRICT;
CREATE TRIGGER protect_chief BEFORE DELETE ON bots WHEN OLD.always_active=1 BEGIN
  SELECT RAISE(ABORT,'ALWAYS_ACTIVE');
END;
CREATE TRIGGER stable_identity BEFORE UPDATE OF botId ON bots BEGIN
  SELECT RAISE(ABORT,'STABLE_ID');
END;
INSERT INTO bots(botId,name,active,always_active) VALUES
  ('fdeer','Fdeer',1,1), ('zhiwei','知微',0,0), ('mingyuan','明远',0,0),
  ('xingzhi','行之',0,0), ('ziyan','紫烟',0,0);

CREATE TABLE project_memberships (
  projectId TEXT REFERENCES projects, botId TEXT REFERENCES bots, active INTEGER NOT NULL CHECK(active IN (0,1)),
  PRIMARY KEY(projectId,botId)
) STRICT;

CREATE TABLE work_items (
  itemId TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects, title TEXT NOT NULL,
  executorMode TEXT NOT NULL CHECK(executorMode IN ('self','single_bot')), botId TEXT REFERENCES bots,
  status TEXT NOT NULL DEFAULT 'todo', CHECK((executorMode='self')=(botId IS NULL)),
  UNIQUE(projectId,itemId), UNIQUE(projectId,itemId,botId)
) STRICT;
CREATE VIRTUAL TABLE work_search USING fts5(projectId UNINDEXED, itemId UNINDEXED, title);
CREATE TRIGGER index_item AFTER INSERT ON work_items BEGIN
  INSERT INTO work_search VALUES(NEW.projectId,NEW.itemId,NEW.title);
END;
CREATE TRIGGER unindex_item AFTER DELETE ON work_items BEGIN
  DELETE FROM work_search WHERE projectId=OLD.projectId AND itemId=OLD.itemId;
END;
CREATE TRIGGER reindex_item AFTER UPDATE OF title ON work_items BEGIN
  UPDATE work_search SET title=NEW.title WHERE projectId=OLD.projectId AND itemId=OLD.itemId;
END;

CREATE TABLE settings_overrides (
  scope TEXT NOT NULL, projectId TEXT REFERENCES projects, botId TEXT REFERENCES bots, itemId TEXT,
  value TEXT NOT NULL CHECK(json_valid(value)),
  FOREIGN KEY(projectId,botId) REFERENCES project_memberships,
  FOREIGN KEY(projectId,itemId) REFERENCES work_items(projectId,itemId),
  CHECK((scope='global' AND projectId IS NULL AND botId IS NULL AND itemId IS NULL)
     OR (scope='project' AND projectId IS NOT NULL AND botId IS NULL AND itemId IS NULL)
     OR (scope='bot' AND projectId IS NOT NULL AND botId IS NOT NULL AND itemId IS NULL)
     OR (scope='task' AND projectId IS NOT NULL AND botId IS NULL AND itemId IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX setting_key ON settings_overrides(scope,ifnull(projectId,''),ifnull(botId,''),ifnull(itemId,''));

CREATE TABLE assignments (
  assignmentId TEXT PRIMARY KEY, requestId TEXT NOT NULL, projectId TEXT NOT NULL,
  itemId TEXT NOT NULL, botId TEXT NOT NULL, acceptedAt INTEGER NOT NULL, status TEXT NOT NULL,
  UNIQUE(projectId,requestId), UNIQUE(projectId,assignmentId,itemId,botId),
  FOREIGN KEY(projectId,itemId,botId) REFERENCES work_items(projectId,itemId,botId),
  FOREIGN KEY(projectId,botId) REFERENCES project_memberships
) STRICT;
CREATE TABLE runs (
  runId TEXT PRIMARY KEY, projectId TEXT NOT NULL, assignmentId TEXT NOT NULL UNIQUE,
  itemId TEXT NOT NULL, botId TEXT NOT NULL, status TEXT NOT NULL, startMs INTEGER NOT NULL, endMs INTEGER,
  adapter TEXT NOT NULL, settings TEXT NOT NULL CHECK(json_valid(settings)), reservedCents INTEGER NOT NULL,
  UNIQUE(projectId,runId),
  FOREIGN KEY(projectId,assignmentId,itemId,botId) REFERENCES assignments(projectId,assignmentId,itemId,botId)
) STRICT;
CREATE UNIQUE INDEX active_run ON runs(projectId,itemId) WHERE status='running';

CREATE TABLE work_steps (
  stepId TEXT PRIMARY KEY, projectId TEXT NOT NULL, runId TEXT NOT NULL, stepIndex INTEGER NOT NULL,
  title TEXT NOT NULL, status TEXT NOT NULL, UNIQUE(projectId,runId,stepId), UNIQUE(projectId,runId,stepIndex),
  FOREIGN KEY(projectId,runId) REFERENCES runs(projectId,runId)
) STRICT;
CREATE TABLE agent_messages (
  messageId TEXT PRIMARY KEY, projectId TEXT NOT NULL, runId TEXT NOT NULL, role TEXT NOT NULL,
  content TEXT NOT NULL, UNIQUE(projectId,runId,messageId),
  FOREIGN KEY(projectId,runId) REFERENCES runs(projectId,runId)
) STRICT;
CREATE TABLE trace_spans (
  id TEXT PRIMARY KEY, projectId TEXT NOT NULL, runId TEXT NOT NULL, stepId TEXT NOT NULL,
  roundIndex INTEGER NOT NULL, role TEXT NOT NULL, lane TEXT NOT NULL, messageId TEXT,
  startMs INTEGER NOT NULL, endMs INTEGER NOT NULL CHECK(endMs>=startMs), detail TEXT NOT NULL,
  FOREIGN KEY(projectId,runId,stepId) REFERENCES work_steps(projectId,runId,stepId),
  FOREIGN KEY(projectId,runId,messageId) REFERENCES agent_messages(projectId,runId,messageId)
) STRICT;
CREATE TABLE tool_attempts (
  attemptId TEXT PRIMARY KEY, projectId TEXT NOT NULL, runId TEXT NOT NULL, stepId TEXT NOT NULL,
  idempotencyKey TEXT NOT NULL UNIQUE, targetSystem TEXT NOT NULL, actionKind TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','succeeded','failed','unknown')), receiptRef TEXT,
  FOREIGN KEY(projectId,runId,stepId) REFERENCES work_steps(projectId,runId,stepId)
) STRICT;
CREATE TABLE artifacts (
  artifactId TEXT PRIMARY KEY, projectId TEXT NOT NULL, runId TEXT NOT NULL, stepId TEXT NOT NULL,
  version INTEGER NOT NULL, lifecycle TEXT NOT NULL DEFAULT 'working', content TEXT NOT NULL,
  UNIQUE(projectId,artifactId,version),
  FOREIGN KEY(projectId,runId,stepId) REFERENCES work_steps(projectId,runId,stepId)
) STRICT;
CREATE TABLE dependencies (
  depId TEXT PRIMARY KEY, projectId TEXT NOT NULL, itemId TEXT NOT NULL, dependsOnItemId TEXT,
  depKind TEXT NOT NULL, requiredArtifactVersion INTEGER, gateMode TEXT NOT NULL,
  CHECK(itemId<>dependsOnItemId),
  FOREIGN KEY(projectId,itemId) REFERENCES work_items(projectId,itemId),
  FOREIGN KEY(projectId,dependsOnItemId) REFERENCES work_items(projectId,itemId)
) STRICT;
CREATE TABLE reviews (
  verdictId TEXT PRIMARY KEY, projectId TEXT NOT NULL, artifactId TEXT NOT NULL, targetArtifactVersion INTEGER NOT NULL,
  reviewerId TEXT NOT NULL, checks TEXT NOT NULL, verdict TEXT NOT NULL,
  FOREIGN KEY(projectId,artifactId,targetArtifactVersion) REFERENCES artifacts(projectId,artifactId,version)
) STRICT;
CREATE TABLE decisions (
  decisionId TEXT PRIMARY KEY, projectId TEXT NOT NULL, itemId TEXT NOT NULL, actorId TEXT NOT NULL,
  decision TEXT NOT NULL, decidedAt INTEGER NOT NULL,
  FOREIGN KEY(projectId,itemId) REFERENCES work_items(projectId,itemId)
) STRICT;
CREATE TABLE acceptances (
  acceptanceId TEXT PRIMARY KEY, projectId TEXT NOT NULL, artifactId TEXT NOT NULL, version INTEGER NOT NULL,
  actorId TEXT NOT NULL, decision TEXT NOT NULL, decidedAt INTEGER NOT NULL, evidenceRef TEXT NOT NULL,
  FOREIGN KEY(projectId,artifactId,version) REFERENCES artifacts(projectId,artifactId,version)
) STRICT;
