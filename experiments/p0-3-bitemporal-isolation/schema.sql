PRAGMA foreign_keys = ON;
PRAGMA recursive_triggers = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE project (
  projectId TEXT PRIMARY KEY, name TEXT NOT NULL
) STRICT;
CREATE TABLE grant_bot (
  projectId TEXT REFERENCES project, botId TEXT,
  PRIMARY KEY (projectId, botId)
) STRICT;

-- Local, immutable evidence snapshots. A counter cannot satisfy a support FK.
CREATE TABLE evidence (
  projectId TEXT REFERENCES project, ref TEXT, sourceId TEXT NOT NULL,
  version INTEGER NOT NULL, anchor TEXT NOT NULL, original TEXT NOT NULL,
  stance TEXT NOT NULL CHECK (stance IN ('record','quote','counter')),
  recordedAt INTEGER NOT NULL,
  PRIMARY KEY (projectId, ref), UNIQUE (projectId, ref, stance)
) STRICT;

CREATE TABLE entity (
  projectId TEXT REFERENCES project, nodeId TEXT UNIQUE NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('role','process','rule','form','kpi','term','criterion','problem')),
  PRIMARY KEY (projectId, nodeId)
) STRICT;
CREATE TABLE revision (
  rev INTEGER PRIMARY KEY, projectId TEXT NOT NULL, nodeId TEXT NOT NULL,
  title TEXT NOT NULL, description TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('confirmed','draft','rejected','needs_review')),
  humanLocked INTEGER NOT NULL CHECK (humanLocked IN (0,1)),
  humanEdited INTEGER NOT NULL CHECK (humanEdited IN (0,1)),
  validFrom INTEGER NOT NULL, validTo INTEGER CHECK (validTo > validFrom),
  recordedAt INTEGER NOT NULL, supersedes INTEGER,
  FOREIGN KEY (projectId, nodeId) REFERENCES entity,
  UNIQUE (projectId, nodeId, rev), UNIQUE (projectId, rev),
  FOREIGN KEY (projectId, nodeId, supersedes) REFERENCES revision(projectId, nodeId, rev)
) STRICT;
CREATE VIRTUAL TABLE search_index USING fts5(projectId UNINDEXED, title, description, tokenize='trigram');
CREATE TRIGGER index_revision AFTER INSERT ON revision BEGIN
  INSERT INTO search_index(rowid,projectId,title,description)
    VALUES (new.rev,new.projectId,new.title,new.description);
END;

CREATE TABLE support (
  projectId TEXT, rev INTEGER, ref TEXT,
  stance TEXT NOT NULL CHECK (stance IN ('record','quote')),
  PRIMARY KEY (projectId, rev, ref),
  FOREIGN KEY (projectId,rev) REFERENCES revision(projectId,rev),
  FOREIGN KEY (projectId,ref,stance) REFERENCES evidence(projectId,ref,stance)
) STRICT;
CREATE TABLE dissent (
  projectId TEXT, nodeId TEXT, ref TEXT, stance TEXT NOT NULL CHECK (stance='counter'),
  PRIMARY KEY (projectId,nodeId,ref),
  FOREIGN KEY (projectId,nodeId) REFERENCES entity,
  FOREIGN KEY (projectId,ref,stance) REFERENCES evidence(projectId,ref,stance)
) STRICT;

CREATE TABLE edge (
  projectId TEXT, edgeId TEXT, src TEXT NOT NULL, dst TEXT NOT NULL CHECK (src<>dst),
  relation TEXT NOT NULL CHECK (relation IN ('depends_on','conflicts_with','related')),
  ref TEXT NOT NULL, validFrom INTEGER NOT NULL, validTo INTEGER CHECK (validTo>validFrom),
  recordedAt INTEGER NOT NULL,
  PRIMARY KEY (projectId,edgeId), UNIQUE (projectId,src,dst,relation),
  FOREIGN KEY (projectId,src) REFERENCES entity,
  FOREIGN KEY (projectId,dst) REFERENCES entity,
  FOREIGN KEY (projectId,ref) REFERENCES evidence
) STRICT;
CREATE TRIGGER validate_edge BEFORE INSERT ON edge WHEN NOT EXISTS (
  SELECT 1 FROM evidence WHERE projectId=new.projectId AND ref=new.ref
    AND recordedAt<=new.recordedAt AND stance IN ('record','quote')
) BEGIN SELECT RAISE(ABORT,'unsupported edge evidence'); END;

