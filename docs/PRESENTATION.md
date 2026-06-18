# Context Graph RAG-Wiki Presentation

## 1. Short Summary

Context Graph is a local-first desktop prototype for importing AI conversation archives, indexing them semantically, asking source-grounded questions, and visualizing relationships between conversations.

For the course assignment, the project is framed as a concrete implementation path toward the `rag-wiki` pattern: narrow-domain, source-grounded, guideline-aware question answering that can refuse when evidence is weak.

The application is not presented as a generic chatbot. It is presented as a disciplined archive assistant:

- it works on local imported data;
- it builds a controlled retrieval index;
- it returns cited source cards;
- it exposes evidence/citation diagnostics;
- it visualizes semantic neighborhoods as a graph;
- it includes the assignment-required `idea.md` and `AGENT.md`;
- it includes a seed micro-wiki schema and eval set.

## 2. Assignment Interpretation

The course prompt asks for a private repository containing an `idea.md` and `AGENT.md`, based on the instructor's `rag-wiki` idea file, and a running application produced with a coding agent.

The linked gist describes a high-level pattern rather than a single mandatory framework implementation. It says the document is designed to be copied into an LLM agent and that the specifics are built by the student and the agent according to the chosen domain.

This project follows that instruction by taking an existing local archive/RAG prototype and adapting it into a narrow-domain RAG-wiki submission.

## 3. Ruby on Rails Course Note

The course is a Ruby on Rails course, so a natural concern is whether the implementation must be Rails.

The provided assignment text does not explicitly say "use Ruby on Rails" or "the application must be a Rails app." It asks for:

- an `idea.md`;
- an `AGENT.md`;
- a private repository;
- collaboration access for the instructor;
- a coding-agent-built running application;
- an unlisted YouTube screen recording;
- a repository link in the assignment response.

The instructor's gist also describes an architecture/pattern, not a Rails-only implementation.

This repo therefore uses the stack that already existed in the working prototype:

- Tauri 2 for desktop packaging;
- React and TypeScript for UI;
- Rust for native commands;
- SQLite for local persistence;
- Gemini for embeddings and answer generation.

If Rails alignment becomes important, this architecture can be migrated or wrapped by Rails without changing the core product idea:

- Rails API can replace the Tauri/Rust command layer.
- ActiveRecord can replace the SQLite repository implementation.
- Sidekiq/ActiveJob can run ingestion, embeddings, wiki compilation, and eval jobs.
- Hotwire/Stimulus or React-on-Rails can provide the UI.
- PostgreSQL plus `pgvector` can replace local SQLite embeddings for multi-user deployment.

In other words, this submission demonstrates the assignment idea with a working app, and the Rails path is technically clear even though this particular prototype is local-first desktop software.

## 4. Problem Statement

Most RAG systems answer too eagerly:

1. split documents into chunks;
2. embed chunks;
3. retrieve nearest chunks for a question;
4. ask an LLM to answer;
5. return the answer even when the retrieved context is weak.

That is useful for exploration, but risky for narrow domains where wrong answers are worse than no answer.

Context Graph aims to make the workflow more inspectable:

- the user can see imported source conversations;
- each answer shows source cards;
- citation quality and evidence diagnostics exist in the runtime;
- the graph view makes semantic clusters visible;
- future guideline gates can refuse unsafe or unsupported answers.

## 5. RAG-Wiki Mapping

The assignment's RAG-wiki pattern has four central ideas:

| RAG-wiki concept | Context Graph implementation |
| --- | --- |
| Micro-wiki | `substrate/micro-wikis/context-graph/` seed schema and wiki folder |
| Operational schema | `schema.yaml` defines scope, refusals, answer policy, escalation, writeback target |
| Runtime | `RagService` handles retrieval, source ranking, answer generation, diagnostics |
| Ratchet eval | `eval/rag-eval.jsonl` seeds expected refusal/grounding behavior |

The current app still retrieves from stored chunks rather than fully compiled wiki pages. That is an honest limitation. The important design direction is visible:

```text
Current:
archive -> chunks -> embeddings -> retrieval -> cited answer -> diagnostics

RAG-wiki target:
archive/raw sources -> compiled wiki pages -> retrieval -> draft -> guideline verification -> answer/refuse -> writeback
```

## 6. High-Level Architecture

