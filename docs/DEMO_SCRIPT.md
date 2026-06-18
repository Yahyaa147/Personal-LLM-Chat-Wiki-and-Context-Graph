# Demo Script

Use this as the unlisted YouTube screen-recording flow for the assignment.

Target length: 3-5 minutes.

## 1. Repository Framing

Open the repo root and show:

- `README.md`
- `idea.md`
- `AGENT.md`
- `substrate/micro-wikis/context-graph/schema.yaml`
- `eval/rag-eval.jsonl`

Suggested narration:

> This project adapts the RAG-wiki idea into a local-first archive assistant. The app already imports and indexes chat archives, and the assignment layer frames it as a narrow-domain, source-grounded micro-wiki assistant.

## 2. Start The App

Run:

```bash
npm run dev
```

Show the Tauri desktop window.

Suggested narration:

> The app is a Tauri desktop app with React, TypeScript, Rust, and local SQLite storage.

## 3. Local Archive

Open:

- Imports
- Conversations
- Search

Suggested narration:

> Imported data is stored locally. The app can browse conversations, inspect messages, and search the archive without cloud sync.

## 4. RAG Ask Flow

Open Ask.

Show:

- index status;
- a grounded question;
- answer with source cards;
- evidence/citation diagnostics if visible.

Suggested narration:

> This is the current runtime layer. It retrieves indexed archive evidence, generates an answer, and shows source cards. The RAG-wiki direction is to put a stricter verification gate after this step.

## 5. Semantic Graph

Open Graph.

Show clusters and inspector.

Suggested narration:

> The graph is computed from saved embeddings. It is not just a visual decoration; it gives a way to inspect semantic neighborhoods in the archive.

## 6. RAG-Wiki Direction

Return briefly to:

- `idea.md`
- `schema.yaml`
- `eval/rag-eval.jsonl`

Suggested narration:

> The next step is guideline-in-the-loop behavior: pass, refuse, or escalate. The schema defines the assistant's scope and red lines. The eval file is the seed of a ratchet set so future changes do not make the assistant less safe.

## 7. Closing

Suggested narration:

> The prototype does not claim to complete every RAG-wiki feature. It shows a working local-first base and a concrete path toward narrow, source-grounded, conservative question answering.
