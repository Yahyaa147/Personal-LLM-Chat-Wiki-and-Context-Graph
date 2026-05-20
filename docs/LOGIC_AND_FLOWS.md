# Logic and Flows

This document explains how Context Graph works at the code level. It is meant as the fastest read for someone who needs to understand the project logic before changing it.

## What the App Is

Context Graph is a local-first desktop app for importing AI chat archives, storing them locally, searching them, asking questions over them with RAG, and visualizing semantic relationships between conversations.

The app has three main layers:

| Layer | Main files | Responsibility |
| --- | --- | --- |
| React UI | `src/App.tsx`, `src/features/*` | Screens, navigation, user actions, display state. |
| TypeScript services | `src/lib/services/*`, `src/lib/db/*` | Import pipeline, chunking, RAG, graph building, repository abstraction. |
| Tauri/Rust shell | `src-tauri/src/lib.rs` | File reads, SQLite transaction bridge, settings file, Gemini API calls, local data folder. |

The browser/dev fallback uses an in-memory/localStorage repository. The packaged Tauri app uses SQLite through the Tauri SQL plugin.

## Startup Flow

At startup, `App` creates storage and loads user settings.

```mermaid
flowchart TD
  App["src/App.tsx"] --> CreateStorage["createAppStorage()"]
  CreateStorage --> Runtime{"Tauri runtime?"}
  Runtime -->|yes| SqliteRepo["SqliteContextGraphRepository"]
  Runtime -->|no| MemoryRepo["MemoryContextGraphRepository"]
  SqliteRepo --> Schema["initializeSqliteSchema()"]
  Schema --> Rechunk["RechunkMigrationService.migrateIfNeeded()"]
  MemoryRepo --> Rechunk
  Rechunk --> AppService["new AppService(repository)"]
  App --> Settings["loadAppSettings() + loadLocalDataInfo()"]
```

Important details:

- `src/lib/database.ts` chooses SQLite in Tauri and memory/localStorage outside Tauri.
- Only the SQLite repository runs the SQLite schema initializer; the memory repository initializes its own browser fallback state.
- The repository is initialized before the UI gets usable storage.
- `RechunkMigrationService` runs after repository initialization, so older chunks can be rebuilt when the chunker version changes.
- A full rechunk replacement clears old chunks, chunk FTS rows, embeddings, graph label cache, and chunk processing-job rows because those artifacts depend on chunk content.
- `AppService` is the facade passed to screens. Screens generally do not talk to repositories directly.

## Navigation and Screen Logic

There is no router. `src/App.tsx` owns `activeView` and switches between screens.

Current views:

| View | Screen | Main job |
| --- | --- | --- |
| `import` | `ImportScreen` | Pick/demo-load a JSON archive, preview it, confirm import. |
| `imports` | `ImportsScreen` | List imports, open an import's conversations, delete imports. |
| `ask` | `AskScreen` | Build/check RAG index and ask grounded questions over the archive. |
| `graph` | `GraphScreen` | Build semantic conversation graph from embeddings. |
| `conversations` | `ConversationsScreen` | Browse, filter, favorite, delete, copy, and jump to messages. |
| `favorites` | `FavoritesScreen` | Browse starred conversations. |
| `search` | `SearchScreen` | Keyword or semantic search with result jumps. |
| `stats` | `StatsScreen` | Archive metrics, source/role breakdown, data quality, DB size. |
| `settings` | `SettingsScreen` | Theme, Gemini API key, RAG model/rerank settings, local data info. |

Shared state lives in `App`:

- import summaries;
- conversation summaries;
- selected conversation;
- import filter for conversation browsing;
- target import/message highlight requests;
- settings and local data info.

After mutations such as import, delete, or favorite toggle, `App` refreshes the relevant summaries through `AppService`.

## Import Flow

The import pipeline starts in the UI but the actual logic lives in `ImportService`.

The Import screen can use a selected JSON file or a generated demo archive. In Tauri, file selection uses the dialog plugin and then the custom Rust `read_local_text_file` command. In browser/dev fallback, file selection uses an HTML file input.

