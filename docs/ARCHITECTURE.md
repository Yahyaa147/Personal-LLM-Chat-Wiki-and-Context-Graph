# Architecture

## High-Level System Overview

Context Graph is a local-first Tauri desktop app. The frontend is React and TypeScript. The native shell is Tauri/Rust. Persistent storage is SQLite through the Tauri SQL plugin.

The current architecture separates the app into:

- React screens and UI components;
- frontend service orchestration;
- source-specific parsers;
- normalizers;
- repository interfaces;
- SQLite and browser fallback repository implementations;
- Tauri commands for local file reading and transactional import writes.

```mermaid
flowchart TD
  User["User"] --> UI["React UI"]
  UI --> AppService["AppService"]
  AppService --> ImportService["ImportService"]
  ImportService --> Parser["Claude Parser"]
  ImportService --> Normalizer["Claude Normalizer"]
  ImportService --> Chunker["ChunkService"]
  AppService --> Repository["ContextGraphRepository"]
  Repository --> SQLite["SQLite via Tauri SQL plugin"]
  Repository --> TxCommand["execute_sqlite_transaction"]
  UI --> FilePicker["filePicker.ts"]
  FilePicker --> Dialog["Tauri dialog plugin"]
  FilePicker --> RustCommand["read_local_text_file"]
  RustCommand --> LocalFile["Local JSON file"]
```

## Frontend Layer

The frontend is in `src/`.

Key responsibilities:

- render screens and navigation;
- pick files;
- display import preview, success states, and error states;
- call the storage/service API exposed by `AppService`;
- render conversation lists, conversation detail, and search results.

The frontend does not directly execute SQL. It also does not directly call parser functions from the Import screen. The Import screen receives `onPreview` and `onImport` callbacks from `App.tsx`.

## Tauri/Rust Backend Layer

The Rust side is small, but it owns native file reading and batched SQLite import transactions.

Implemented in `src-tauri/src/lib.rs`:

- registers the dialog plugin;
- registers the SQL plugin;
- exposes `read_local_text_file(path: String)`;
- exposes `execute_sqlite_transaction(db, statements)`;
- reads the selected JSON file as UTF-8 text.

The frontend calls these commands through `@tauri-apps/api/core` `invoke`.

## Storage Layer

`src/lib/database.ts` decides which repository implementation to use:

| Runtime | Repository |
| --- | --- |
| Tauri desktop | `SqliteContextGraphRepository` |
| Browser/dev fallback | `MemoryContextGraphRepository` |

Both implementations satisfy `ContextGraphRepository`.

This keeps the UI and services from depending on SQLite directly.

## Database Layer

The SQLite schema is initialized in `src/lib/db/schema.ts`.

Current core tables:

- `source_imports`
- `conversations`
- `messages`
- `chunks`
- `processing_jobs`
- `topics`
- `entities`
- `conversation_topics`
- `chunk_entities`
- `graph_nodes`
- `graph_edges`

The current search implementation does not use FTS. It performs a `LIKE` query against `messages.content`.

## Import and Parsing Pipeline

```mermaid
flowchart LR
  A["Raw Import"] --> B["Detect Source"]
  B --> C["Parse"]
  C --> D["Normalize"]
  D --> E["Save Conversations and Messages"]
  E --> F["Chunk"]
  F --> G["Future Embedding"]
  G --> H["Future Graph"]
```

Actual implemented flow:

1. `ImportScreen` asks `filePicker.ts` to select a JSON file.
2. In Tauri, `filePicker.ts` uses the dialog plugin and `read_local_text_file`.
3. `App.tsx` calls `AppService.previewImport`.
4. `ImportService.previewFile` computes a file hash, parses JSON, detects Claude, normalizes conversations, and builds preview metadata.
5. `ImportScreen` displays the preview.
6. On confirm, `AppService.confirmImport` calls `ImportService.confirmImport`.
7. `ImportService` checks duplicate file hash.
8. It opens a repository transaction for the write sequence.
9. It creates a `source_imports` row with status `importing`.
10. It saves conversations and messages.
11. It creates chunks.
12. It creates a completed chunking processing job.
13. It marks the source import as `imported`.
14. In native Tauri, the SQLite repository sends the queued writes to `execute_sqlite_transaction`.
15. Conversation and search screens query the repository.

## Data Flow From Imported File To UI

```mermaid
sequenceDiagram
  participant User
  participant ImportScreen
  participant FilePicker
  participant TauriRust
  participant AppService
  participant ImportService
  participant Repository
  participant SQLite

  User->>ImportScreen: Select JSON
  ImportScreen->>FilePicker: pickJsonFile()
  FilePicker->>TauriRust: invoke read_local_text_file(path)
  TauriRust-->>FilePicker: file text
  ImportScreen->>AppService: previewImport(file)
  AppService->>ImportService: previewFile(file)
  ImportService-->>ImportScreen: PreparedImport + preview
  User->>ImportScreen: Confirm Import
  ImportScreen->>AppService: confirmImport(preparedImport)
  AppService->>ImportService: confirmImport(preparedImport)
  ImportService->>Repository: save source/conversations/messages/chunks/job
  Repository->>SQLite: execute/select or transaction command
  SQLite-->>Repository: rows/results
  Repository-->>ImportService: saved
  ImportService-->>ImportScreen: ImportReceipt
```

## Current Architectural Strengths

- Parser logic is separate from database persistence.
- Import orchestration lives in a service instead of inside UI components.
- Database access goes through a repository interface.
- SQLite and browser fallback repositories share one interface.
- Import writes are wrapped in a repository transaction for all-or-nothing persistence.
- Raw imports are stored separately from normalized conversations/messages.
- Chunks are stored separately from messages.
- IDs are strings, which helps future database migration work.
- Duplicate file detection is based on file hash.
- Embedding and graph code is currently limited to placeholders and schema preparation.

## Current Architectural Risks

- The app still reads the full JSON file into memory before parsing.
- There is no streaming parser.
- Transaction behavior still needs native stress testing during repeated imports and searches.
- Legacy schema handling renames old tables rather than migrating their contents.
- Search uses `LIKE`, which may be slow for large datasets.
- The approximate token counter is not model-aware.
- Raw file content stored in SQLite can increase database size and privacy risk.
- The exact packaged database location is delegated to the Tauri SQL plugin and should be verified.

## Unclear / Needs Verification

- Whether production builds need additional explicit capability entries for the custom `read_local_text_file` command should be verified if Tauri permissions are tightened.
- Current behavior with very large real exports should be measured with fake large fixtures.
- The current database lock retry behavior should be tested under repeated import/search activity.
