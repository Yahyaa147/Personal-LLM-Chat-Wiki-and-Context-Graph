# Context Graph MVP

Context Graph is an early local-first desktop prototype for importing, browsing, searching, and asking questions over AI chat history.

The current implementation focuses on Claude JSON exports. It does not implement the full future knowledge graph product yet.

## Current Status

Implemented now:

- import Claude JSON exports;
- preview the file structure before saving;
- store raw import text and normalized records locally;
- browse imported conversations;
- open conversation details;
- search message contents with basic keyword search;
- generate deterministic chunks;
- build a manual Gemini RAG index from chunks;
- run semantic chunk search;
- ask the archive a grounded question and inspect cited source chunks;
- train an optional local scikit-learn topic classifier from labeled conversation text;
- run parser/import tests with fake data only.

Not implemented yet:

- ChatGPT or Gemini import;
- X/Twitter bookmarks;
- cloud sync;
- login/auth;
- browser extension;
- broad AI summarization workflows;
- full graph view.

This is an early prototype. It is useful for MVP testing, but large imports, migrations, security hardening, and production packaging still need more verification.

## Tech Stack

| Area | Technology |
| --- | --- |
| Desktop shell | Tauri 2 |
| Native backend | Rust |
| Frontend | React 18 |
| Language | TypeScript |
| Build tool | Vite |
| Styling | Tailwind CSS |
| Local database | SQLite via `@tauri-apps/plugin-sql` |
| File picker | `@tauri-apps/plugin-dialog` |
| RAG provider | Gemini API with local mock fallback |
| Tests | Vitest |

## Setup

Install JavaScript dependencies:

```bash
npm install
```

Tauri also requires Rust and platform-specific desktop build prerequisites.

On Windows, install:

- Rust from https://rustup.rs
- Visual Studio Build Tools with the MSVC compiler and Windows SDK

## Development Commands

Start the native Tauri desktop app:

```bash
npm run dev
```

Start frontend-only browser development:

```bash
npm run dev:web
```

Build the native app:

```bash
npm run build
```

Build/check the frontend only:

```bash
npm run build:web
```

Run tests:

```bash
npm test
```

Optional local ML topic classifier:

```bash
pip install -r ml/requirements.txt
python ml/topic_classifier.py train --data ml/sample_labels.csv
```

The app includes an optional ML Topics screen. Train with scikit-learn, then run prediction with `--sync-db` to write labels back into the local SQLite database for the app to display.

See [`ml/README.md`](ml/README.md) for the full export, train, predict, and sync flow.

## Folder Structure Summary

```text
src/
  components/      Shared React UI components
  features/        Import, conversations, search, and settings screens
  lib/
    db/            SQLite schema and repository implementations
    normalizers/   Source-specific normalization logic
    parsers/       Source-specific JSON parsers
    services/      Import, chunking, app, and future service placeholders
    utils/         Hash/ID helpers
  test/            Vitest setup
src-tauri/
  src/             Rust Tauri entry points and commands
  capabilities/    Tauri permissions
  icons/           App icons
docs/              Technical documentation package
```

## Documentation

Technical documentation is in [`docs/`](docs/README.md):

- [`docs/PROJECT_OVERVIEW.md`](docs/PROJECT_OVERVIEW.md)
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- [`docs/FRONTEND.md`](docs/FRONTEND.md)
- [`docs/BACKEND_TAURI.md`](docs/BACKEND_TAURI.md)
- [`docs/DATABASE.md`](docs/DATABASE.md)
- [`docs/DATA_PIPELINE.md`](docs/DATA_PIPELINE.md)
- [`docs/CURRENT_STATUS_AND_ROADMAP.md`](docs/CURRENT_STATUS_AND_ROADMAP.md)

## Current Data Flow

```text
Raw Import
-> Detect Source
-> Parse
-> Normalize
-> Save Conversation/Messages
-> Chunk
-> Manual Gemini Embedding
-> Semantic Retrieval
-> Grounded Answer With Sources
```

Embeddings are implemented as rebuildable derived data stored locally against chunks. Graph generation is not implemented.

## Manual MVP Verification

1. Start the native app: `npm run dev`
2. Import a Claude JSON export.
3. Confirm preview appears with top-level keys, conversation count, first conversation, and message fields.
4. Confirm import succeeds and shows saved conversation/message/chunk counts.
5. Confirm the Conversations list populates.
6. Confirm conversation detail opens and messages are readable in order.
7. Confirm keyword search returns matching messages.
8. Add a Gemini API key in Settings, using fake/demo data for free-tier testing.
9. Open Ask, build the RAG index, and ask a question that should cite the imported source chunks.

Do not commit real Claude export files. Use fake fixtures for tests.

## Privacy Note

Imported data stays local until the user explicitly builds the RAG index or asks a RAG question with a configured Gemini API key. Gemini free-tier requests may be used to improve Google products, so demo with fake data unless using a paid project with suitable data terms. The app does not require login or sync data to the cloud.