-- A late discovery must not change the edge set seen before recordedAt.
CREATE TABLE retired_edge (
  projectId TEXT, edgeId TEXT, validTo INTEGER NOT NULL, recordedAt INTEGER NOT NULL,
  PRIMARY KEY (projectId,edgeId),
  FOREIGN KEY (projectId,edgeId) REFERENCES edge
) STRICT;
CREATE TABLE impact (
  projectId TEXT, sourceRev INTEGER, affectedRev INTEGER,
  PRIMARY KEY (projectId,sourceRev,affectedRev),
  FOREIGN KEY (projectId,sourceRev) REFERENCES revision(projectId,rev),
  FOREIGN KEY (projectId,affectedRev) REFERENCES revision(projectId,rev)
) STRICT;
CREATE TABLE proposal (
  projectId TEXT, proposalId TEXT, baseRev INTEGER NOT NULL, beforeText TEXT NOT NULL,
  afterText TEXT NOT NULL, ref TEXT NOT NULL, status TEXT NOT NULL CHECK (status='draft'),
  PRIMARY KEY (projectId,proposalId),
  FOREIGN KEY (projectId,baseRev) REFERENCES revision(projectId,rev),
  FOREIGN KEY (projectId,ref) REFERENCES evidence
) STRICT;

CREATE TABLE person (
  projectId TEXT REFERENCES project, entityId TEXT UNIQUE NOT NULL,
  displayName TEXT NOT NULL, department TEXT NOT NULL,
  external INTEGER NOT NULL CHECK (external IN (0,1)),
  role TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1)),
  CHECK ((external=1 AND role IN ('contact','it','decision_maker')) OR
         (external=0 AND role='fde')),
  PRIMARY KEY (projectId,entityId)
) STRICT;
CREATE TABLE work (
  projectId TEXT REFERENCES project, itemId TEXT, ownerId TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('task','proposal','commitment')),
  state TEXT NOT NULL CHECK (state IN ('open','done')),
  PRIMARY KEY (projectId,itemId),
  FOREIGN KEY (projectId,ownerId) REFERENCES person
) STRICT;
CREATE TRIGGER pending_work BEFORE UPDATE OF archived ON person
WHEN new.archived=1 AND EXISTS (
  SELECT 1 FROM work WHERE projectId=new.projectId AND ownerId=new.entityId AND state='open'
) BEGIN SELECT RAISE(ABORT,'handover required'); END;

CREATE TABLE receipt (
  projectId TEXT, receiptId TEXT, criterionRev INTEGER NOT NULL,
  signerId TEXT NOT NULL, signerName TEXT NOT NULL,
  contactId TEXT NOT NULL, contactName TEXT NOT NULL, signedAt INTEGER NOT NULL,
  PRIMARY KEY (projectId,receiptId),
  FOREIGN KEY (projectId,criterionRev) REFERENCES revision(projectId,rev),
  FOREIGN KEY (projectId,signerId) REFERENCES person,
  FOREIGN KEY (projectId,contactId) REFERENCES person
) STRICT;
CREATE TABLE audit (
  seq INTEGER PRIMARY KEY, projectId TEXT NOT NULL, botId TEXT NOT NULL,
  recordedAt INTEGER NOT NULL, outcome TEXT NOT NULL, operation TEXT NOT NULL, hits TEXT NOT NULL
) STRICT;
