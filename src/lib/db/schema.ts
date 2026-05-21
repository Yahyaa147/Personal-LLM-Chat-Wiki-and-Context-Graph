import type { DatabaseLike } from "./types";

export async function initializeSqliteSchema(db: DatabaseLike): Promise<void> {
  await execute(db, "PRAGMA busy_timeout = 10000");

  try {
    await execute(db, "PRAGMA journal_mode = WAL");
  } catch {
    // WAL improves concurrent read/write behavior but is not required.
  }

  await execute(db, "PRAGMA foreign_keys = ON");
  await migrateLegacySchemaIfNeeded(db);

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS app_metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS source_imports (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      file_name TEXT,
      file_hash TEXT UNIQUE NOT NULL,
      raw_file_path TEXT NULL,
      raw_content TEXT NULL,
      parser_version TEXT,
      status TEXT NOT NULL,
      error_message TEXT NULL,
      imported_at TEXT NOT NULL
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      source_import_id TEXT NOT NULL,
      source TEXT NOT NULL,
      external_id TEXT NULL,
      title TEXT,
      created_at TEXT NULL,
      updated_at TEXT NULL,
      message_count INTEGER DEFAULT 0,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      imported_at TEXT NOT NULL,
      FOREIGN KEY (source_import_id) REFERENCES source_imports(id) ON DELETE CASCADE
    )
  `
  );
  // TODO: Introduce a real migration system before the next schema change.
  await addColumnIfMissing(db, "conversations", "is_favorite", "INTEGER NOT NULL DEFAULT 0");

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      order_index INTEGER NOT NULL,
      created_at TEXT NULL,
      token_count INTEGER NULL,
      content_hash TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS chunks (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      message_id TEXT NULL,
      chunk_index INTEGER NOT NULL,
      text TEXT NOT NULL,
      token_count INTEGER NULL,
      content_hash TEXT NOT NULL,
      start_message_order INTEGER NULL,
      end_message_order INTEGER NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE SET NULL
    )
  `
  );

  await execute(
    db,
    `
    CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
      chunk_id UNINDEXED,
      conversation_id UNINDEXED,
      message_id UNINDEXED,
      conversation_title,
      role,
      text,
      tokenize = 'unicode61'
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS chunk_embeddings (
      chunk_id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      dimensions INTEGER NOT NULL,
      vector_json TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      embedded_at TEXT NOT NULL,
      FOREIGN KEY (chunk_id) REFERENCES chunks(id) ON DELETE CASCADE
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS processing_jobs (
      id TEXT PRIMARY KEY,
      job_type TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      status TEXT NOT NULL,
      input_json TEXT NULL,
      output_json TEXT NULL,
      error_message TEXT NULL,
      created_at TEXT NOT NULL,
      started_at TEXT NULL,
      completed_at TEXT NULL
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS topics (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NULL,
      created_at TEXT NOT NULL
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS entities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      canonical_name TEXT NULL,
      type TEXT NULL,
      created_at TEXT NOT NULL
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS conversation_topics (
      conversation_id TEXT NOT NULL,
      topic_id TEXT NOT NULL,
      confidence REAL NULL,
      source TEXT NOT NULL,
      PRIMARY KEY (conversation_id, topic_id, source),
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS chunk_entities (
      chunk_id TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      confidence REAL NULL,
      source TEXT NOT NULL,
      PRIMARY KEY (chunk_id, entity_id, source),
      FOREIGN KEY (chunk_id) REFERENCES chunks(id) ON DELETE CASCADE,
      FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE CASCADE
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS graph_nodes (
      id TEXT PRIMARY KEY,
      node_type TEXT NOT NULL,
      ref_id TEXT NOT NULL,
      label TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS graph_edges (
      id TEXT PRIMARY KEY,
      from_node_id TEXT NOT NULL,
      to_node_id TEXT NOT NULL,
      edge_type TEXT NOT NULL,
      weight REAL NULL,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (from_node_id) REFERENCES graph_nodes(id) ON DELETE CASCADE,
      FOREIGN KEY (to_node_id) REFERENCES graph_nodes(id) ON DELETE CASCADE
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS graph_label_cache (
      fingerprint TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      community_id TEXT NOT NULL,
      label TEXT NOT NULL,
      summary TEXT NOT NULL,
      generated_at TEXT NOT NULL,
      PRIMARY KEY (fingerprint, provider, model, community_id)
    )
  `
  );

  await execute(
    db,
    `
    CREATE TABLE IF NOT EXISTS ml_topic_predictions (
      conversation_id TEXT PRIMARY KEY,
      predicted_label TEXT NOT NULL,
      confidence REAL NOT NULL,
      model_name TEXT NOT NULL,
      predicted_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    )
  `
  );

  await execute(db, "CREATE INDEX IF NOT EXISTS idx_source_imports_hash ON source_imports(file_hash)");
  await execute(db, "CREATE INDEX IF NOT EXISTS idx_conversations_source_import ON conversations(source_import_id)");
  await execute(db, "CREATE INDEX IF NOT EXISTS idx_messages_conversation_order ON messages(conversation_id, order_index)");
  await execute(db, "CREATE INDEX IF NOT EXISTS idx_messages_hash ON messages(content_hash)");
  await execute(db, "CREATE INDEX IF NOT EXISTS idx_chunks_conversation ON chunks(conversation_id, chunk_index)");
  await execute(db, "CREATE INDEX IF NOT EXISTS idx_chunk_embeddings_provider_model ON chunk_embeddings(provider, model)");
  await execute(db, "CREATE INDEX IF NOT EXISTS idx_processing_jobs_target ON processing_jobs(target_type, target_id)");
  await execute(db, "CREATE INDEX IF NOT EXISTS idx_graph_nodes_ref ON graph_nodes(node_type, ref_id)");
  await execute(db, "CREATE INDEX IF NOT EXISTS idx_graph_edges_from ON graph_edges(from_node_id)");
  await execute(db, "CREATE INDEX IF NOT EXISTS idx_graph_edges_to ON graph_edges(to_node_id)");
  await execute(db, "CREATE INDEX IF NOT EXISTS idx_graph_label_cache_lookup ON graph_label_cache(fingerprint, provider, model)");
  await execute(db, "CREATE INDEX IF NOT EXISTS idx_ml_topic_predictions_label ON ml_topic_predictions(predicted_label)");
  await rebuildChunkFtsIndex(db);
}

