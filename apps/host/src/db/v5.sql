ALTER TABLE work_items ADD COLUMN needs_independent_review INTEGER NOT NULL DEFAULT 0
  CHECK(needs_independent_review IN (0,1));
ALTER TABLE work_items ADD COLUMN decision_reason TEXT CHECK(decision_reason IN
  ('approval','budget','permission','changed','failed','rejected','disputed','escalated','conflict'));
ALTER TABLE work_items ADD COLUMN due_at INTEGER;
ALTER TABLE work_items ADD COLUMN feedback_at INTEGER;
ALTER TABLE work_items ADD COLUMN owner_id TEXT;
-- Carry forward only the latest verdict on the current run's final output.
WITH final AS (
  SELECT r.projectId,r.itemId,a.artifactId,a.version FROM runs r JOIN artifacts a USING(projectId,runId)
    WHERE r.status='completed' AND r.fencing_token=(
      SELECT max(fencing_token) FROM runs WHERE projectId=r.projectId AND itemId=r.itemId)
    AND a.rowid=(SELECT max(rowid) FROM artifacts WHERE runId=r.runId)
), previous AS (
  SELECT w.itemId, (SELECT v.verdict FROM final f JOIN reviews v USING(projectId,artifactId)
    WHERE f.projectId=w.projectId AND f.itemId=w.itemId AND v.targetArtifactVersion=f.version
    ORDER BY v.rowid DESC LIMIT 1) verdict
  FROM work_items w WHERE w.status='review' AND w.executorMode='single_bot'
)
UPDATE work_items SET needs_independent_review=(p.verdict IS NOT 'approved'),
  decision_reason=CASE WHEN p.verdict IN ('needs_review','returned') THEN 'disputed' END
  FROM previous p WHERE work_items.itemId=p.itemId;
CREATE INDEX unknown_attempts ON tool_attempts(projectId,runId) WHERE status='unknown';

CREATE TABLE work_item_dependencies (
  projectId TEXT NOT NULL, itemId TEXT NOT NULL, dependsOnItemId TEXT NOT NULL,
  required_artifact_id TEXT REFERENCES artifacts(artifactId), required_artifact_version INTEGER,
  PRIMARY KEY(projectId,itemId,dependsOnItemId), CHECK(itemId<>dependsOnItemId),
  CHECK((required_artifact_id IS NULL)=(required_artifact_version IS NULL)),
  CHECK(required_artifact_version>0),
  FOREIGN KEY(projectId,itemId) REFERENCES work_items(projectId,itemId),
  FOREIGN KEY(projectId,dependsOnItemId) REFERENCES work_items(projectId,itemId)
) STRICT;
-- Pin by value. A foreign key to the version itself would prevent detecting a revision.
CREATE TABLE work_item_transitions (
  transitionId INTEGER PRIMARY KEY, projectId TEXT NOT NULL, itemId TEXT NOT NULL,
  actorId TEXT NOT NULL, decision TEXT NOT NULL, from_status TEXT NOT NULL, to_status TEXT NOT NULL,
  previous_reason TEXT, detail TEXT NOT NULL, decided_at INTEGER NOT NULL,
  FOREIGN KEY(projectId,itemId) REFERENCES work_items(projectId,itemId)
) STRICT;
CREATE TRIGGER transition_append BEFORE INSERT ON work_item_transitions
WHEN EXISTS(SELECT 1 FROM work_item_transitions WHERE transitionId=NEW.transitionId)
BEGIN SELECT RAISE(ABORT,'immutable transition'); END;
CREATE TRIGGER transition_update BEFORE UPDATE ON work_item_transitions
BEGIN SELECT RAISE(ABORT,'immutable transition'); END;
CREATE TRIGGER transition_delete BEFORE DELETE ON work_item_transitions
BEGIN SELECT RAISE(ABORT,'immutable transition'); END;

