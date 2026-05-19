import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { PageHeader } from "../../components/PageHeader";
import { StatusPill } from "../../components/StatusPill";
import type { AppStorage } from "../../lib/database";
import { formatDate, roleLabel } from "../../lib/format";
import type { SearchResult, SemanticSearchResult } from "../../lib/types";
import { HighlightedText } from "./highlightText";

type SearchScreenProps = {
  storage: AppStorage;
  onOpenConversation: (conversationId: string, messageId?: string) => void;
};

export function SearchScreen({ storage, onOpenConversation }: SearchScreenProps) {
  const [mode, setMode] = useState<"keyword" | "semantic">("keyword");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [semanticResults, setSemanticResults] = useState<SemanticSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const trimmedQuery = query.trim();

  useEffect(() => {
    let cancelled = false;

    if (!trimmedQuery) {
      setResults([]);
      setSemanticResults([]);
      setIsSearching(false);
      setError(undefined);
      return;
    }

    setIsSearching(true);
    setError(undefined);
    const timer = window.setTimeout(() => {
      const search = mode === "keyword" ? storage.searchMessages(trimmedQuery) : storage.semanticSearch(trimmedQuery);

      search
        .then((nextResults) => {
          if (!cancelled) {
            if (mode === "keyword") {
              setResults(nextResults as SearchResult[]);
              setSemanticResults([]);
            } else {
              setSemanticResults(nextResults as SemanticSearchResult[]);
              setResults([]);
            }
          }
        })
        .catch((searchError) => {
          if (!cancelled) {
            setError(searchError instanceof Error ? searchError.message : "Search failed.");
            setResults([]);
            setSemanticResults([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setIsSearching(false);
          }
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, trimmedQuery, storage]);

  const resultCount = mode === "keyword" ? results.length : semanticResults.length;

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col">
      <PageHeader
        eyebrow="Search"
        title="Message Search"
        description="Keyword search across imported conversations. Click a result to return to its original context."
      />

      <div className="min-h-0 flex-1 overflow-auto px-8 py-6">
        <section className="max-w-5xl space-y-5">
          <div className="rounded-lg border border-line bg-white p-4 shadow-soft">
            <div className="mb-3 inline-flex rounded-lg border border-line bg-slate-50 p-1">
              {[
                { key: "keyword", label: "Keyword" },
                { key: "semantic", label: "Semantic" }
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setMode(item.key as "keyword" | "semantic")}
                  className={clsx(
                    "rounded-md px-3 py-1.5 text-sm font-semibold transition",
                    mode === item.key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-white"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-3 rounded-lg border border-line bg-slate-50 px-3 py-2.5 focus-within:border-slate-400 focus-within:bg-white">
              <Search size={18} className="shrink-0 text-slate-500" aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search messages"
                className="min-w-0 flex-1 bg-transparent text-sm text-slate-950 outline-none placeholder:text-slate-400"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              {trimmedQuery
                ? isSearching
                  ? "Searching..."
                  : `${resultCount.toLocaleString()} result${resultCount === 1 ? "" : "s"}`
                : mode === "keyword"
                  ? "Enter a keyword to search imported messages."
                  : "Enter a question or phrase to search by meaning across indexed chunks."}
            </p>
          </div>

          {error ? <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div> : null}

          <div className="space-y-3">
            {mode === "keyword" ? results.map((result) => (
              <button
                key={`${result.conversationId}-${result.messageId}-${result.matchedField}`}
                type="button"
                onClick={() => onOpenConversation(result.conversationId, result.messageId)}
                className="w-full cursor-pointer rounded-lg border border-line bg-white p-4 text-left shadow-sm transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="break-words text-sm font-semibold text-slate-950">
                    <HighlightedText text={result.conversationTitle} query={trimmedQuery} />
                  </h2>
                  <div className="flex items-center gap-2">
                    <StatusPill>{roleLabel(result.role)}</StatusPill>
                    <span className="text-xs text-slate-500">{formatDate(result.date)}</span>
                  </div>
                </div>
                <p className="mt-3 text-sm leading-6 text-slate-700">
                  <HighlightedText text={result.snippet} query={trimmedQuery} />
                </p>
                <div className="mt-3 flex items-center justify-between gap-3 text-xs font-semibold text-slate-500">
                  <span>{result.matchedField === "title" ? "Matched title" : "Matched message"}</span>
                  <span>Open conversation</span>
                </div>
              </button>
            )) : semanticResults.map((result) => (
              <button
                key={result.chunkId}
                type="button"
                onClick={() => onOpenConversation(result.conversationId, result.messageId)}
                className="w-full cursor-pointer rounded-lg border border-line bg-white p-4 text-left shadow-sm transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="break-words text-sm font-semibold text-slate-950">{result.conversationTitle}</h2>
                  <div className="flex items-center gap-2">
                    <StatusPill>{roleLabel(result.role)}</StatusPill>
                    <StatusPill>{formatScore(result.score)} match</StatusPill>
                    <span className="text-xs text-slate-500">{formatDate(result.date)}</span>
                  </div>
                </div>
                <p className="mt-3 text-sm leading-6 text-slate-700">{result.snippet}</p>
                <div className="mt-3 flex flex-wrap gap-2 text-xs font-medium text-slate-600">
                  <span>Vector {formatScore(result.vectorScore)}</span>
                  <span>Keyword {formatScore(result.keywordScore)}</span>
                  <span>Rerank {formatScore(result.rerankScore)}</span>
                  {result.exactMatch ? <span>Exact match</span> : null}
                  {result.titleMatch ? <span>Title match</span> : null}
                </div>
                <div className="mt-3 flex items-center justify-between gap-3 text-xs font-semibold text-slate-500">
                  <span>Matched indexed chunk</span>
                  <span>Open conversation</span>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}

function formatScore(score?: number): string {
  return score === undefined ? "0%" : `${Math.round(score * 100)}%`;
}
