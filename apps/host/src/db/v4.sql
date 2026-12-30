ALTER TABLE runs ADD COLUMN lease_ttl_ms INTEGER NOT NULL DEFAULT 60000 CHECK(lease_ttl_ms>0);

-- Existing model, user and tool messages have no mail envelope.
ALTER TABLE agent_messages ADD COLUMN from_bot_id TEXT REFERENCES bots;
ALTER TABLE agent_messages ADD COLUMN to_bot_id TEXT REFERENCES bots;
ALTER TABLE agent_messages ADD COLUMN parent_id TEXT REFERENCES agent_messages;
ALTER TABLE agent_messages ADD COLUMN thread_id TEXT;
ALTER TABLE agent_messages ADD COLUMN origin_ref TEXT;
ALTER TABLE agent_messages ADD COLUMN hop_count INTEGER CHECK(hop_count BETWEEN 1 AND 2);
ALTER TABLE agent_messages ADD COLUMN kind TEXT CHECK(kind IN ('ask','reply','status_only'));
ALTER TABLE agent_messages ADD COLUMN status TEXT CHECK(status IN ('sent','replied','escalated','expired'));
ALTER TABLE agent_messages ADD COLUMN evidence_refs TEXT CHECK(json_valid(evidence_refs));
ALTER TABLE agent_messages ADD COLUMN evidence_grade TEXT CHECK(evidence_grade IN ('anchored','unverified_peer_note'));
CREATE INDEX mail_waits ON agent_messages(projectId,from_bot_id,to_bot_id) WHERE status='sent';
CREATE TABLE mail_audit_log (
  auditId INTEGER PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects, botId TEXT NOT NULL,
  reason TEXT NOT NULL, recorded_at INTEGER NOT NULL
) STRICT;

ALTER TABLE reviews RENAME TO reviews_v3;
CREATE TABLE reviews (
  verdictId TEXT PRIMARY KEY, projectId TEXT NOT NULL, artifactId TEXT NOT NULL, targetArtifactVersion INTEGER NOT NULL,
  reviewer_id TEXT NOT NULL, author_bot_id TEXT NOT NULL, checks TEXT NOT NULL, verdict TEXT NOT NULL,
  reviewerId TEXT GENERATED ALWAYS AS (reviewer_id),
  CHECK(reviewer_id <> author_bot_id),
  FOREIGN KEY(projectId,artifactId,targetArtifactVersion) REFERENCES artifacts(projectId,artifactId,version)
) STRICT;
INSERT INTO reviews(verdictId,projectId,artifactId,targetArtifactVersion,reviewer_id,author_bot_id,checks,verdict)
  SELECT v.verdictId,v.projectId,v.artifactId,v.targetArtifactVersion,v.reviewerId,
    (SELECT r.botId FROM artifacts a JOIN runs r USING(projectId,runId)
     WHERE a.projectId=v.projectId AND a.artifactId=v.artifactId AND a.version=v.targetArtifactVersion),
    CASE WHEN json_valid(v.checks) THEN v.checks ELSE json_quote(v.checks) END,
    v.verdict FROM reviews_v3 v ORDER BY v.rowid;
DROP TABLE reviews_v3;
CREATE TRIGGER review_insert BEFORE INSERT ON reviews WHEN
  EXISTS(SELECT 1 FROM reviews WHERE verdictId=NEW.verdictId OR rowid=NEW.rowid)
  OR NOT EXISTS(SELECT 1 FROM artifacts a JOIN runs r USING(projectId,runId)
    WHERE a.projectId=NEW.projectId AND a.artifactId=NEW.artifactId AND a.version=NEW.targetArtifactVersion
      AND r.botId=NEW.author_bot_id)
BEGIN SELECT RAISE(ABORT,'invalid review'); END;
CREATE TRIGGER review_update BEFORE UPDATE ON reviews BEGIN SELECT RAISE(ABORT,'immutable review'); END;
CREATE TRIGGER review_delete BEFORE DELETE ON reviews BEGIN SELECT RAISE(ABORT,'immutable review'); END;

CREATE TABLE cost_ledger (
  entryId INTEGER PRIMARY KEY, projectId TEXT NOT NULL, runId TEXT NOT NULL, stepId TEXT NOT NULL UNIQUE,
  bucket TEXT NOT NULL CHECK(bucket IN ('subscription','api_actual','estimated','local')),
  cost_cents INTEGER CHECK(cost_cents>=0), recorded_at INTEGER NOT NULL,
  FOREIGN KEY(projectId,runId,stepId) REFERENCES work_steps(projectId,runId,stepId)
) STRICT;
CREATE INDEX project_costs ON cost_ledger(projectId,bucket);
CREATE TABLE event_watchers (
  watcherId TEXT PRIMARY KEY, projectId TEXT NOT NULL, itemId TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK(target_type IN ('client_reply','pr_ci','post_launch_metric')),
  wake_policy TEXT NOT NULL CHECK(wake_policy IN ('failure','decision')),
  last_checked_at INTEGER, status TEXT NOT NULL CHECK(status IN ('watching','woken','unknown')),
  FOREIGN KEY(projectId,itemId) REFERENCES work_items(projectId,itemId)
) STRICT;