```mermaid
flowchart TD
  User["User"] --> UI["React UI"]
  UI --> App["AppService"]
  App --> Import["ImportService"]
  App --> Rag["RagService"]
  App --> Graph["GraphService"]
  Import --> Parser["Claude Parser"]
  Import --> Chunker["ChunkService"]
  Rag --> Provider["RagAiProvider"]
  Graph --> Provider
  Provider --> Gemini["Gemini API"]
  App --> Repo["ContextGraphRepository"]
  Repo --> SQLite["SQLite"]
  UI --> Tauri["Tauri/Rust Commands"]
  Tauri --> FS["Local File System"]
  Tauri --> Settings["Local Settings JSON"]
```

Main architectural choices:

- UI does not talk to SQLite directly.
- Services coordinate domain behavior.
- Repository interface hides native SQLite vs browser fallback.
- Tauri/Rust handles local file access, settings, and Gemini HTTP calls.
- Derived data such as embeddings and graph labels can be rebuilt.

## 7. Technology Stack

| Layer | Technology | Why |
| --- | --- | --- |
| Desktop shell | Tauri 2 | Small local-first desktop app with native file access |
| Frontend | React 18 | Component-based UI and fast iteration |
| Language | TypeScript | Type-safe domain models and services |
| Native backend | Rust | Tauri commands, local settings, Gemini API calls |
| Database | SQLite | Local-first persistence with no server requirement |
| Styling | Tailwind CSS | Fast, consistent utility styling |
| Graph logic | graphology, Louvain community detection, Sigma | Semantic graph calculation and rendering |
| AI provider | Gemini | Embeddings and grounded answer generation |
| Tests | Vitest, Testing Library | Service and screen-level verification |

## 8. Data Model

The app separates raw, normalized, and derived data:

| Data type | Purpose |
| --- | --- |
| `source_imports` | Original import metadata and raw content |
| `conversations` | Normalized conversation records |
| `messages` | Ordered message records |
| `chunks` | Stable retrieval units |
| `chunk_embeddings` | Rebuildable semantic vectors |
| `graph_label_cache` | Cached AI-generated community labels |
| local settings JSON | Theme, model choices, Gemini API key |

This separation matters because the app can rebuild embeddings or graph labels without losing the original archive.

## 9. Import Pipeline

```mermaid
sequenceDiagram
  participant User
  participant UI as Import Screen
  participant Tauri as Tauri/Rust
  participant Service as ImportService
  participant Repo as Repository
  participant DB as SQLite

  User->>UI: Select Claude JSON export
  UI->>Tauri: Read local file
  Tauri-->>UI: File text
  UI->>Service: Preview import
  Service->>Service: Parse and normalize
  Service-->>UI: Prepared import summary
  User->>UI: Confirm
  UI->>Service: Confirm import
  Service->>Repo: Save source, conversations, messages, chunks
  Repo->>DB: Transactional writes
  DB-->>Repo: Saved rows
  Repo-->>Service: Receipt
  Service-->>UI: Import result
```

Import is intentionally manual. The user chooses the file and confirms the preview before data is stored.

## 10. RAG Pipeline

```mermaid
flowchart LR
  Q["Question"] --> Ready["Check Gemini key and index"]
  Ready --> EmbedQ["Embed query"]
  EmbedQ --> Vector["Vector candidates"]
  Q --> Keyword["Keyword candidates"]
  Vector --> Hybrid["Hybrid ranking"]
  Keyword --> Hybrid
  Hybrid --> Rerank["Local/Gemini rerank"]
  Rerank --> Sources["Top source cards"]
  Sources --> Prompt["Grounded prompt"]
  Prompt --> Answer["Generated answer"]
  Answer --> Diagnostics["Citation/evidence diagnostics"]
```

Important behavior:

- The answer prompt is source-grounded.
- Sources are returned as user-visible cards.
- Citation quality is checked after generation.
- If the system cannot find enough indexed evidence, it can return an insufficient-context answer.
- Reranking can stay local to reduce API usage.

## 11. Graph Pipeline

```mermaid
flowchart TD
  Embeddings["Chunk embeddings"] --> ConvVec["Aggregate conversation vectors"]
  ConvVec --> Similarity["Pairwise similarity"]
  Similarity --> Neighbors["Top neighbors per conversation"]
  Neighbors --> Edges["Graph edges"]
  Edges --> Communities["Louvain communities"]
  Communities --> Layout["Deterministic radial/community layout"]
  Layout --> UI["Graph screen"]
  Communities --> Labels["Optional AI cluster labels"]
```

The graph is computed from saved embeddings. It can be rebuilt after reopening the app because embeddings are persisted locally.

