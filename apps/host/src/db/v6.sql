ALTER TABLE work_items ADD COLUMN delivery_review TEXT CHECK(delivery_review IN ('needs_review','pass'));

CREATE TABLE delivery_packages (
  deliveryId TEXT PRIMARY KEY, projectId TEXT NOT NULL, upstreamId TEXT NOT NULL, reviewItemId TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version>0), previousId TEXT REFERENCES delivery_packages,
  artifactId TEXT REFERENCES artifacts, artifactVersion INTEGER, authorId TEXT NOT NULL, reviewerId TEXT NOT NULL,
  issue TEXT NOT NULL, scope TEXT NOT NULL, sourceItemId TEXT NOT NULL, clientId TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'produced' CHECK(stage IN ('produced','accepted','verified','effective','signed','improved')),
  stale INTEGER NOT NULL DEFAULT 0 CHECK(stale IN (0,1)), manifestDigest TEXT, frozenAt INTEGER, createdAt INTEGER NOT NULL,
  CHECK(authorId<>reviewerId AND upstreamId<>reviewItemId),
  CHECK((artifactId IS NULL)=(artifactVersion IS NULL)),
  CHECK((stage IN ('signed','improved'))=(frozenAt IS NOT NULL)),
  UNIQUE(projectId,deliveryId), UNIQUE(projectId,upstreamId,version),
  FOREIGN KEY(projectId,upstreamId) REFERENCES work_items(projectId,itemId),
  FOREIGN KEY(projectId,sourceItemId) REFERENCES work_items(projectId,itemId),
  FOREIGN KEY(projectId,reviewItemId,reviewerId) REFERENCES work_items(projectId,itemId,botId)
) STRICT, WITHOUT ROWID;

CREATE TABLE delivery_items (
  deliveryId TEXT NOT NULL REFERENCES delivery_packages, itemId TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('online_software','offline_artifact','system_update','business_rule','policy_process')),
  digest TEXT NOT NULL, proof TEXT CHECK(json_valid(proof) OR proof IS NULL),
  PRIMARY KEY(deliveryId,itemId)
) STRICT, WITHOUT ROWID;
CREATE TABLE delivery_clauses (
  deliveryId TEXT NOT NULL REFERENCES delivery_packages, clauseId TEXT NOT NULL, criterion TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'needs_review' CHECK(status IN ('pass','return','env_blocked','needs_review')),
  evidence TEXT, defect TEXT, defectItemId TEXT, redRef TEXT, redTotal INTEGER, greenRef TEXT,
  PRIMARY KEY(deliveryId,clauseId), FOREIGN KEY(deliveryId,defectItemId) REFERENCES delivery_items(deliveryId,itemId)
) STRICT, WITHOUT ROWID;
CREATE TABLE delivery_handovers (
  deliveryId TEXT NOT NULL REFERENCES delivery_packages, role TEXT NOT NULL, recipient TEXT, receipt TEXT,
  PRIMARY KEY(deliveryId,role)
) STRICT, WITHOUT ROWID;

CREATE TABLE delivery_signatures (
  signatureId TEXT PRIMARY KEY, deliveryId TEXT NOT NULL REFERENCES delivery_packages,
  source TEXT NOT NULL CHECK(source IN ('client_in_person','external_receipt','fde_recorded','internal_acceptance')),
  signerId TEXT NOT NULL, manifestDigest TEXT NOT NULL, receipt TEXT NOT NULL, signedAt INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE UNIQUE INDEX one_client ON delivery_signatures(deliveryId) WHERE source IN ('client_in_person','external_receipt');
CREATE TRIGGER sign_insert BEFORE INSERT ON delivery_signatures WHEN
  EXISTS(SELECT 1 FROM delivery_signatures WHERE signatureId=NEW.signatureId)
  OR NOT EXISTS(SELECT 1 FROM delivery_packages p WHERE p.deliveryId=NEW.deliveryId AND p.stage='effective'
    AND p.stale=0 AND p.manifestDigest=NEW.manifestDigest
    AND (NEW.source IN ('client_in_person','external_receipt'))=(NEW.signerId=p.clientId))
  OR (NEW.source IN ('client_in_person','external_receipt') AND EXISTS(
    SELECT 1 FROM delivery_signatures WHERE deliveryId=NEW.deliveryId AND source IN ('client_in_person','external_receipt')))
BEGIN SELECT RAISE(ABORT,'invalid signature'); END;

CREATE TABLE delivery_outcomes (
  seq INTEGER PRIMARY KEY, deliveryId TEXT NOT NULL REFERENCES delivery_packages,
  state TEXT NOT NULL CHECK(state IN ('pending_observation','insufficient_evidence','worsened',
    'unchanged','improved_below_target','improved_on_target')),
  baseline REAL, target REAL, observed REAL, evidence TEXT, recordedAt INTEGER NOT NULL
) STRICT;
CREATE TRIGGER signed_outcome BEFORE INSERT ON delivery_outcomes WHEN
  NOT EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=NEW.deliveryId AND frozenAt IS NOT NULL)
  OR EXISTS(SELECT 1 FROM delivery_outcomes WHERE seq=NEW.seq)