CREATE TABLE meetings (
  meetingId TEXT PRIMARY KEY, projectId TEXT REFERENCES projects, title TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('recording','paused','archived')),
  mode TEXT NOT NULL CHECK(mode IN ('batch','mention_only')),
  createdAt INTEGER NOT NULL, archivedAt INTEGER, summary TEXT,
  CHECK((status='archived')=(archivedAt IS NOT NULL AND summary IS NOT NULL))
) STRICT;
CREATE TABLE audio_segments (
  segmentId TEXT PRIMARY KEY, meetingId TEXT NOT NULL REFERENCES meetings ON DELETE CASCADE,
  track TEXT NOT NULL CHECK(track IN ('mic','system')),
  startMs INTEGER NOT NULL CHECK(startMs>=0), endMs INTEGER NOT NULL CHECK(endMs>startMs),
  audio BLOB NOT NULL CHECK(length(audio)>0), sha256 TEXT NOT NULL CHECK(length(sha256)=64),
  transcription_state TEXT NOT NULL CHECK(transcription_state IN ('pending','done','failed')),
  UNIQUE(meetingId,segmentId), UNIQUE(meetingId,track,startMs)
) STRICT;
CREATE TABLE utterances (
  utteranceId TEXT PRIMARY KEY, meetingId TEXT NOT NULL REFERENCES meetings ON DELETE CASCADE,
  segmentId TEXT, startMs INTEGER NOT NULL CHECK(startMs>=0), endMs INTEGER NOT NULL CHECK(endMs>=startMs),
  speakerId TEXT, speakerLabel TEXT NOT NULL, text TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('interim','final','pending_review')),
  classification TEXT NOT NULL CHECK(classification IN ('consensus','dispute','open_question','action','discussion')),
  edited_from TEXT, reviewed_by TEXT NOT NULL DEFAULT '[]' CHECK(json_type(reviewed_by)='array'),
  CHECK(status='final' OR classification='discussion'),
  UNIQUE(meetingId,utteranceId), FOREIGN KEY(meetingId,segmentId) REFERENCES audio_segments(meetingId,segmentId)
) STRICT;
CREATE TABLE meeting_task_links (
  meetingId TEXT NOT NULL, utteranceId TEXT NOT NULL, actionIndex INTEGER NOT NULL CHECK(actionIndex>=0),
  projectId TEXT NOT NULL, itemId TEXT NOT NULL UNIQUE, confirmed_snapshot TEXT NOT NULL,
  snapshot_owner_id TEXT NOT NULL, snapshot_due_at INTEGER NOT NULL, snapshot_feedback_at INTEGER NOT NULL,
  createdAt INTEGER NOT NULL, source_removed INTEGER NOT NULL DEFAULT 0 CHECK(source_removed IN (0,1)),
  PRIMARY KEY(meetingId,utteranceId,actionIndex),
  FOREIGN KEY(projectId,itemId) REFERENCES work_items(projectId,itemId)
) STRICT;
-- Keep the source identity and promise after physical deletion of the recording.
CREATE TRIGGER link_insert BEFORE INSERT ON meeting_task_links WHEN
  NOT EXISTS(SELECT 1 FROM utterances u JOIN meetings m USING(meetingId)
    WHERE u.meetingId=NEW.meetingId AND u.utteranceId=NEW.utteranceId AND u.status='final'
      AND u.text=NEW.confirmed_snapshot AND m.status<>'archived'
      AND (m.projectId IS NULL OR m.projectId=NEW.projectId))
  OR EXISTS(SELECT 1 FROM meeting_task_links WHERE itemId=NEW.itemId OR rowid=NEW.rowid OR
    (meetingId=NEW.meetingId AND utteranceId=NEW.utteranceId AND actionIndex=NEW.actionIndex))
BEGIN SELECT RAISE(ABORT,'invalid meeting source'); END;
CREATE TRIGGER link_update BEFORE UPDATE OF meetingId,utteranceId,actionIndex,projectId,itemId,
  confirmed_snapshot,snapshot_owner_id,snapshot_due_at,snapshot_feedback_at,createdAt ON meeting_task_links
BEGIN SELECT RAISE(ABORT,'immutable snapshot'); END;
CREATE TRIGGER link_delete BEFORE DELETE ON meeting_task_links
BEGIN SELECT RAISE(ABORT,'immutable snapshot'); END;
CREATE TRIGGER remove_source AFTER DELETE ON meetings BEGIN
  UPDATE meeting_task_links SET source_removed=1 WHERE meetingId=OLD.meetingId;
END;
