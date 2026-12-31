CREATE TABLE conversations (
  conversationId TEXT PRIMARY KEY, projectId TEXT REFERENCES projects,
  scope TEXT NOT NULL CHECK(scope IN ('free','project')),
  title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'exploring'
    CHECK(status IN ('exploring','debating','approved','deferred','rejected')),
  decisionNote TEXT, createdAt INTEGER NOT NULL,
  CHECK((projectId IS NULL)=(scope='free'))
) STRICT;
CREATE INDEX conversation_scope ON conversations(projectId,createdAt);
CREATE TABLE conversation_participants (
  conversationId TEXT NOT NULL REFERENCES conversations, botId TEXT NOT NULL REFERENCES bots,
  PRIMARY KEY(conversationId,botId)
) STRICT;
CREATE TABLE conversation_messages (
  messageId TEXT PRIMARY KEY, conversationId TEXT NOT NULL REFERENCES conversations,
  botId TEXT REFERENCES bots, content TEXT NOT NULL CHECK(length(trim(content))>0), createdAt INTEGER NOT NULL
) STRICT;
CREATE INDEX conversation_history ON conversation_messages(conversationId,createdAt);
CREATE TABLE conversation_tasks (
  conversationId TEXT PRIMARY KEY REFERENCES conversations, itemId TEXT UNIQUE NOT NULL REFERENCES work_items
) STRICT;

-- A monotone project-local revision survives same-millisecond edits and withdrawals.
CREATE TABLE confirmed_revisions (
  projectId TEXT PRIMARY KEY REFERENCES projects, rev INTEGER NOT NULL
) STRICT;
INSERT INTO confirmed_revisions SELECT projectId,count(*) FROM fact_overview_blocks
  WHERE confirmation_tier='confirmed_fact' GROUP BY projectId;
CREATE TRIGGER fact_added AFTER INSERT ON fact_overview_blocks WHEN NEW.confirmation_tier='confirmed_fact' BEGIN
  INSERT INTO confirmed_revisions VALUES(NEW.projectId,1) ON CONFLICT DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER fact_changed AFTER UPDATE ON fact_overview_blocks
WHEN OLD.confirmation_tier='confirmed_fact' OR NEW.confirmation_tier='confirmed_fact' BEGIN
  INSERT INTO confirmed_revisions VALUES(NEW.projectId,1) ON CONFLICT DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER fact_removed AFTER DELETE ON fact_overview_blocks WHEN OLD.confirmation_tier='confirmed_fact' BEGIN
  INSERT INTO confirmed_revisions VALUES(OLD.projectId,1) ON CONFLICT DO UPDATE SET rev=rev+1;
END;
CREATE TABLE proposal_drafts (
  conversationId TEXT PRIMARY KEY REFERENCES conversations, authorBotId TEXT NOT NULL REFERENCES bots,
  version INTEGER NOT NULL DEFAULT 1, lastSyncedFactRev INTEGER NOT NULL,
  pending_independent_review INTEGER NOT NULL DEFAULT 1 CHECK(pending_independent_review IN (0,1)),
  frozenAt INTEGER, baseline TEXT CHECK(json_valid(baseline)),
  CHECK((baseline IS NULL)=(frozenAt IS NULL))
) STRICT;
CREATE TABLE proposal_draft_blocks (
  conversationId TEXT NOT NULL REFERENCES proposal_drafts, section TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '', human_locked INTEGER NOT NULL DEFAULT 0 CHECK(human_locked IN (0,1)),
  PRIMARY KEY(conversationId,section)
) STRICT;
CREATE TABLE proposal_conflicts (
  conflictId INTEGER PRIMARY KEY, conversationId TEXT NOT NULL, section TEXT NOT NULL,
  botId TEXT NOT NULL REFERENCES bots, content TEXT NOT NULL, createdAt INTEGER NOT NULL,
  FOREIGN KEY(conversationId,section) REFERENCES proposal_draft_blocks
) STRICT;
CREATE TABLE proposal_reviews (
  reviewId TEXT PRIMARY KEY, conversationId TEXT NOT NULL REFERENCES proposal_drafts,
  version INTEGER NOT NULL, factRev INTEGER NOT NULL, reviewerBotId TEXT NOT NULL REFERENCES bots,
  verdict TEXT NOT NULL CHECK(verdict IN
    ('counter_evidence','insufficient_evidence','alternative_exists','no_material_objection')),
  summary TEXT, createdAt INTEGER NOT NULL
) STRICT;
CREATE TRIGGER frozen_draft BEFORE UPDATE ON proposal_drafts WHEN OLD.frozenAt IS NOT NULL
BEGIN SELECT RAISE(ABORT,'frozen'); END;
CREATE TRIGGER frozen_blocks BEFORE UPDATE ON proposal_draft_blocks
WHEN (SELECT frozenAt FROM proposal_drafts WHERE conversationId=OLD.conversationId) IS NOT NULL
BEGIN SELECT RAISE(ABORT,'frozen'); END;

