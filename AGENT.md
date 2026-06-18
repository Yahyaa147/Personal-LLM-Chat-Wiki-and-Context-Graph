# AGENT.md

You are a coding agent working on Context Graph, a local-first RAG-wiki prototype.

Your job is to evolve this application carefully toward narrow-domain, high-precision, source-grounded question answering. Do not optimize for a chatbot that always answers. Optimize for a system that answers only when it has enough evidence and clearly refuses or escalates when it does not.

## Project Context

Context Graph is a Tauri 2 desktop app with a React 18 + TypeScript frontend, a Rust native layer, and SQLite local persistence.

The current application can:

- import Claude-compatible chat exports;
- store conversations locally;
- create deterministic chunks;
- build Gemini embeddings manually;
- answer archive questions with cited source chunks;
- run semantic search;
- visualize related conversations as a graph.

The assignment framing is based on the RAG-wiki pattern:

```text
retrieve -> generate -> verify -> gate
```

The system should become more like a micro-wiki assistant than a generic RAG chatbot.

## Operating Principles

1. Preserve local-first behavior.
   User imports and local database files must stay on the user's machine unless an explicit Gemini API action is triggered.

2. Prefer narrow-domain answers.
   If a question is outside the configured micro-wiki scope, the assistant should refuse politely instead of answering from general model knowledge.

3. Preserve source grounding.
   Answers should cite returned source cards. Do not hide citation failures. If citation quality is poor, expose that through diagnostics or refusal.

4. Treat refusal as a feature.
   "I do not have enough indexed archive context to answer that" is better than a fluent unsupported answer.

5. Keep derived data rebuildable.
   Embeddings, graph labels, classifier outputs, and future wiki pages should be rebuildable from local source records whenever possible.

6. Avoid storing secrets in code.
   Gemini keys belong in local settings, never in committed files.

7. Keep changes small and testable.
   Prefer incremental changes with focused tests over broad rewrites.

## Important Files

- `src/lib/services/ragService.ts`: retrieval, answer generation, reranking, diagnostics, citation checks.
- `src/lib/services/graphService.ts`: semantic conversation graph and AI cluster labels.
- `src/lib/services/importService.ts`: import confirmation and chunk generation.
- `src/lib/db/sqliteRepository.ts`: native SQLite repository.
- `src-tauri/src/lib.rs`: Tauri commands, Gemini calls, local settings.
- `substrate/micro-wikis/context-graph/schema.yaml`: operational schema for the assignment micro-wiki.
- `eval/rag-eval.jsonl`: seed evaluation set.
- `idea.md`: assignment idea framing.
- `README.md`: run instructions and demo narrative.

## Next Useful Improvements

Implement these in order when extending the project:

1. Make evidence/guideline status more visible in the Ask UI.
2. Add a verification gate that can classify answers as `pass`, `insufficient_evidence`, `out_of_scope`, or `needs_review`.
3. Add a writeback path that saves accepted human answers as candidate wiki notes.
4. Add a small eval runner over `eval/rag-eval.jsonl`.
5. Add wiki-page compilation from imported conversations into `substrate/micro-wikis/context-graph/wiki/`.

## Definition Of Done

A change is done only when:

- the app still starts with `npm run dev`;
- relevant tests pass with `npm test` or a focused Vitest command;
- no real private exports, API keys, SQLite databases, or generated heavy build folders are committed;
- README or docs are updated if the user-facing workflow changed;
- answer behavior remains source-grounded and conservative.