```mermaid
sequenceDiagram
  participant User
  participant ImportScreen
  participant FilePicker
  participant Rust
  participant AppService
  participant ImportService
  participant Repository
  participant SQLite

  User->>ImportScreen: Select JSON or load demo
  ImportScreen->>FilePicker: pickJsonFile()
  FilePicker->>Rust: read_local_text_file(path)
  Rust-->>FilePicker: UTF-8 JSON text
  ImportScreen->>AppService: previewImport(file)
  AppService->>ImportService: previewFile(file)
  ImportService-->>ImportScreen: PreparedImport + preview
  User->>ImportScreen: Confirm
  ImportScreen->>AppService: confirmImport(preparedImport)
  AppService->>ImportService: confirmImport(preparedImport)
  ImportService->>Repository: runInTransaction(...)
  Repository->>SQLite: source, conversations, messages, chunks, job
  SQLite-->>Repository: committed
  Repository-->>ImportService: receipt
  ImportService-->>ImportScreen: ImportReceipt
```

Preview logic:

1. Hashes the raw file text with SHA-256.
2. Parses JSON.
3. Parses Claude-compatible export shapes.
4. Normalizes conversations and messages.
5. Builds preview metadata and warnings.
6. Returns a `PreparedImport` containing raw content, hash, parser version, normalized conversations, and preview details.

Confirm logic:

1. Builds deterministic source and conversation IDs.
2. Rejects imports with zero valid conversations.
3. Looks for an existing `source_imports.file_hash`.
4. If a complete duplicate exists, returns a duplicate receipt without writing new rows.
5. If an incomplete duplicate exists, deletes it before replacing it.
6. Writes the source import with status `importing`.
7. Saves conversations and messages.
8. Chunks each conversation.
9. Saves chunks.
10. Creates a completed chunking processing job.
11. Marks the source import `imported`.

The SQLite implementation batches transaction statements and sends them to Rust's `execute_sqlite_transaction`, which uses the SQL plugin's SQLite pool and commits or rolls back the whole batch.

SQLite writes retry transient database-lock failures on the TypeScript side before giving up. Inside Rust, each queued statement is executed in one SQLx transaction. One low-level caveat: JSON number bind values are converted through floating-point values before binding, so future type-sensitive integer work should verify bindings carefully.

## Parser and Normalizer Logic

Current import support is Claude-compatible JSON. The source type union mentions `Claude`, `ChatGPT`, and `Gemini`, but the active parser path currently sets imported files to `Claude`.

The Claude parser accepts these root shapes:

- an array of conversation objects;
- an object with `conversations`;
- an object with `chats`;
- a single conversation-shaped object.

It tries multiple field names for conversation ID, title, dates, messages, role, and message content. Message content can come from strings or nested content/parts-like structures. Roles are normalized into `user`, `assistant`, `system`, `tool`, or `unknown`.

The normalizer turns parser output into `NormalizedConversation` and `NormalizedMessage` records used by the import service.

## Chunking Logic

Chunks are the retrieval unit for RAG and graph work. `ChunkService` turns a conversation's ordered messages into stable chunk records.

Defaults:

| Setting | Value |
| --- | --- |
| Target chunk size | about 650 approximate tokens |
| Overlap | about 120 approximate tokens |
| Minimum chunk size | about 80 approximate tokens |

Chunking behavior:

- Messages are sorted by `orderIndex`.
- Each message segment is prefixed with its role, such as `user:` or `assistant:`.
- Long messages are split by paragraphs, then sentences, then words if needed.
- Conversation title is included at the top of every chunk.
- If a final chunk is tiny, it is merged into the previous chunk.
- Chunk IDs are deterministic from conversation ID, chunk index, and content hash.
- Chunks record message order bounds and, when possible, the single source message ID.

The token counter is approximate, so this is good for sizing and retrieval, not exact model accounting.

## Persistence Model

All storage goes through `ContextGraphRepository`.

Main implementations:

- `SqliteContextGraphRepository`: native Tauri storage backed by SQLite.
- `MemoryContextGraphRepository`: browser/dev fallback backed by memory and localStorage.

The active SQLite schema includes:

