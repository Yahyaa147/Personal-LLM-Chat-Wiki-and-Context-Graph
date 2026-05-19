# Database

## Current Database Technology

The desktop app uses SQLite through `@tauri-apps/plugin-sql`.

The database is loaded in `src/lib/database.ts` with:

```ts
Database.load("sqlite:context_graph.sqlite")
```

When the app is not running inside Tauri, the code uses `MemoryContextGraphRepository` with optional `localStorage` persistence. That fallback is for browser/dev behavior, not the native app database.

## Schema Initialization

Schema setup is implemented in `src/lib/db/schema.ts`.

Initialization performs:

- `PRAGMA busy_timeout = 10000`;
- attempts `PRAGMA journal_mode = WAL`;
- `PRAGMA foreign_keys = ON`;
- legacy schema detection and table renaming if an older conversations table exists;
- `CREATE TABLE IF NOT EXISTS` statements;
- `CREATE INDEX IF NOT EXISTS` statements.

## Tables

### `source_imports`

Stores one imported source file.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | Stable string ID derived from file hash. |
| `source` | `TEXT NOT NULL` | Current implemented value is `Claude`. |
| `file_name` | `TEXT` | Original selected file name. |
| `file_hash` | `TEXT UNIQUE NOT NULL` | Used for duplicate detection. |
| `raw_file_path` | `TEXT NULL` | Local path from Tauri file picker when available. |
| `raw_content` | `TEXT NULL` | Full raw JSON text. |
| `parser_version` | `TEXT` | Current Claude parser version is `claude-json-v1`. |
| `status` | `TEXT NOT NULL` | Current import flow uses `importing` and `imported`; the type also permits `failed` and `skipped`. |
| `error_message` | `TEXT NULL` | Error message if import fails. |
| `imported_at` | `TEXT NOT NULL` | ISO timestamp. |

### `conversations`

Stores normalized conversation metadata.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | Stable string ID. |
| `source_import_id` | `TEXT NOT NULL` | References `source_imports(id)`. |
| `source` | `TEXT NOT NULL` | Current implemented value is `Claude`. |
| `external_id` | `TEXT NULL` | ID from source export when detected. |
| `title` | `TEXT` | Source title or fallback generated from message content. |
| `created_at` | `TEXT NULL` | Source timestamp if available. |
| `updated_at` | `TEXT NULL` | Source timestamp if available. |
| `message_count` | `INTEGER DEFAULT 0` | Count saved at import time. |
| `imported_at` | `TEXT NOT NULL` | Import timestamp. |

Foreign key:

- `source_import_id` references `source_imports(id)` with `ON DELETE CASCADE`.

### `messages`

Stores normalized messages.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | Stable string ID. |
| `conversation_id` | `TEXT NOT NULL` | References `conversations(id)`. |
| `role` | `TEXT NOT NULL` | `user`, `assistant`, `system`, `tool`, or `unknown`. |
| `content` | `TEXT NOT NULL` | Normalized message text. |
| `order_index` | `INTEGER NOT NULL` | Chronological order within conversation. |
| `created_at` | `TEXT NULL` | Source timestamp if available. |
| `token_count` | `INTEGER NULL` | Approximate token count. |
| `content_hash` | `TEXT NOT NULL` | Stable hash of message content. |

Foreign key:

- `conversation_id` references `conversations(id)` with `ON DELETE CASCADE`.

### `chunks`

Stores deterministic chunks derived from messages.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | Stable string ID. |
| `conversation_id` | `TEXT NOT NULL` | References `conversations(id)`. |
| `message_id` | `TEXT NULL` | References one message when the chunk maps to a single message. |
| `chunk_index` | `INTEGER NOT NULL` | Order within conversation. |
| `text` | `TEXT NOT NULL` | Chunk text with role prefixes. |
| `token_count` | `INTEGER NULL` | Approximate token count. |
| `content_hash` | `TEXT NOT NULL` | Stable hash of chunk text. |
| `start_message_order` | `INTEGER NULL` | First message order index included. |
| `end_message_order` | `INTEGER NULL` | Last message order index included. |
| `created_at` | `TEXT NOT NULL` | Creation timestamp. |

Foreign keys:

- `conversation_id` references `conversations(id)` with `ON DELETE CASCADE`;
- `message_id` references `messages(id)` with `ON DELETE SET NULL`.

### `chunk_embeddings`

Stores rebuildable embedding vectors for chunks.

| Column | Type | Notes |
| --- | --- | --- |
| `chunk_id` | `TEXT PRIMARY KEY` | References `chunks(id)`. |
| `provider` | `TEXT NOT NULL` | Current live provider is `Gemini`; browser/test fallback uses `Mock`. |
| `model` | `TEXT NOT NULL` | Current embedding model is `gemini-embedding-001`. |
| `dimensions` | `INTEGER NOT NULL` | Vector length. |
| `vector_json` | `TEXT NOT NULL` | JSON array of embedding numbers. |
| `content_hash` | `TEXT NOT NULL` | Chunk hash used to detect stale embeddings. |
| `embedded_at` | `TEXT NOT NULL` | ISO timestamp. |

Foreign key:

- `chunk_id` references `chunks(id)` with `ON DELETE CASCADE`.

### `processing_jobs`

Stores processing job metadata.

Current import flow creates a completed `chunk_import` job after chunks are saved.

| Column | Type |
| --- | --- |
| `id` | `TEXT PRIMARY KEY` |
| `job_type` | `TEXT NOT NULL` |
| `target_type` | `TEXT NOT NULL` |
| `target_id` | `TEXT NOT NULL` |
| `status` | `TEXT NOT NULL` |
| `input_json` | `TEXT NULL` |
| `output_json` | `TEXT NULL` |
| `error_message` | `TEXT NULL` |
| `created_at` | `TEXT NOT NULL` |
| `started_at` | `TEXT NULL` |
| `completed_at` | `TEXT NULL` |

