# Context Graph MVP

Context Graph is an early local-first desktop prototype for importing, browsing, searching, and asking questions over AI chat history.

For the RAG-wiki assignment, this repo is framed as a narrow-domain, source-grounded archive assistant. It uses the existing Context Graph app as a working base and adds assignment artifacts that describe the path toward a micro-wiki, guideline-in-the-loop question answering system.

## Assignment Submission

This project is based on the RAG-wiki idea file from the course prompt:

- [`idea.md`](idea.md) explains how Context Graph maps to the RAG-wiki pattern.
- [`AGENT.md`](AGENT.md) gives coding-agent instructions for evolving the app.
- [`substrate/micro-wikis/context-graph/schema.yaml`](substrate/micro-wikis/context-graph/schema.yaml) defines the initial operational schema.
- [`eval/rag-eval.jsonl`](eval/rag-eval.jsonl) is a seed ratchet/evaluation set.
- [`docs/PRESENTATION.md`](docs/PRESENTATION.md) is the detailed architecture and scaling presentation.
- [`docs/SUNUM_TR.md`](docs/SUNUM_TR.md) is the Turkish detailed submission report.
- [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) contains the suggested screen-recording flow.

Demo video:

```text
TODO: paste unlisted YouTube demo link here before final submission.
```

Recommended demo flow:

1. Start the desktop app with `npm run dev`.
2. Show that imports and local data stay on this machine.
3. Open existing imported conversations.
4. Build or show the RAG index.
5. Ask a grounded archive question and show cited source cards.
6. Open the Graph screen and show semantic conversation clusters.
7. Briefly show `idea.md`, `AGENT.md`, and the micro-wiki schema.

## RAG-Wiki Framing

The prototype demonstrates the first working layer of a RAG-wiki system:

```text
local archive -> chunks -> embeddings -> grounded retrieval -> cited answer -> diagnostics
```

The intended RAG-wiki direction is:

```text
micro-wiki selection -> grounded retrieval -> draft answer -> guideline verification -> answer/refuse/escalate -> writeback
```

The app already supports source-grounded answering, semantic graph exploration, local storage, and answer diagnostics. The schema/eval files in this repo make the next step explicit: stricter answer gating, refusal when evidence is weak, and future writeback into a maintained wiki.

## Screenshots

Final screenshots are in [`docs/screenshots/`](docs/screenshots/).

![Import preview](docs/screenshots/01-import.png)
![Ask with source evidence](docs/screenshots/04-ask.png)
![Semantic conversation graph](docs/screenshots/05-graph.png)

Additional screenshots cover import history, filtered conversation browsing, and Gemini/RAG settings. See [`docs/PRESENTATION.md`](docs/PRESENTATION.md) and [`docs/SUNUM_TR.md`](docs/SUNUM_TR.md) for the detailed narrative.

## Course / Rails Note

The course context is Ruby on Rails, but the provided assignment text asks for a coding-agent-built application based on the RAG-wiki idea and does not explicitly require Rails. This prototype uses the existing Tauri/React/Rust/SQLite stack to demonstrate the idea as a working local-first desktop app.

If Rails alignment is needed, the same architecture can be migrated to Rails with ActiveRecord, background jobs, and a PostgreSQL/pgvector retrieval layer. The migration path is documented in [`docs/PRESENTATION.md`](docs/PRESENTATION.md).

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
- inspect citation/evidence diagnostics for generated answers;
- build a semantic conversation graph from indexed embeddings;
- train an optional local scikit-learn topic classifier from labeled conversation text;
- run parser/import tests with fake data only.

Not implemented yet:

- ChatGPT or Gemini import;
- X/Twitter bookmarks;
- cloud sync;
- login/auth;
- browser extension;
- broad AI summarization workflows;
- fully compiled wiki-page generation;
- human escalation/writeback queue;
- large expert-authored ratchet eval suite.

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
substrate/         Assignment micro-wiki seed files
eval/              Seed RAG-wiki evaluation set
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
-> Evidence Diagnostics
-> Semantic Conversation Graph
```

Embeddings are implemented as rebuildable derived data stored locally against chunks. The graph is computed from saved embeddings and can be rebuilt without re-importing the archive.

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
10. Open Graph and confirm semantically related conversations cluster together.
11. Check `idea.md`, `AGENT.md`, and `substrate/micro-wikis/context-graph/schema.yaml` for the assignment framing.

Do not commit real Claude export files. Use fake fixtures for tests.

## Privacy Note

Imported data stays local until the user explicitly builds the RAG index or asks a RAG question with a configured Gemini API key. Gemini free-tier requests may be used to improve Google products, so demo with fake data unless using a paid project with suitable data terms. The app does not require login or sync data to the cloud.
