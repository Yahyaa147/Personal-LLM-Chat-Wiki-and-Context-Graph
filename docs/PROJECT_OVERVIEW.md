# Project Overview

## Purpose

Context Graph is an early local-first desktop application for importing and searching AI chat history.

The longer-term product direction is a personal knowledge system for AI conversations. That future could include multiple import sources, embeddings, graph relationships, topics, entities, tags, and richer retrieval. The current codebase is still an MVP prototype and does not implement the full graph product.

## Current Implementation

The current app imports Claude JSON exports, normalizes conversations and messages, stores them locally, and lets the user browse and search imported messages.

Implemented now:

| Area | Current behavior |
| --- | --- |
| Desktop shell | Tauri 2 app with a React frontend. |
| Import source | Claude JSON exports only. |
| Import preview | Shows top-level JSON keys, detected conversation count, first conversation preview, message fields, and parser warnings. |
| Local storage | Uses SQLite in the Tauri app through `@tauri-apps/plugin-sql`. |
| Browser fallback | Uses an in-memory/localStorage repository when not running inside Tauri. |
| Conversation list | Shows imported conversations from completed imports. |
| Conversation detail | Shows messages in order and supports copying individual messages. |
| Search | Uses basic SQLite `LIKE` keyword search plus Gemini-backed semantic chunk search. |
| Chunking/RAG | Creates deterministic chunks, embeds them manually with Gemini, and answers questions with cited source chunks. |
| Tests | Parser tests and import/chunk service tests using fake data only. |

## Current MVP Status

The app is past a static UI prototype. It has a real local import flow, a real SQLite schema, repository/service separation, and tests for the parser and import service.

It should still be treated as an early prototype because:

- large-file performance has not been fully benchmarked;
- imports read the full JSON file into memory;
- keyword search is still basic `LIKE` search rather than FTS5;
- there is no production-grade migration system;
- raw import content is stored in SQLite, which may have privacy and disk-size tradeoffs;
- only Claude import is implemented.

## Main User Workflow

1. Open the Tauri desktop app with `npm run dev`.
2. Go to the Import screen.
3. Pick a local Claude JSON export.
4. The app reads the file locally through a Tauri command.
5. The app parses and previews the file before saving.
6. The user confirms import.
7. The app stores the raw import, normalized conversations, normalized messages, generated chunks, and a completed chunking job in SQLite.
8. The user browses imported conversations.
9. The user opens conversation details and reads messages.
10. The user searches across imported message contents.

## Implemented vs Not Implemented

### Implemented Now

- Tauri desktop app startup.
- React UI shell with left sidebar navigation.
- Import, Ask, Conversations, Search, and Settings screens.
- Claude JSON parser with defensive handling for several known shapes.
- Source detection that currently recognizes Claude-compatible exports.
- Normalization into shared TypeScript conversation/message types.
- SQLite schema initialization.
- Repository abstraction for SQLite and browser fallback storage.
- Import service that orchestrates hash, duplicate check, parsing, normalization, saving, chunking, and job creation.
- Deterministic chunking with approximate token counts.
- Duplicate file-hash detection.
- Basic keyword search.
- Parser and import service tests.

### Not Implemented Yet

- ChatGPT import.
- Gemini import.
- X/Twitter bookmarks.
- Cloud sync.
- Login or authentication.
- Browser extension.
- broad AI summarization workflows.
- local embedding model support.
- Full graph view.
- PostgreSQL or pgvector.
- Docker-based local infrastructure.
- Encryption at rest.
- Settings beyond an informational placeholder.

## Unclear / Needs Verification

- Exact SQLite file location should be confirmed in the packaged app because `Database.load("sqlite:context_graph.sqlite")` is resolved by the Tauri SQL plugin.
- Real-world Claude export variants beyond the fake tests and inspected parser assumptions may require parser updates.
- Very large JSON import behavior should be benchmarked with fake large fixtures before adding embeddings.
- The current legacy schema handling renames older tables but does not migrate old data into the new schema.
