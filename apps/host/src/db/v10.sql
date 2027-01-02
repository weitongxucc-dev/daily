-- proposal_drafts uses the parent conversation id as its primary key.
CREATE TABLE dissent_resolutions (
  dissentId TEXT PRIMARY KEY REFERENCES proposal_reviews(reviewId),
  conversationId TEXT NOT NULL REFERENCES conversations,
  draftId TEXT NOT NULL REFERENCES proposal_drafts CHECK(draftId=conversationId),
  draftVersion INTEGER NOT NULL CHECK(draftVersion>0), reviewerBotId TEXT NOT NULL REFERENCES bots,
  verdict TEXT NOT NULL CHECK(verdict IN ('counter_evidence','insufficient_evidence','alternative_exists')),
  rationale TEXT, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),
  resolution TEXT CHECK(resolution IN ('adopt_dissent','keep_with_rationale','defer_evidence')),
  note TEXT CHECK(length(trim(note))>0), resolvedAt INTEGER,
  CHECK((status='resolved')=(resolution IS NOT NULL) AND (status='resolved')=(note IS NOT NULL)
    AND (status='resolved')=(resolvedAt IS NOT NULL))
) STRICT;
CREATE INDEX dissent_pending ON dissent_resolutions(draftId,draftVersion,status);
INSERT INTO dissent_resolutions(dissentId,conversationId,draftId,draftVersion,reviewerBotId,verdict,rationale)
  SELECT r.reviewId,r.conversationId,r.conversationId,r.version,r.reviewerBotId,r.verdict,r.summary
  FROM proposal_reviews r JOIN proposal_drafts d USING(conversationId)
  WHERE d.frozenAt IS NULL AND d.version=r.version AND r.verdict<>'no_material_objection';

CREATE TABLE project_issues (
  issueId TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects,
  sourceKey TEXT NOT NULL CHECK(length(trim(sourceKey))>0), title TEXT NOT NULL CHECK(length(trim(title))>0),
  evidenceRefs TEXT NOT NULL CHECK(json_valid(evidenceRefs) AND json_type(evidenceRefs)='array'),
  status TEXT NOT NULL CHECK(status IN ('draft','confirmed')), createdAt INTEGER NOT NULL,
  CHECK(status='draft' OR json_array_length(evidenceRefs)>0),
  UNIQUE(projectId,sourceKey), UNIQUE(projectId,issueId)
) STRICT;
CREATE TABLE acceptance_scopes (
  scopeId TEXT PRIMARY KEY, projectId TEXT NOT NULL, issueId TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision>0),
  criteria TEXT NOT NULL CHECK(json_valid(criteria) AND json_array_length(criteria)>0),
  createdAt INTEGER NOT NULL, UNIQUE(issueId,revision), UNIQUE(projectId,scopeId),
  FOREIGN KEY(projectId,issueId) REFERENCES project_issues(projectId,issueId)
) STRICT;