## 12. Screenshots To Include

Screenshots are stored under:

```text
docs/screenshots/
```

Included files:

```text
docs/screenshots/01-import.png
docs/screenshots/02-imports.png
docs/screenshots/03-conversations.png
docs/screenshots/04-ask.png
docs/screenshots/05-graph.png
docs/screenshots/06-settings.png
```

Visual proof:

![Import preview](screenshots/01-import.png)
![Import history](screenshots/02-imports.png)
![Filtered conversation browser](screenshots/03-conversations.png)
![Ask with source evidence](screenshots/04-ask.png)
![Conversation graph](screenshots/05-graph.png)
![Settings](screenshots/06-settings.png)

## 13. Screenshot Narratives

### Import Preview

Shows that the app previews the selected archive before writing anything to local storage.

### Imports

Shows that archive data is explicitly imported by the user and stored locally.

### Conversations

Shows normalized conversations, message counts, source names, and local browsing.

### Ask

Shows the core RAG-wiki runtime direction: a grounded question, answer, source cards, and evidence/citation diagnostics.

### Graph

Shows semantic neighborhoods between conversations and cluster labels. This is useful for inspecting archive structure, not just answering one-off questions.

### Settings

Shows local Gemini configuration, answer model choice, reranker mode, and local data folder controls.

## 14. How The App Can Scale

### Current Local-First Scale

The current app is best for a single user and a personal archive:

- SQLite is simple and reliable for local data.
- Embeddings are stored locally and reused.
- Tauri avoids needing a web server.
- Manual indexing prevents surprise API usage.

### Bigger Local Archive

For larger local archives:

- use streaming JSON parsing instead of reading full files into memory;
- move embedding jobs to a background queue;
- add resumable indexing state;
- add SQLite FTS for faster keyword retrieval;
- compress or externalize raw import blobs;
- paginate graph computation or cap graph scope more aggressively.

### Multi-User / Server Deployment

For a production multi-user version:

- replace SQLite with PostgreSQL;
- use `pgvector` or a vector database for embeddings;
- run ingestion and embeddings in background workers;
- store raw files in object storage;
- add tenant isolation;
- add account/auth layer;
- separate frontend from API backend;
- add observability for retrieval quality, refusal rates, latency, and API cost.

### Rails Migration Path

If the project needs to align more closely with a Ruby on Rails course, a Rails version can keep the same domain model:

| Current part | Rails equivalent |
| --- | --- |
| Tauri/Rust commands | Rails controllers/services |
| SQLite repository | ActiveRecord models |
| React UI | Hotwire, ViewComponent, or React frontend |
| `RagService` TypeScript service | Ruby service object |
| Gemini provider wrapper | Ruby client/service object |
| Manual indexing button | ActiveJob/Sidekiq job |
| Local graph view | Rails page with Sigma/React component |
| `eval/rag-eval.jsonl` | Rake task or Minitest/RSpec eval runner |

This makes the current implementation a valid prototype and a clear blueprint for a Rails implementation.

## 15. Security And Privacy

Current privacy posture:

- imported data stays local;
- no login or sync is required;
- Gemini calls happen only after the user configures an API key and triggers RAG/AI actions;
- API keys are saved in local app settings, not committed to the repository;
- generated build folders and private exports are ignored by git.

Risks to document honestly:

- Gemini API calls send selected text to the provider;
- local SQLite database contains private archive data;
- raw imports may increase local database size;
- large imports need more stress testing.

## 16. What Is Complete

- Working desktop app.
- Local archive import.
- Local SQLite persistence.
- RAG indexing.
- Grounded Ask workflow.
- Source cards.
- Semantic search.
- Semantic conversation graph.
- Gemini settings.
- Assignment files: `idea.md`, `AGENT.md`, micro-wiki schema, eval seed.

## 17. What Is Future Work

- Compile raw archives into reviewed wiki pages.
- Add explicit guideline verification step.
- Add refusal/escalation queue.
- Add writeback UI for accepted human answers.
- Add automatic eval runner.
- Add Rails/API deployment option if required by course context.

## 18. Final Positioning

This submission should be read as a working RAG-wiki prototype, not a finished enterprise product.

Its strongest point is that it already has a real local data pipeline, real retrieval, real source cards, and a real graph view. The assignment layer explains how this foundation becomes a safer narrow-domain assistant: micro-wiki scope, operational schema, evaluation ratchet, verification gate, and writeback.
