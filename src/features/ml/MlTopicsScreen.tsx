import { BrainCircuit, DatabaseZap, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { MetricCard } from "../../components/MetricCard";
import { PageHeader } from "../../components/PageHeader";
import { StatusPill } from "../../components/StatusPill";
import type { AppStorage } from "../../lib/database";
import { formatDate, pluralize } from "../../lib/format";
import type { MlTopicSnapshot } from "../../lib/types";

type MlTopicsScreenProps = {
  storage: AppStorage;
  onOpenConversation: (conversationId: string) => void;
};

export function MlTopicsScreen({ storage, onOpenConversation }: MlTopicsScreenProps) {
  const [snapshot, setSnapshot] = useState<MlTopicSnapshot | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedLabel, setSelectedLabel] = useState("all");
  const [minimumConfidence, setMinimumConfidence] = useState(0);
  const [sortMode, setSortMode] = useState<"confidence" | "topic" | "title">("confidence");

  const coverage = useMemo(() => {
    if (!snapshot || snapshot.totalConversationCount === 0) {
      return 0;
    }

    return snapshot.predictedConversationCount / snapshot.totalConversationCount;
  }, [snapshot]);

  const filteredPredictions = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const predictions = snapshot?.predictions ?? [];

    return predictions
      .filter((prediction) => {
        const matchesLabel = selectedLabel === "all" || prediction.predictedLabel === selectedLabel;
        const matchesConfidence = prediction.confidence >= minimumConfidence;
        const matchesQuery =
          !normalizedQuery ||
          prediction.title.toLowerCase().includes(normalizedQuery) ||
          labelText(prediction.predictedLabel).toLowerCase().includes(normalizedQuery);

        return matchesLabel && matchesConfidence && matchesQuery;
      })
      .sort((left, right) => {
        if (sortMode === "topic") {
          return (
            left.predictedLabel.localeCompare(right.predictedLabel) ||
            right.confidence - left.confidence ||
            left.title.localeCompare(right.title)
          );
        }

        if (sortMode === "title") {
          return left.title.localeCompare(right.title) || right.confidence - left.confidence;
        }

        return right.confidence - left.confidence || left.title.localeCompare(right.title);
      });
  }, [minimumConfidence, query, selectedLabel, snapshot?.predictions, sortMode]);

  const lowConfidenceCount = useMemo(
    () => (snapshot?.predictions ?? []).filter((prediction) => prediction.confidence < 0.3).length,
    [snapshot?.predictions]
  );

  async function refresh() {
    setIsRefreshing(true);
    try {
      const nextSnapshot = await storage.getMlTopicSnapshot();
      setSnapshot(nextSnapshot);
      setError(undefined);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load ML topics.");
    } finally {
      setIsRefreshing(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [storage]);

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col">
      <PageHeader
        eyebrow="Local ML"
        title="ML Topics"
        description="Conversation topics predicted by the local TF-IDF and Logistic Regression classifier."
        actions={
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={isRefreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw size={17} className={isRefreshing ? "animate-spin" : undefined} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      <div className="min-h-0 flex-1 overflow-auto px-8 py-6">
        <section className="max-w-6xl space-y-5">
          {error ? (
            <section className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</section>
          ) : null}

          {!snapshot ? (
            <section className="rounded-lg border border-line bg-white p-6 text-sm text-slate-500">Loading ML topics...</section>
          ) : snapshot.predictions.length === 0 ? (
            <EmptyMlState />
          ) : (
            <>
              <section className="grid gap-3 md:grid-cols-4">
                <MetricCard label="Predicted" value={snapshot.predictedConversationCount.toLocaleString()} />
                <MetricCard label="Archive Conversations" value={snapshot.totalConversationCount.toLocaleString()} />
                <MetricCard label="Coverage" value={`${Math.round(coverage * 100)}%`} />
                <MetricCard label="Low Confidence" value={lowConfidenceCount.toLocaleString()} />
              </section>

              <section className="rounded-lg border border-line bg-white p-6 shadow-soft">
                <div className="mb-4 flex items-center gap-2">
                  <BrainCircuit size={18} className="text-slate-500" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-slate-950">Model Run</h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  <StatusPill>{snapshot.modelName ?? "topic_classifier"}</StatusPill>
                  <StatusPill>Last synced {formatDate(snapshot.lastPredictedAt)}</StatusPill>
                  <StatusPill>{pluralize(snapshot.predictedConversationCount, "prediction")}</StatusPill>
                </div>
              </section>

              <section className="rounded-lg border border-line bg-white p-6 shadow-soft">
                <div className="mb-4 flex items-center gap-2">
                  <DatabaseZap size={18} className="text-slate-500" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-slate-950">Topic Distribution</h2>
                </div>
                <TopicBars rows={snapshot.labelCounts} />
              </section>

              <section className="rounded-lg border border-line bg-white p-6 shadow-soft">
                <div className="mb-4 flex items-center gap-2">
                  <Search size={18} className="text-slate-500" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-slate-950">ML Search</h2>
                </div>

                <div className="grid gap-3 lg:grid-cols-[1fr_210px_190px_180px]">
                  <label className="flex items-center gap-2 rounded-lg border border-line bg-slate-50 px-3 py-2.5 focus-within:border-slate-400 focus-within:bg-white">
                    <Search size={17} className="shrink-0 text-slate-500" aria-hidden="true" />
                    <span className="sr-only">Search predicted conversations</span>
                    <input
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Search title or topic"
                      className="min-w-0 flex-1 bg-transparent text-sm text-slate-950 outline-none placeholder:text-slate-400"
                    />
                  </label>

                  <label className="min-w-0">
                    <span className="sr-only">Filter by predicted topic</span>
                    <select
                      value={selectedLabel}
                      onChange={(event) => setSelectedLabel(event.target.value)}
                      className="h-full w-full rounded-lg border border-line bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-slate-400"
                    >
                      <option value="all">All topics</option>
                      {snapshot.labelCounts.map((row) => (
                        <option key={row.label} value={row.label}>
                          {labelText(row.label)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="min-w-0">
                    <span className="sr-only">Sort predictions</span>
                    <select
                      value={sortMode}
                      onChange={(event) => setSortMode(event.target.value as "confidence" | "topic" | "title")}
                      className="h-full w-full rounded-lg border border-line bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-slate-400"
                    >
                      <option value="confidence">Sort by confidence</option>
                      <option value="topic">Sort by topic</option>
                      <option value="title">Sort by title</option>
                    </select>
                  </label>

                  <label className="rounded-lg border border-line bg-white px-3 py-2">
                    <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <SlidersHorizontal size={14} aria-hidden="true" />
                      {Math.round(minimumConfidence * 100)}% min
                    </span>
                    <input
                      type="range"
                      min="0"
                      max="0.6"
                      step="0.05"
                      value={minimumConfidence}
                      onChange={(event) => setMinimumConfidence(Number(event.target.value))}
                      className="mt-2 w-full accent-slate-900"
                    />
                  </label>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-600">
                  <StatusPill>{pluralize(filteredPredictions.length, "match")}</StatusPill>
                  <StatusPill>{selectedLabel === "all" ? "All topics" : labelText(selectedLabel)}</StatusPill>
                  <StatusPill>{Math.round(minimumConfidence * 100)}% minimum confidence</StatusPill>
                </div>
              </section>

              <section className="rounded-lg border border-line bg-white p-6 shadow-soft">
                <div className="mb-4 flex items-center gap-2">
                  <BrainCircuit size={18} className="text-slate-500" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-slate-950">Predicted Conversations</h2>
                </div>
                {filteredPredictions.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-sm leading-6 text-slate-500">
                    No ML predictions match the active search filters.
                  </div>
                ) : (
                  <div className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                    {filteredPredictions.map((prediction) => (
                      <button
                        key={prediction.conversationId}
                        type="button"
                        onClick={() => onOpenConversation(prediction.conversationId)}
                        className="grid w-full gap-3 bg-white px-4 py-3 text-left transition hover:bg-slate-50 md:grid-cols-[1fr_180px_130px] md:items-center"
                      >
                        <span className="min-w-0 break-words text-sm font-semibold text-slate-950">
                          {prediction.title}
                        </span>
                        <StatusPill>{labelText(prediction.predictedLabel)}</StatusPill>
                        <span className="text-sm text-slate-600">
                          {Math.round(prediction.confidence * 100)}%
                          <span className="mt-1 block text-xs font-semibold text-slate-500">Open conversation</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </section>
      </div>
    </main>
  );
}

function EmptyMlState() {
  return (
    <section className="rounded-lg border border-line bg-white p-6 shadow-soft">
      <div className="flex items-start gap-3">
        <BrainCircuit size={20} className="mt-0.5 shrink-0 text-slate-500" aria-hidden="true" />
        <div>
          <h2 className="text-base font-semibold text-slate-950">No synced ML predictions yet</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
            Train the local scikit-learn classifier, then run prediction with database sync. The app will show the
            predicted topics here after refresh.
          </p>
          <pre className="mt-4 overflow-auto rounded-lg border border-line bg-slate-950 p-4 text-xs leading-5 text-slate-100">
{`python ml\\topic_classifier.py train --data ml\\conversation_labels_starter.csv --model ml\\model\\topic_classifier.joblib
python ml\\topic_classifier.py predict --model ml\\model\\topic_classifier.joblib --db "C:\\Users\\Johan\\AppData\\Roaming\\com.contextgraph.mvp\\context_graph.sqlite" --out ml\\predictions.csv --sync-db`}
          </pre>
        </div>
      </div>
    </section>
  );
}

function TopicBars({
  rows
}: {
  rows: MlTopicSnapshot["labelCounts"];
}) {
  const maxValue = Math.max(...rows.map((row) => row.count), 1);

  return (
    <div className="space-y-3">
      {rows.map((row) => (
        <div key={row.label} className="grid gap-2 md:grid-cols-[180px_1fr_180px] md:items-center">
          <span className="text-sm font-medium text-slate-800">{labelText(row.label)}</span>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-slate-900"
              style={{ width: `${Math.max(4, (row.count / maxValue) * 100)}%` }}
            />
          </div>
          <span className="text-sm text-slate-600 md:text-right">
            {pluralize(row.count, "conversation")} - {Math.round(row.averageConfidence * 100)}%
          </span>
        </div>
      ))}
    </div>
  );
}

function labelText(label: string): string {
  return label
    .split("_")
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join(" ");
}