CREATE TABLE eval_suites (
  suiteId TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects, scopeId TEXT,
  name TEXT NOT NULL CHECK(length(trim(name))>0), createdAt INTEGER NOT NULL,
  FOREIGN KEY(projectId,scopeId) REFERENCES acceptance_scopes(projectId,scopeId)
) STRICT;
CREATE TABLE eval_cases (
  caseId TEXT PRIMARY KEY, suiteId TEXT NOT NULL REFERENCES eval_suites,
  input TEXT NOT NULL CHECK(length(trim(input))>0), expected INTEGER NOT NULL CHECK(expected IN (0,1)),
  createdAt INTEGER NOT NULL, UNIQUE(suiteId,caseId), UNIQUE(suiteId,input)
) STRICT;
CREATE TABLE eval_runs (
  runId TEXT PRIMARY KEY, suiteId TEXT NOT NULL REFERENCES eval_suites,
  label TEXT NOT NULL CHECK(length(trim(label))>0), createdAt INTEGER NOT NULL,
  total INTEGER NOT NULL CHECK(total>0), passed INTEGER NOT NULL CHECK(passed BETWEEN 0 AND total),
  failed INTEGER NOT NULL CHECK(failed=total-passed),
  missed INTEGER NOT NULL CHECK(missed BETWEEN 0 AND failed),
  falsePositives INTEGER NOT NULL CHECK(falsePositives=failed-missed),
  passRate REAL NOT NULL CHECK(passRate BETWEEN 0 AND 1),
  missRate REAL CHECK(missRate BETWEEN 0 AND 1),
  falsePositiveRate REAL CHECK(falsePositiveRate BETWEEN 0 AND 1),
  regressionCount INTEGER NOT NULL CHECK(regressionCount BETWEEN 0 AND failed),
  totalCostCents INTEGER CHECK(totalCostCents>=0),
  avgCostCentsPerPassed REAL CHECK(avgCostCentsPerPassed>=0),
  CHECK((avgCostCentsPerPassed IS NULL)=(passed=0 OR totalCostCents IS NULL)),
  UNIQUE(suiteId,runId)
) STRICT;
CREATE TABLE eval_case_results (
  suiteId TEXT NOT NULL, runId TEXT NOT NULL, caseId TEXT NOT NULL,
  actual INTEGER NOT NULL CHECK(actual IN (0,1)), passed INTEGER NOT NULL CHECK(passed IN (0,1)),
  costCents INTEGER CHECK(costCents>=0), PRIMARY KEY(runId,caseId),
  FOREIGN KEY(suiteId,runId) REFERENCES eval_runs(suiteId,runId),
  FOREIGN KEY(suiteId,caseId) REFERENCES eval_cases(suiteId,caseId)
) STRICT;

CREATE TABLE delivery_exports (
  exportId TEXT PRIMARY KEY, projectId TEXT NOT NULL, deliveryId TEXT NOT NULL,
  format TEXT NOT NULL CHECK(format IN ('markdown','html','csv')),
  targetDir TEXT NOT NULL UNIQUE CHECK(length(targetDir)>0),
  manifestSha256 TEXT NOT NULL CHECK(length(manifestSha256)=64),
  contentSha256 TEXT NOT NULL CHECK(length(contentSha256)=64),
  fileCount INTEGER NOT NULL CHECK(fileCount>0), createdAt INTEGER NOT NULL,
  FOREIGN KEY(projectId,deliveryId) REFERENCES delivery_packages(projectId,deliveryId)
) STRICT;

CREATE TRIGGER acceptance_scopes_immutable BEFORE UPDATE ON acceptance_scopes
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER acceptance_scopes_retain BEFORE DELETE ON acceptance_scopes
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER acceptance_scopes_replace BEFORE INSERT ON acceptance_scopes
WHEN EXISTS(SELECT 1 FROM acceptance_scopes WHERE scopeId=NEW.scopeId OR (issueId=NEW.issueId AND revision=NEW.revision))
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER eval_cases_immutable BEFORE UPDATE ON eval_cases
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER eval_cases_retain BEFORE DELETE ON eval_cases
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER eval_cases_replace BEFORE INSERT ON eval_cases
WHEN EXISTS(SELECT 1 FROM eval_cases WHERE caseId=NEW.caseId OR (suiteId=NEW.suiteId AND input=NEW.input))
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER eval_runs_immutable BEFORE UPDATE ON eval_runs
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER eval_runs_retain BEFORE DELETE ON eval_runs
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER eval_runs_replace BEFORE INSERT ON eval_runs
WHEN EXISTS(SELECT 1 FROM eval_runs WHERE runId=NEW.runId)
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER eval_case_results_immutable BEFORE UPDATE ON eval_case_results
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER eval_case_results_retain BEFORE DELETE ON eval_case_results
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER eval_case_results_replace BEFORE INSERT ON eval_case_results
WHEN EXISTS(SELECT 1 FROM eval_case_results WHERE runId=NEW.runId AND caseId=NEW.caseId)
BEGIN SELECT RAISE(ABORT,'immutable'); END;