CREATE TABLE documents (
  documentId TEXT PRIMARY KEY, projectId TEXT REFERENCES projects,
  scope TEXT NOT NULL CHECK(scope IN ('personal','project')),
  title TEXT NOT NULL, original BLOB NOT NULL CHECK(length(original)>0),
  parseStatus TEXT NOT NULL CHECK(parseStatus IN ('parsed','unparsed_manual_review')),
  outboundAllowed INTEGER NOT NULL DEFAULT 0 CHECK(outboundAllowed IN (0,1)),
  createdAt INTEGER NOT NULL, CHECK((projectId IS NULL)=(scope='personal')),
  CHECK(scope='project' OR outboundAllowed=0)
) STRICT;
CREATE INDEX document_scope ON documents(projectId,createdAt);
CREATE TABLE document_chunks (
  chunkId INTEGER PRIMARY KEY, documentId TEXT NOT NULL REFERENCES documents ON DELETE CASCADE,
  anchor TEXT NOT NULL, content TEXT NOT NULL, UNIQUE(documentId,anchor)
) STRICT;

-- Join live parent rows at query time so promotions and meeting archival change scope atomically.
CREATE TABLE search_entries (
  entryId INTEGER PRIMARY KEY, source TEXT NOT NULL, key TEXT NOT NULL, content TEXT NOT NULL,
  UNIQUE(source,key)
) STRICT;
CREATE VIRTUAL TABLE workspace_fts USING fts5(content,content='search_entries',content_rowid='entryId',tokenize='trigram');
CREATE TRIGGER search_insert AFTER INSERT ON search_entries BEGIN
  INSERT INTO workspace_fts(rowid,content) VALUES(NEW.entryId,NEW.content);
END;
CREATE TRIGGER search_delete AFTER DELETE ON search_entries BEGIN
  INSERT INTO workspace_fts(workspace_fts,rowid,content) VALUES('delete',OLD.entryId,OLD.content);
END;
CREATE TRIGGER search_update AFTER UPDATE OF content ON search_entries BEGIN
  INSERT INTO workspace_fts(workspace_fts,rowid,content) VALUES('delete',OLD.entryId,OLD.content);
  INSERT INTO workspace_fts(rowid,content) VALUES(NEW.entryId,NEW.content);
END;
INSERT INTO search_entries(source,key,content) SELECT 'fact_overview_blocks',blockId,content FROM fact_overview_blocks;
CREATE TRIGGER index_fact_overview_blocks AFTER INSERT ON fact_overview_blocks BEGIN
  INSERT INTO search_entries(source,key,content) VALUES('fact_overview_blocks',NEW.blockId,NEW.content);
END;
CREATE TRIGGER update_fact_overview_blocks AFTER UPDATE OF blockId,content ON fact_overview_blocks BEGIN
  UPDATE search_entries SET key=NEW.blockId,content=NEW.content WHERE source='fact_overview_blocks' AND key=OLD.blockId;
END;
CREATE TRIGGER delete_fact_overview_blocks AFTER DELETE ON fact_overview_blocks BEGIN
  DELETE FROM search_entries WHERE source='fact_overview_blocks' AND key=OLD.blockId;
END;
INSERT INTO search_entries(source,key,content) SELECT 'utterances',utteranceId,text FROM utterances;
CREATE TRIGGER index_utterances AFTER INSERT ON utterances BEGIN
  INSERT INTO search_entries(source,key,content) VALUES('utterances',NEW.utteranceId,NEW.text);
END;
CREATE TRIGGER update_utterances AFTER UPDATE OF utteranceId,text ON utterances BEGIN
  UPDATE search_entries SET key=NEW.utteranceId,content=NEW.text WHERE source='utterances' AND key=OLD.utteranceId;
END;
CREATE TRIGGER delete_utterances AFTER DELETE ON utterances BEGIN
  DELETE FROM search_entries WHERE source='utterances' AND key=OLD.utteranceId;
END;
INSERT INTO search_entries(source,key,content) SELECT 'conversation_messages',messageId,content FROM conversation_messages;
CREATE TRIGGER index_conversation_messages AFTER INSERT ON conversation_messages BEGIN
  INSERT INTO search_entries(source,key,content) VALUES('conversation_messages',NEW.messageId,NEW.content);
END;
CREATE TRIGGER update_conversation_messages AFTER UPDATE OF messageId,content ON conversation_messages BEGIN
  UPDATE search_entries SET key=NEW.messageId,content=NEW.content WHERE source='conversation_messages' AND key=OLD.messageId;
END;
CREATE TRIGGER delete_conversation_messages AFTER DELETE ON conversation_messages BEGIN
  DELETE FROM search_entries WHERE source='conversation_messages' AND key=OLD.messageId;
END;
INSERT INTO search_entries(source,key,content) SELECT 'document_chunks',chunkId,content FROM document_chunks;
CREATE TRIGGER index_document_chunks AFTER INSERT ON document_chunks BEGIN
  INSERT INTO search_entries(source,key,content) VALUES('document_chunks',NEW.chunkId,NEW.content);
END;
CREATE TRIGGER update_document_chunks AFTER UPDATE OF chunkId,content ON document_chunks BEGIN
  UPDATE search_entries SET key=NEW.chunkId,content=NEW.content WHERE source='document_chunks' AND key=OLD.chunkId;
END;
CREATE TRIGGER delete_document_chunks AFTER DELETE ON document_chunks BEGIN
  DELETE FROM search_entries WHERE source='document_chunks' AND key=OLD.chunkId;
END;
