ALTER TABLE bots ADD COLUMN role TEXT;

CREATE TABLE bot_soul_versions (
  botId TEXT NOT NULL REFERENCES bots, version INTEGER NOT NULL CHECK(version>0),
  content TEXT NOT NULL, created_at INTEGER NOT NULL, updated_by TEXT NOT NULL, rollback_from INTEGER,
  PRIMARY KEY(botId,version), FOREIGN KEY(botId,rollback_from) REFERENCES bot_soul_versions
) STRICT;
-- REPLACE can delete an earlier row without firing a DELETE trigger.
CREATE TRIGGER soul_append BEFORE INSERT ON bot_soul_versions
WHEN NEW.version<>(SELECT coalesce(max(version),0)+1 FROM bot_soul_versions WHERE botId=NEW.botId)
BEGIN
  SELECT RAISE(ABORT,'immutable SOUL');
END;
CREATE TRIGGER soul_no_update BEFORE UPDATE ON bot_soul_versions BEGIN
  SELECT RAISE(ABORT,'immutable SOUL');
END;
CREATE TRIGGER soul_no_delete BEFORE DELETE ON bot_soul_versions BEGIN
  SELECT RAISE(ABORT,'immutable SOUL');
END;

CREATE TABLE bot_growth_proposals (
  proposalId TEXT PRIMARY KEY, projectId TEXT NOT NULL, botId TEXT NOT NULL,
  title TEXT NOT NULL, trigger_tags TEXT NOT NULL CHECK(json_valid(trigger_tags)),
  abstract_draft TEXT NOT NULL, fingerprint TEXT NOT NULL,
  sanitization_status TEXT NOT NULL CHECK(sanitization_status IN ('blocked','passed')),
  detected_secrets TEXT NOT NULL CHECK(json_valid(detected_secrets)),
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK(review_status IN ('pending','approved','rejected_blocked')),
  created_at INTEGER NOT NULL, reviewed_at INTEGER,
  CHECK(review_status<>'approved' OR sanitization_status='passed'),
  UNIQUE(botId,proposalId), FOREIGN KEY(projectId,botId) REFERENCES project_memberships
) STRICT;
CREATE INDEX growth_content ON bot_growth_proposals(botId,fingerprint);
CREATE TABLE bot_growth_assets (
  assetId TEXT PRIMARY KEY, botId TEXT NOT NULL, proposalId TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL DEFAULT 'cross_project_sanitized' CHECK(scope='cross_project_sanitized'),
  title TEXT NOT NULL, content TEXT NOT NULL, trigger_tags TEXT NOT NULL CHECK(json_valid(trigger_tags)),
  human_locked INTEGER NOT NULL DEFAULT 0 CHECK(human_locked IN (0,1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','archived','revoked')),
  FOREIGN KEY(botId,proposalId) REFERENCES bot_growth_proposals(botId,proposalId)
) STRICT;
CREATE TRIGGER growth_approved BEFORE INSERT ON bot_growth_assets WHEN NOT EXISTS (
  SELECT 1 FROM bot_growth_proposals p WHERE p.proposalId=NEW.proposalId AND p.botId=NEW.botId
    AND p.sanitization_status='passed' AND p.review_status='approved' AND p.title=NEW.title
    AND p.abstract_draft=NEW.content AND p.trigger_tags=NEW.trigger_tags
) BEGIN
  SELECT RAISE(ABORT,'unapproved growth');
END;

CREATE TABLE fact_overview_blocks (
  blockId TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects,
  section TEXT NOT NULL CHECK(section IN ('basics','org','process','systems','signals')),
  confirmation_tier TEXT NOT NULL CHECK(confirmation_tier IN
    ('raw_record','ai_summary','hypothesis','confirmed_fact','frozen_decision')),
  content TEXT NOT NULL, provenance_refs TEXT NOT NULL CHECK(json_array_length(provenance_refs)>0),
  human_locked INTEGER NOT NULL CHECK(human_locked IN (0,1)),
  conflict_pending INTEGER NOT NULL DEFAULT 0 CHECK(conflict_pending IN (0,1)),
  updated_by TEXT NOT NULL, updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE graph_entities (
  projectId TEXT NOT NULL REFERENCES projects, entityId TEXT NOT NULL, version INTEGER NOT NULL,
  kind TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('draft','confirmed','rejected','needs_review')),
  evidence_refs TEXT NOT NULL CHECK(json_array_length(evidence_refs)>0),
  human_locked INTEGER NOT NULL CHECK(human_locked IN (0,1)),
  conflict_pending INTEGER NOT NULL DEFAULT 0 CHECK(conflict_pending IN (0,1)),
  valid_from INTEGER NOT NULL, recorded_at INTEGER NOT NULL, valid_to INTEGER CHECK(valid_to>valid_from),
  superseded_by INTEGER CHECK(superseded_by=version+1),
  PRIMARY KEY(projectId,entityId,version),
  FOREIGN KEY(projectId,entityId,superseded_by) REFERENCES graph_entities
) STRICT;

-- Bind each endpoint to a stable identity (its first revision), not a mutable display name.
CREATE TABLE graph_edges (
  projectId TEXT NOT NULL REFERENCES projects, edgeId TEXT NOT NULL, version INTEGER NOT NULL,
  fromEntityId TEXT NOT NULL, toEntityId TEXT, itemId TEXT, relation TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('draft','confirmed','rejected','needs_review','retired')),
  evidence_refs TEXT NOT NULL CHECK(json_array_length(evidence_refs)>0),
  valid_from INTEGER NOT NULL, recorded_at INTEGER NOT NULL, valid_to INTEGER CHECK(valid_to>valid_from),
  superseded_by INTEGER CHECK(superseded_by=version+1),
  root INTEGER GENERATED ALWAYS AS (1),
  CHECK((toEntityId IS NULL)<>(itemId IS NULL)), CHECK(fromEntityId<>toEntityId),
  PRIMARY KEY(projectId,edgeId,version),
  FOREIGN KEY(projectId,edgeId,superseded_by) REFERENCES graph_edges,
  FOREIGN KEY(projectId,fromEntityId,root) REFERENCES graph_entities,
  FOREIGN KEY(projectId,toEntityId,root) REFERENCES graph_entities,
  FOREIGN KEY(projectId,itemId) REFERENCES work_items(projectId,itemId)
) STRICT;

CREATE TABLE change_impact_links (
  impactId TEXT PRIMARY KEY, projectId TEXT NOT NULL, sourceEntityId TEXT NOT NULL, sourceVersion INTEGER NOT NULL,
  affectedEntityId TEXT, itemId TEXT, status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK(status IN ('pending_review','acknowledged','updated')),
  root INTEGER GENERATED ALWAYS AS (1),
  CHECK((affectedEntityId IS NULL)<>(itemId IS NULL)),
  FOREIGN KEY(projectId,sourceEntityId,sourceVersion) REFERENCES graph_entities,
  FOREIGN KEY(projectId,affectedEntityId,root) REFERENCES graph_entities,
  FOREIGN KEY(projectId,itemId) REFERENCES work_items(projectId,itemId)
) STRICT;

CREATE TABLE graph_audit_log (
  auditId INTEGER PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects, botId TEXT NOT NULL,
  recorded_at INTEGER NOT NULL, entityId TEXT, query TEXT,
  outcome TEXT NOT NULL CHECK(outcome IN ('allowed','denied')), reason TEXT,
  hits TEXT NOT NULL CHECK(json_valid(hits))
) STRICT;
