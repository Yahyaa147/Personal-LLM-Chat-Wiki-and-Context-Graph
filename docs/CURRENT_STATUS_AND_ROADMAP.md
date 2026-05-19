# Current Status And Roadmap

## What Has Been Built So Far

The project currently includes:

- Tauri desktop app shell;
- React and TypeScript frontend;
- Tailwind CSS styling;
- left sidebar navigation;
- Import, Ask, Conversations, Search, and Settings screens;
- local JSON file picker;
- Tauri command for reading local text files;
- defensive Claude JSON parser;
- source detection for Claude-compatible exports;
- normalization into shared app types;
- SQLite schema and repository;
- browser fallback memory/localStorage repository;
- import service;
- deterministic chunk service;
- Gemini RAG service with manual chunk embedding;
- semantic chunk search;
- grounded Ask Archive answers with cited source chunks;
- processing job creation for chunk imports;
- duplicate file-hash handling;
- conversation list/detail views;
- basic message keyword search;
- provider settings with redacted Gemini API key loading;
- parser tests;
- import/chunk service tests;
- Tauri icon files for desktop builds.

## What Is Partially Working

| Area | Status |
| --- | --- |
| Large imports | Supported in principle, but the file is still read and parsed fully in memory. |
| Duplicate handling | Implemented by file hash; incomplete duplicate replacement exists. |
| Processing jobs | A completed chunking job is created, but there is no general job runner. |
| Chunks | Generated and stored; exposed through semantic search and Ask source cards. |
| RAG index | Built manually from chunks with Gemini embeddings; no automatic background indexing. |
| Ask Archive | Generates grounded answers with source cards; no streaming response UI. |
| Topics/entities/graph tables | Schema exists, but no generation or UI exists. |
| Browser fallback | Useful for dev/testing, not equivalent to native SQLite behavior. |
| Migration | Legacy tables are renamed if detected, but old data is not migrated. |

## What Is Missing

- ChatGPT import.
- Gemini import.
- Real source detection beyond Claude.
- FTS5 search.
- Summaries.
- Graph view.
- Topic/entity extraction.
- User tags.
- Projects/collections.
- Import deletion UI.
- Database location/status UI.
- Export/backup UI.
- Encryption at rest.
- Production migration system.
- Streaming import parser.
- Import progress/cancel UI.
- Local embedding model support.

## Recommended Next Work

### MVP-0: Stabilize Current Claude Import

Goal: make the existing local Claude import reliable.

Recommended tasks:

- test real Claude exports manually without committing them;
- add fake large fixtures for performance testing;
- add import progress states;
- add cancellation or disabled states around long imports;
- decide how much raw content should be stored;
- manually verify SQLite transaction rollback in native builds;
- add stronger tests around old incomplete duplicate retry behavior;
- document database file location after verifying it in native builds.

### MVP-1: Improve Search And Import Management

Goal: make the archive useful for repeated daily use.

Recommended tasks:

- add FTS5 keyword search or a compatible abstraction;
- add search result highlighting and jump-to-message behavior;
- add import history screen or settings section;
- add delete import/conversation flow;
- add database size/status display;
- improve parser coverage with fake variants;
- add a formal schema version/migration table.

### MVP-2: Prepare For Multi-Source And Derived Knowledge

Goal: add new sources and derived metadata without breaking the local-first model.

Recommended tasks:

- add ChatGPT parser through the same parser/normalizer interface;
- add Gemini parser through the same parser/normalizer interface;
- expose source-specific parser versions;
- add summary/tag/topic/entity services only after import stability;
- keep embeddings rebuildable from chunks;
- add graph generation after topics/entities/user tags exist.

## What Should Not Be Built Yet

Do not build these until the MVP import/search foundation is stable:

- cloud sync;
- login/auth;
- browser extension;
- AI summarization;
- graph view;
- X/Twitter bookmarks;
- Docker/PostgreSQL/pgvector migration;
- Neo4j integration;
- LangChain integration.

## Technical Debt And Risks

| Risk | Why it matters |
| --- | --- |
| Full-file memory use | Large exports can make preview/import slow or memory-heavy. |
| Native rollback confidence | Import writes are transactional in code, but native SQLite rollback should be stress-tested with large imports. |
| Basic search | `LIKE` search may become slow and has limited ranking/snippet behavior. |
| Gemini free-tier data handling | Free-tier API calls may use submitted content to improve Google products, so demos should use fake data unless paid terms are acceptable. |
| Raw content in DB | Preserves source data but increases database size and privacy exposure. |
| Weak migration path | Table renaming avoids destructive changes but does not preserve old imported data in the new schema. |
| Approximate tokens | Chunks may not match future embedding model limits exactly. |
| In-app vector ranking | Current semantic ranking loads vectors into the app and uses cosine similarity, which is fine for demo scale but not large archives. |
| Placeholder graph tables | Schema exists before graph behavior, so future requirements may still force changes. |
| CSP disabled | Acceptable for a prototype, but should be reviewed before production. |

## Unclear / Needs Verification

- Real large export performance.
- Exact SQLite storage path in packaged apps.
- Cross-platform behavior of file reading and clipboard.
- Whether all target Claude export shapes are covered.
- How much raw import preservation is desirable long-term.