### `topics`

Prepared table for future topic metadata.

| Column | Type |
| --- | --- |
| `id` | `TEXT PRIMARY KEY` |
| `name` | `TEXT NOT NULL` |
| `description` | `TEXT NULL` |
| `created_at` | `TEXT NOT NULL` |

The current app does not populate topics.

### `entities`

Prepared table for future entity metadata.

| Column | Type |
| --- | --- |
| `id` | `TEXT PRIMARY KEY` |
| `name` | `TEXT NOT NULL` |
| `canonical_name` | `TEXT NULL` |
| `type` | `TEXT NULL` |
| `created_at` | `TEXT NOT NULL` |

The current app does not populate entities.

### `conversation_topics`

Prepared join table between conversations and topics.

| Column | Type | Notes |
| --- | --- | --- |
| `conversation_id` | `TEXT NOT NULL` | References `conversations(id)`. |
| `topic_id` | `TEXT NOT NULL` | References `topics(id)`. |
| `confidence` | `REAL NULL` | Optional score. |
| `source` | `TEXT NOT NULL` | Intended to distinguish manual/generated source. |

Primary key:

- `(conversation_id, topic_id, source)`

The current app does not populate this table.

### `chunk_entities`

Prepared join table between chunks and entities.

| Column | Type | Notes |
| --- | --- | --- |
| `chunk_id` | `TEXT NOT NULL` | References `chunks(id)`. |
| `entity_id` | `TEXT NOT NULL` | References `entities(id)`. |
| `confidence` | `REAL NULL` | Optional score. |
| `source` | `TEXT NOT NULL` | Intended to distinguish manual/generated source. |

Primary key:

- `(chunk_id, entity_id, source)`

The current app does not populate this table.

### `graph_nodes`

Prepared table for future graph nodes.

| Column | Type |
| --- | --- |
| `id` | `TEXT PRIMARY KEY` |
| `node_type` | `TEXT NOT NULL` |
| `ref_id` | `TEXT NOT NULL` |
| `label` | `TEXT NOT NULL` |
| `created_at` | `TEXT NOT NULL` |

The current app does not populate graph nodes.

### `graph_edges`

Prepared table for future graph edges.

| Column | Type |
| --- | --- |
| `id` | `TEXT PRIMARY KEY` |
| `from_node_id` | `TEXT NOT NULL` |
| `to_node_id` | `TEXT NOT NULL` |
| `edge_type` | `TEXT NOT NULL` |
| `weight` | `REAL NULL` |
| `source` | `TEXT NOT NULL` |
| `created_at` | `TEXT NOT NULL` |

Foreign keys:

- `from_node_id` references `graph_nodes(id)` with `ON DELETE CASCADE`;
- `to_node_id` references `graph_nodes(id)` with `ON DELETE CASCADE`.

The current app does not populate graph edges.

## Indexes

Current indexes:

| Index | Table/columns |
| --- | --- |
| `idx_source_imports_hash` | `source_imports(file_hash)` |
| `idx_conversations_source_import` | `conversations(source_import_id)` |
| `idx_messages_conversation_order` | `messages(conversation_id, order_index)` |
| `idx_messages_hash` | `messages(content_hash)` |
| `idx_chunks_conversation` | `chunks(conversation_id, chunk_index)` |
| `idx_chunk_embeddings_provider_model` | `chunk_embeddings(provider, model)` |
| `idx_processing_jobs_target` | `processing_jobs(target_type, target_id)` |
| `idx_graph_nodes_ref` | `graph_nodes(node_type, ref_id)` |
| `idx_graph_edges_from` | `graph_edges(from_node_id)` |
| `idx_graph_edges_to` | `graph_edges(to_node_id)` |

## Raw Data vs Normalized Data

Raw imported data:

- `source_imports.raw_content`
- `source_imports.raw_file_path`
- `source_imports.file_name`
- `source_imports.file_hash`

Normalized data:

- `conversations`
- `messages`

Derived data:

- `chunks`
- `chunk_embeddings`
- `processing_jobs`

Prepared future metadata:

- `topics`
- `entities`
- `conversation_topics`
- `chunk_entities`
- `graph_nodes`
- `graph_edges`

## Search

Current search is implemented in `SqliteContextGraphRepository.searchMessages`.

It uses:

```sql
WHERE m.content LIKE ?
```

It limits results to 50 and returns matched snippets generated in TypeScript.

There is no current `messages_fts` table in the active schema. The legacy migration code may rename an older `messages_fts` table if it exists.

Semantic search is implemented through the RAG service. The app embeds the query with Gemini, loads current chunk embeddings for `gemini-embedding-001`, ranks them in TypeScript with cosine similarity, and returns source cards that open the original conversation/message.

## Possible Future Schema Needs

Future considerations, beyond the current RAG implementation:

- summaries;
- user tags;
- projects or collections;
- stronger migration version tracking;
- optional full-text search table;
- optional encryption metadata.

The current code implements Gemini chunk embeddings and semantic retrieval. It does not implement summaries, tags, projects, graph generation, or local vector extensions.

## Unclear / Needs Verification

- Exact database file location should be verified in a packaged Tauri app.
- Existing user databases from pre-refactor schemas are renamed, not migrated.
- Transaction rollback behavior should be verified against the Tauri SQL plugin in native builds.
- Raw JSON storage size should be tested with large fake exports.