BEGIN SELECT RAISE(ABORT,'invalid observation'); END;
CREATE TABLE delivery_events (
  seq INTEGER PRIMARY KEY, deliveryId TEXT NOT NULL REFERENCES delivery_packages,
  action TEXT NOT NULL, detail TEXT NOT NULL CHECK(json_valid(detail)), recordedAt INTEGER NOT NULL
) STRICT;
CREATE TRIGGER event_append BEFORE INSERT ON delivery_events WHEN
  EXISTS(SELECT 1 FROM delivery_events WHERE seq=NEW.seq) OR
  EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=NEW.deliveryId AND frozenAt IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'duplicate event'); END;
CREATE TABLE delivery_git_attempts (
  attemptId TEXT PRIMARY KEY, projectId TEXT NOT NULL, deliveryId TEXT NOT NULL, itemId TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('submit','integrate')), head TEXT NOT NULL, base TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('unknown','succeeded','failed')), receipt TEXT, recordedAt INTEGER NOT NULL,
  UNIQUE(deliveryId,itemId,action), FOREIGN KEY(projectId,deliveryId) REFERENCES delivery_packages(projectId,deliveryId),
  FOREIGN KEY(deliveryId,itemId) REFERENCES delivery_items(deliveryId,itemId)
) STRICT;

CREATE TRIGGER git_intent BEFORE INSERT ON delivery_git_attempts WHEN NEW.status<>'unknown'
  OR EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=NEW.deliveryId AND (frozenAt IS NOT NULL OR stale=1))
  OR EXISTS(SELECT 1 FROM delivery_git_attempts WHERE attemptId=NEW.attemptId OR rowid=NEW.rowid
    OR (deliveryId=NEW.deliveryId AND itemId=NEW.itemId AND action=NEW.action))
BEGIN SELECT RAISE(ABORT,'invalid intent'); END;
CREATE TRIGGER git_settle BEFORE UPDATE ON delivery_git_attempts WHEN OLD.status<>'unknown'
  OR OLD.deliveryId<>NEW.deliveryId OR OLD.itemId<>NEW.itemId OR OLD.attemptId<>NEW.attemptId
  OR OLD.action<>NEW.action OR OLD.head<>NEW.head OR OLD.base<>NEW.base OR NEW.receipt IS NULL
BEGIN SELECT RAISE(ABORT,'invalid receipt'); END;
CREATE TRIGGER git_delete BEFORE DELETE ON delivery_git_attempts
BEGIN SELECT RAISE(ABORT,'immutable intent'); END;

-- Invalidate the pinned version in the same transaction as the upstream change.
CREATE TRIGGER delivery_reopen AFTER UPDATE OF status,decision_reason ON work_items
WHEN OLD.status='done' AND (NEW.status<>'done' OR NEW.decision_reason IS NOT NULL)
BEGIN
  UPDATE delivery_packages SET stale=1 WHERE upstreamId=NEW.itemId AND stale=0 AND frozenAt IS NULL;
END;
CREATE TRIGGER delivery_revision AFTER UPDATE OF version,content ON artifacts
WHEN NEW.version<>OLD.version OR NEW.content<>OLD.content
BEGIN
  UPDATE delivery_packages SET stale=1 WHERE artifactId=NEW.artifactId AND stale=0 AND frozenAt IS NULL;
