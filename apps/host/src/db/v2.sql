ALTER TABLE runs ADD COLUMN fencing_token INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN lease_owner TEXT;
ALTER TABLE runs ADD COLUMN lease_expires_at INTEGER;
ALTER TABLE runs ADD COLUMN checkpoint_step INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN spent_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN required_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN pause_reason TEXT;
ALTER TABLE runs ADD COLUMN resumed_from_run_id TEXT REFERENCES runs(runId);
-- v1 had no lease. Treat unfinished runs as expired and retain their committed emissions.
UPDATE runs SET fencing_token=rowid, lease_expires_at=CASE WHEN status='running' THEN 0 END,
  checkpoint_step=(SELECT count(*) FROM work_steps w WHERE w.runId=runs.runId AND w.stepIndex>0
    AND (runs.status='running' OR w.stepIndex < (SELECT max(stepIndex) FROM work_steps WHERE runId=runs.runId)));
CREATE UNIQUE INDEX run_generation ON runs(projectId,itemId,fencing_token);

-- Keep v1 read names. Rebuild to remove the old global key constraint.
ALTER TABLE tool_attempts RENAME TO attempts_v1;
CREATE TABLE tool_attempts (
  attemptId TEXT PRIMARY KEY, projectId TEXT NOT NULL, runId TEXT NOT NULL, stepId TEXT NOT NULL,
  idempotency_key TEXT NOT NULL, target_system TEXT NOT NULL, action_kind TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','succeeded','failed','unknown')), receiptRef TEXT,
  payload_digest TEXT, fencing_token INTEGER NOT NULL, reconciled_by TEXT, reconciled_at INTEGER, reconcile_note TEXT,
  project_id TEXT GENERATED ALWAYS AS (projectId),
  idempotencyKey TEXT GENERATED ALWAYS AS (idempotency_key),
  targetSystem TEXT GENERATED ALWAYS AS (target_system),
  actionKind TEXT GENERATED ALWAYS AS (action_kind),
  UNIQUE(project_id,idempotency_key),
  FOREIGN KEY(projectId,runId,stepId) REFERENCES work_steps(projectId,runId,stepId)
) STRICT;
INSERT INTO tool_attempts(attemptId,projectId,runId,stepId,idempotency_key,target_system,action_kind,
  status,receiptRef,fencing_token)
  SELECT a.attemptId,a.projectId,a.runId,a.stepId,a.idempotencyKey,a.targetSystem,a.actionKind,
    a.status,a.receiptRef,r.fencing_token FROM attempts_v1 a JOIN runs r USING(projectId,runId);
DROP TABLE attempts_v1;

-- Preserve the v1 status API. The board reads only board_status.
ALTER TABLE work_items ADD COLUMN board_status TEXT GENERATED ALWAYS AS (
  CASE WHEN status IN ('running','paused','failed','cancelled') THEN 'in_progress' ELSE status END
) CHECK(board_status IN ('todo','in_progress','review','done'));

-- work_search remains available for legacy whole-token MATCH queries.
CREATE VIRTUAL TABLE work_items_fts USING fts5(projectId UNINDEXED, itemId UNINDEXED, title, tokenize='trigram');
INSERT INTO work_items_fts(projectId,itemId,title) SELECT projectId,itemId,title FROM work_items;
CREATE TRIGGER fts_insert AFTER INSERT ON work_items BEGIN
  INSERT INTO work_items_fts(projectId,itemId,title) VALUES(NEW.projectId,NEW.itemId,NEW.title);
END;
CREATE TRIGGER fts_update AFTER UPDATE OF title,projectId,itemId ON work_items BEGIN
  UPDATE work_items_fts SET projectId=NEW.projectId,itemId=NEW.itemId,title=NEW.title WHERE itemId=OLD.itemId;
END;
CREATE TRIGGER fts_delete AFTER DELETE ON work_items BEGIN
  DELETE FROM work_items_fts WHERE itemId=OLD.itemId;
END;
