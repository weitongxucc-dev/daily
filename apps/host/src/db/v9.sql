DROP TRIGGER fact_changed;
CREATE TRIGGER fact_changed AFTER UPDATE ON fact_overview_blocks
WHEN (OLD.confirmation_tier='confirmed_fact' OR NEW.confirmation_tier='confirmed_fact')
  AND (OLD.content IS NOT NEW.content OR OLD.confirmation_tier IS NOT NEW.confirmation_tier) BEGIN
  INSERT INTO confirmed_revisions VALUES(NEW.projectId,1) ON CONFLICT DO UPDATE SET rev=rev+1;
END;

CREATE TABLE skills (
  skillId TEXT PRIMARY KEY, projectId TEXT REFERENCES projects,
  scope TEXT NOT NULL CHECK(scope IN ('project','personal','imported','system')),
  name TEXT NOT NULL, description TEXT NOT NULL, body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','disabled','rejected')),
  CHECK((scope='project')=(projectId IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX installed_skill ON skills(ifnull(projectId,''),scope,name)
  WHERE status IN ('active','disabled');
CREATE TABLE skill_feedback (
  skillId TEXT PRIMARY KEY REFERENCES skills, messageId TEXT NOT NULL REFERENCES conversation_messages,
  rating TEXT NOT NULL CHECK(rating IN ('👍','👎'))
) STRICT;

CREATE TABLE mcp_connectors (
  connectorId TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects,
  name TEXT NOT NULL, provider TEXT NOT NULL, permission TEXT NOT NULL
    CHECK(permission IN ('read_only','write_approval','full_access')),
  scopes TEXT NOT NULL CHECK(json_valid(scopes)),
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK(status IN ('pending_review','enabled','disabled','rejected')),
  CHECK(provider<>'feishu' OR permission='read_only'),
  UNIQUE(projectId,name)
) STRICT;

CREATE TABLE repo_issues (
  projectId TEXT NOT NULL REFERENCES projects, bindingId TEXT NOT NULL, repository TEXT NOT NULL,
  number INTEGER NOT NULL CHECK(number>0), title TEXT NOT NULL, state TEXT NOT NULL,
  PRIMARY KEY(projectId,bindingId,repository,number)
) STRICT;
CREATE TABLE repo_pull_requests (
  projectId TEXT NOT NULL REFERENCES projects, bindingId TEXT NOT NULL, repository TEXT NOT NULL,
  number INTEGER NOT NULL CHECK(number>0), title TEXT NOT NULL, state TEXT NOT NULL, headSha TEXT NOT NULL,
  ciStatus TEXT NOT NULL DEFAULT 'pending' CHECK(ciStatus IN ('pending','passed','failed')),
  PRIMARY KEY(projectId,bindingId,repository,number)
) STRICT;
CREATE TRIGGER invalidate_ci AFTER UPDATE OF headSha ON repo_pull_requests
WHEN NEW.headSha<>OLD.headSha AND NEW.ciStatus='passed' BEGIN
  UPDATE repo_pull_requests SET ciStatus='pending' WHERE rowid=NEW.rowid;
END;