END;
CREATE TRIGGER delivery_invalidate AFTER UPDATE OF stale ON delivery_packages WHEN NEW.stale=1 AND OLD.stale=0
BEGIN
  UPDATE delivery_clauses SET status='needs_review' WHERE deliveryId=NEW.deliveryId;
  UPDATE work_items SET status='todo',delivery_review='needs_review' WHERE itemId=NEW.reviewItemId;
  INSERT INTO delivery_events(deliveryId,action,detail,recordedAt)
    VALUES(NEW.deliveryId,'needs_review','{}',CAST(unixepoch('subsec')*1000 AS INTEGER));
END;
CREATE TRIGGER package_insert BEFORE INSERT ON delivery_packages WHEN
  EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=NEW.deliveryId OR
    (projectId=NEW.projectId AND upstreamId=NEW.upstreamId AND version=NEW.version))
BEGIN SELECT RAISE(ABORT,'duplicate package'); END;
CREATE TRIGGER package_freeze BEFORE UPDATE ON delivery_packages WHEN OLD.frozenAt IS NOT NULL
  OR OLD.deliveryId<>NEW.deliveryId OR OLD.version<>NEW.version OR OLD.upstreamId<>NEW.upstreamId
  OR OLD.projectId<>NEW.projectId OR (NEW.frozenAt IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM delivery_signatures WHERE deliveryId=OLD.deliveryId AND source IN ('client_in_person','external_receipt')))
BEGIN SELECT RAISE(ABORT,'frozen package'); END;
CREATE TRIGGER package_delete BEFORE DELETE ON delivery_packages
BEGIN SELECT RAISE(ABORT,'immutable package'); END;
CREATE TRIGGER signatures_UPDATE BEFORE UPDATE ON delivery_signatures
BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER signatures_DELETE BEFORE DELETE ON delivery_signatures
BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER events_UPDATE BEFORE UPDATE ON delivery_events
BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER events_DELETE BEFORE DELETE ON delivery_events
BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER outcomes_UPDATE BEFORE UPDATE ON delivery_outcomes
BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER outcomes_DELETE BEFORE DELETE ON delivery_outcomes
BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER items_UPDATE BEFORE UPDATE ON delivery_items
WHEN OLD.deliveryId<>NEW.deliveryId OR EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=OLD.deliveryId AND frozenAt IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'frozen record'); END;
CREATE TRIGGER items_DELETE BEFORE DELETE ON delivery_items
WHEN EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=OLD.deliveryId AND frozenAt IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'frozen record'); END;
CREATE TRIGGER items_INSERT BEFORE INSERT ON delivery_items
WHEN EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=NEW.deliveryId AND frozenAt IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'frozen record'); END;
CREATE TRIGGER clauses_UPDATE BEFORE UPDATE ON delivery_clauses
WHEN OLD.deliveryId<>NEW.deliveryId OR EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=OLD.deliveryId AND frozenAt IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'frozen record'); END;
CREATE TRIGGER clauses_DELETE BEFORE DELETE ON delivery_clauses
WHEN EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=OLD.deliveryId AND frozenAt IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'frozen record'); END;
CREATE TRIGGER clauses_INSERT BEFORE INSERT ON delivery_clauses
WHEN EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=NEW.deliveryId AND frozenAt IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'frozen record'); END;
CREATE TRIGGER handovers_UPDATE BEFORE UPDATE ON delivery_handovers
WHEN OLD.deliveryId<>NEW.deliveryId OR EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=OLD.deliveryId AND frozenAt IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'frozen record'); END;
CREATE TRIGGER handovers_DELETE BEFORE DELETE ON delivery_handovers
WHEN EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=OLD.deliveryId AND frozenAt IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'frozen record'); END;
CREATE TRIGGER handovers_INSERT BEFORE INSERT ON delivery_handovers
WHEN EXISTS(SELECT 1 FROM delivery_packages WHERE deliveryId=NEW.deliveryId AND frozenAt IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'frozen record'); END;