| Table | Purpose |
| --- | --- |
| `app_metadata` | Internal app metadata such as chunker version. |
| `source_imports` | One row per imported archive file, including hash, raw path/content, parser version, status. |
| `conversations` | Normalized conversation metadata and favorite flag. |
| `messages` | Normalized message content, role, order, token count, content hash. |
| `chunks` | Retrieval chunks derived from messages. |
| `chunks_fts` | FTS5 virtual table for chunk keyword retrieval. |
| `chunk_embeddings` | Embedding vectors stored as JSON with provider/model/hash metadata. |
| `processing_jobs` | Records completed chunking work; not a general job runner yet. |
| `topics`, `entities`, `conversation_topics`, `chunk_entities` | Future semantic metadata tables. |
| `graph_nodes`, `graph_edges` | Future/persisted graph tables; runtime graph currently computes from embeddings. |
| `graph_label_cache` | Cached AI-generated community labels for graph snapshots. |

Schema initialization enables:

- `PRAGMA busy_timeout = 10000`;
- WAL mode when available;
- foreign keys;
- legacy schema renaming if an old table shape is detected;
- indexes for import hashes, conversation/message lookup, embeddings, graph label cache, and graph tables;
- rebuild of the chunk FTS index from current chunks.

Important FTS caveat: RAG keyword search reads from `chunks_fts`, but normal import chunk saves do not currently populate `chunks_fts` directly. The table is rebuilt during SQLite schema initialization and after a full rechunk replacement, so freshly imported chunks may not be available to SQLite FTS keyword retrieval until a rebuild path has run.

## Search Logic

There are two search paths.

Keyword message search:

- Used by `SearchScreen` in keyword mode.
- Calls `storage.searchMessages(query)`.
- Searches conversation titles and message content.
- Result clicks open the conversation and jump/highlight the matched message.
- The UI debounces search by 180 ms.
- SQLite keyword results are capped at 50, with title matches ranked before content matches.
- A title match opens the first message in that conversation.

Semantic search:

- Used by `SearchScreen` in semantic mode.
- Requires provider readiness, which means a Gemini API key in Tauri.
- It does not explicitly require `RagIndexStatus.ready`: retrieval can combine vector candidates when embeddings exist and keyword chunk hits when FTS rows exist.
- Calls `storage.semanticSearch(query)`.
- Uses the RAG retrieval pipeline and returns chunk-level source cards.

Chunk keyword retrieval for RAG uses `chunks_fts`; ordinary message search is separate.

## RAG Logic

RAG is implemented in `RagService`.

The RAG index is built manually from the Ask screen or graph flow. It is not built automatically during import. The Graph screen's build action is scoped to the current graph options, such as import filter, favorites-only, query, and conversation cap.

Index build:

1. Check provider readiness.
2. Ask the repository for missing/stale chunks.
3. Embed chunks in batches of 8 using `gemini-embedding-001`.
4. Store vectors in `chunk_embeddings` with content hash and timestamp.
5. Repeat until no missing/stale chunks remain.

Provider behavior:

- In Tauri, `ragProvider` calls Rust commands for Gemini key checks, embeddings, and answer generation.
- In browser/dev fallback, it uses deterministic mock embeddings and mock answers.

Retrieval combines:

- vector candidates from embedded chunks;
- keyword candidates from chunk FTS;
- exact query match;
- title match;
- lexical overlap;
- recency signal.

Candidates are scored locally, optionally reranked by Gemini, and filtered with different minimum scores for semantic search and Ask.

Ask flow:

1. Normalize the question.
2. Keep the last three Ask turns as follow-up context.
3. Build a retrieval query from the current question plus recent context.
4. Retrieve source chunks.
5. If there are no good sources, return `insufficient_context`.
6. Build a grounded prompt that says to use only returned sources.
7. Generate an answer.
8. Require citations like `[S1]`.
9. Check citation quality before presenting the answer as supported.

Missing citations change the answer status to `insufficient_context`. Invalid citations make evidence weak when at least one valid citation exists. The claim audit checks citation presence, validity, and lexical overlap with cited sources; it is not a full semantic proof system.