async function execute(db: DatabaseLike, query: string, bindValues?: unknown[]): Promise<void> {
  await db.execute(query, bindValues);
}

async function migrateLegacySchemaIfNeeded(db: DatabaseLike): Promise<void> {
  const conversationsColumns = await tableColumns(db, "conversations");
  const hasConversationsTable = conversationsColumns.length > 0;
  const hasNewConversationShape = conversationsColumns.includes("source_import_id");

  if (!hasConversationsTable || hasNewConversationShape) {
    return;
  }

  const suffix = new Date().toISOString().replace(/\D/g, "").slice(0, 14);

  await renameTableIfExists(db, "sources", `legacy_sources_${suffix}`);
  await renameTableIfExists(db, "conversations", `legacy_conversations_${suffix}`);
  await renameTableIfExists(db, "messages", `legacy_messages_${suffix}`);
  await renameTableIfExists(db, "messages_fts", `legacy_messages_fts_${suffix}`);
}

async function tableColumns(db: DatabaseLike, tableName: string): Promise<string[]> {
  const rows = await db.select<{ name: string }>(`PRAGMA table_info(${tableName})`);
  return rows.map((row) => row.name);
}

async function addColumnIfMissing(
  db: DatabaseLike,
  tableName: string,
  columnName: string,
  definition: string
): Promise<void> {
  const columns = await tableColumns(db, tableName);
  if (columns.includes(columnName)) {
    return;
  }

  await execute(db, `ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
}

async function renameTableIfExists(db: DatabaseLike, currentName: string, nextName: string): Promise<void> {
  const rows = await db.select<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?",
    [currentName]
  );

  if (rows.length === 0) {
    return;
  }

  await execute(db, `ALTER TABLE ${currentName} RENAME TO ${nextName}`);
}

async function rebuildChunkFtsIndex(db: DatabaseLike): Promise<void> {
  await execute(db, "DELETE FROM chunks_fts");
  await execute(
    db,
    `
    INSERT INTO chunks_fts (chunk_id, conversation_id, message_id, conversation_title, role, text)
    SELECT
      ch.id,
      ch.conversation_id,
      COALESCE(ch.message_id, ''),
      COALESCE(c.title, 'Untitled conversation'),
      COALESCE(m.role, 'unknown'),
      ch.text
    FROM chunks ch
    JOIN conversations c ON c.id = ch.conversation_id
    LEFT JOIN messages m ON m.id = ch.message_id
  `
  );
}