The Ask answer returns both user-facing text and diagnostics: candidate counts, score breakdowns, rerank mode, usage estimate/provider usage, evidence status, and citation quality.

## Graph Logic

The graph is computed at runtime from conversations and existing RAG embeddings. The persisted `graph_nodes` and `graph_edges` tables are not the main graph source right now.

`GraphService` does this:

1. Resolve graph options: similarity threshold, max edges per node, max conversations, import scope, favorites-only, query filter, AI labels.
2. Load conversations and embedded chunks.
3. Return `empty` if no candidate conversations exist.
4. Return `needs_index` if conversations exist but no embedded chunks exist.
5. Build one vector per conversation by token-weighted averaging of that conversation's chunk vectors.
6. Compare conversation vectors with cosine similarity.
7. Keep each node's nearest neighbors, but only show edges above the similarity threshold.
8. Detect communities with Louvain over graphology.
9. Lay out communities and nodes.
10. Generate a graph fingerprint from options, nodes, and edges.
11. Optionally ask Gemini for concise community labels and cache them in `graph_label_cache`.

AI labels are only attempted for multi-node communities, with at most 8 communities labeled per graph. Label status can be `disabled`, `unavailable`, `cached`, `generated`, `partial`, or `error`.

Graph statuses:

| Status | Meaning |
| --- | --- |
| `empty` | No conversations match the current scope/filter. |
| `needs_index` | Conversations exist, but no embeddings are available. |
| `partial_index` | Some embeddings exist, but the index has missing/stale chunks. |
| `ready` | Embeddings are complete for the current index status. |

`partial_index` is based on the global RAG index status used by `GraphService`, not a fully scoped status for only the current graph filter/import.

## Settings and Local Data

Settings are handled in `src/lib/settings.ts` and Rust commands.

Settings model:

- theme: `system`, `light`, or `dark`;
- RAG answer model;
- RAG rerank mode: `local` or `gemini`;
- Gemini API key.

In Tauri, Rust stores `theme`, `ragAnswerModel`, `ragRerankMode`, and the trimmed Gemini API key in `settings.json` in the app data directory. The public settings object only exposes whether a Gemini API key exists, not the key itself.

In browser/dev fallback, settings are stored in localStorage and only track whether a Gemini key has been provided; the actual key is not persisted for real Gemini calls because the browser fallback uses the mock provider.

The allowed answer models are `gemini-3.1-flash-lite` and `gemini-2.5-flash`. Older `gemini-2.5-flash-lite` values are coerced to the default model.

Rust also reports local database path and size and can open the app data folder in the OS file explorer.

One caveat: the frontend loads SQLite with `Database.load("sqlite:context_graph.sqlite")`, while Rust reports `app_data_dir()/context_graph.sqlite`. Packaged behavior should be verified if exact file location matters.

## Native Rust Responsibilities

Rust is intentionally thin but important. It owns:

- reading selected local files as UTF-8 text;
- loading and saving settings;
- returning local data info;
- opening the data folder;
- checking/testing Gemini configuration;
- calling Gemini embedding and generation endpoints;
- executing SQLite transactions atomically through the SQL plugin pool.

The capability file grants dialog open and SQL load/execute/select permissions. There is no filesystem plugin permission for import reads; selected files are read through the custom command. The Tauri config currently sets CSP to `null`.

The frontend still owns most product logic. Rust mainly bridges desktop capabilities that the browser cannot safely or directly perform.

## Known Boundaries and Caveats

- Imports read the full JSON file into memory before parsing.
- Only Claude-compatible imports are actually implemented.
- Processing jobs are records, not a background worker system.
- The RAG index must be built manually after import.
- Gemini API use requires a configured key in Tauri.
- Message search and RAG chunk search are different systems.
- SQLite chunk FTS freshness after normal import needs verification/fixing because `saveChunks()` does not directly populate `chunks_fts`.
- Graph nodes/edges are computed live from embeddings; graph persistence tables are mostly future scaffolding.
- Existing older docs may mention graph/RAG/import-history/database-size items as future work even though parts are now implemented.
