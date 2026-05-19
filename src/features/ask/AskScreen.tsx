import { AlertTriangle, ArrowRight, BrainCircuit, Loader2, RefreshCw, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { StatusPill } from "../../components/StatusPill";
import type { AppStorage } from "../../lib/database";
import { formatDate, roleLabel } from "../../lib/format";
import type { RagAnswer, RagIndexProgress, RagIndexReceipt, RagIndexStatus, RagSource } from "../../lib/types";

type AskScreenProps = {
  storage: AppStorage;
  onOpenConversation: (conversationId: string, messageId?: string) => void;
};

export function AskScreen({ storage, onOpenConversation }: AskScreenProps) {
  const [status, setStatus] = useState<RagIndexStatus | undefined>();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<RagAnswer | undefined>();
  const [receipt, setReceipt] = useState<RagIndexReceipt | undefined>();
  const [progress, setProgress] = useState<RagIndexProgress | undefined>();
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [isIndexing, setIsIndexing] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function refreshStatus() {
    setIsLoadingStatus(true);
    setError(undefined);

    try {
      setStatus(await storage.getRagIndexStatus());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load the RAG index status.");
    } finally {
      setIsLoadingStatus(false);
    }
  }

  useEffect(() => {
    void refreshStatus();
  }, [storage]);

  async function buildIndex() {
    setIsIndexing(true);
    setError(undefined);
    setReceipt(undefined);
    setProgress(undefined);

    try {
      const nextReceipt = await storage.buildRagIndex((nextProgress) => setProgress(nextProgress));
      setReceipt(nextReceipt);
      setStatus(await storage.getRagIndexStatus());
    } catch (indexError) {
      setError(indexError instanceof Error ? indexError.message : "Could not build the RAG index.");
    } finally {
      setIsIndexing(false);
    }
  }

  async function askArchive() {
    const trimmed = question.trim();
    if (!trimmed) {
      return;
    }

    setIsAsking(true);
    setError(undefined);
    setAnswer(undefined);

    try {
      setAnswer(await storage.askArchive(trimmed));
    } catch (askError) {
      setError(askError instanceof Error ? askError.message : "Could not ask the archive.");
    } finally {
      setIsAsking(false);
    }
  }

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col">
      <PageHeader
        eyebrow="Ask"
        title="Ask Archive"
        description="Ask a question and get a grounded answer from indexed conversation chunks."
      />

      <div className="min-h-0 flex-1 overflow-auto px-8 py-6">
        <section className="max-w-5xl space-y-5">
          <section className="rounded-lg border border-line bg-white p-5 shadow-soft">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-slate-950">RAG Index</h2>
                  {status ? (
                    <StatusPill tone={status.ready ? "success" : status.hasApiKey ? "warning" : "danger"}>
                      {status.ready ? "Ready" : status.hasApiKey ? "Needs indexing" : "Needs API key"}
                    </StatusPill>
                  ) : null}
                </div>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {status
                    ? `${status.embeddedChunks.toLocaleString()} of ${status.totalChunks.toLocaleString()} chunks indexed with ${status.embeddingModel}.`
                    : "Loading index status..."}
                </p>
                {status?.lastEmbeddedAt ? (
                  <p className="mt-1 text-xs text-slate-500">Last indexed {formatDate(status.lastEmbeddedAt)}</p>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void refreshStatus()}
                  disabled={isLoadingStatus || isIndexing}
                  className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => void buildIndex()}
                  disabled={isIndexing || !status?.hasApiKey || status.totalChunks === 0}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-900 bg-slate-900 px-3 py-2 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isIndexing ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <BrainCircuit size={15} aria-hidden="true" />}
                  {isIndexing ? "Indexing..." : "Build RAG Index"}
                </button>
              </div>
            </div>

            {status && !status.hasApiKey ? (
              <div className="mt-4 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
                <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                Add a Gemini API key in Settings before building the real RAG index.
              </div>
            ) : null}
            {progress ? (
              <p className="mt-4 text-sm text-slate-600">
                Indexed {progress.embeddedChunks.toLocaleString()} chunks
                {progress.totalBatches > 0 ? ` across ${progress.currentBatch} of ${progress.totalBatches} batches` : ""}.
              </p>
            ) : null}
            {receipt ? (
              <p className="mt-4 text-sm text-emerald-700">
                Indexed {receipt.embeddedChunks.toLocaleString()} chunks. Missing: {receipt.missingChunks.toLocaleString()}.
                Stale: {receipt.staleChunks.toLocaleString()}.
              </p>
            ) : null}
          </section>

          <section className="rounded-lg border border-line bg-white p-5 shadow-soft">
            <label className="block">
              <span className="text-sm font-semibold text-slate-950">Question</span>
              <textarea
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                rows={4}
                placeholder="Ask what your archive says about a topic, decision, or idea..."
                className="mt-3 w-full resize-none rounded-lg border border-line bg-slate-50 px-3 py-3 text-sm leading-6 text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:bg-white"
              />
            </label>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">Answers are constrained to retrieved source chunks and cite source IDs.</p>
              <button
                type="button"
                onClick={() => void askArchive()}
                disabled={isAsking || !status?.ready || question.trim().length === 0}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-900 bg-slate-900 px-3 py-2 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isAsking ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Send size={15} aria-hidden="true" />}
                {isAsking ? "Asking..." : "Ask"}
              </button>
            </div>
          </section>

          {error ? <section className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</section> : null}

          {answer ? (
            <section className="rounded-lg border border-line bg-white p-5 shadow-soft">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-950">Answer</h2>
                <StatusPill tone={answer.status === "answered" ? "success" : "warning"}>{answer.status.replace("_", " ")}</StatusPill>
                <StatusPill>{answer.model}</StatusPill>
              </div>
              <p className="mt-4 whitespace-pre-wrap text-sm leading-7 text-slate-800">{answer.answer}</p>
              <AnswerEvidence answer={answer} />
              {answer.sources.length > 0 ? (
                <div className="mt-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-950">Sources</h3>
                  {answer.sources.map((source) => (
                    <SourceCard key={source.id} source={source} onOpenConversation={onOpenConversation} />
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}
        </section>
      </div>
    </main>
  );
}

function AnswerEvidence({ answer }: { answer: RagAnswer }) {
  const diagnostics = answer.diagnostics;
  const citationQuality = diagnostics.citationQuality;
  const [showClaimAudit, setShowClaimAudit] = useState(false);

  return (
    <div className="mt-5 rounded-lg border border-line bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-slate-950">Answer Evidence</h3>
        <div className="flex flex-wrap gap-2">
          <StatusPill tone={diagnostics.usageType === "provider" ? "success" : "neutral"}>
            {diagnostics.usageType === "provider" ? "Provider usage" : diagnostics.usageType === "estimated" ? "Estimated usage" : "Usage unavailable"}
          </StatusPill>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <EvidenceMetric label="Provider" value={answer.provider} detail={answer.model} />
        <EvidenceMetric
          label="Evidence"
          value={diagnostics.hasEnoughEvidence ? "Enough" : "Insufficient"}
          tone={diagnostics.hasEnoughEvidence ? "good" : "warn"}
        />
        <EvidenceMetric label="Chunks Searched" value={diagnostics.chunksSearched.toLocaleString()} />
        <EvidenceMetric label="Sources Used" value={diagnostics.sourcesReturned.toLocaleString()} />
        <EvidenceMetric label="Top Score" value={formatScore(diagnostics.topScore)} />
        <EvidenceMetric label="Tokens" value={formatTokenUsage(answer.usage)} />
      </div>

      <div className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Citation Quality</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <EvidenceMetric
            label="Citation Status"
            value={citationQuality.status}
            tone={
              citationQuality.status === "pass"
                ? "good"
                : citationQuality.status === "warning"
                  ? "warn"
                  : "bad"
            }
          />
          <EvidenceMetric label="Valid Citations" value={citationQuality.citedSourceNumbers.length.toLocaleString()} />
          <EvidenceMetric label="Invalid Citations" value={citationQuality.invalidCitations.length.toLocaleString()} />
          <EvidenceMetric label="Uncited Claims" value={citationQuality.uncitedClaimCount.toLocaleString()} />
        </div>
        <div className="mt-2 rounded-md border border-line bg-white px-3 py-2 text-sm leading-6 text-slate-700">
          {citationQuality.status === "pass" ? (
            <p>All cited source IDs map to returned source cards.</p>
          ) : (
            <ul className="space-y-1">
              {citationQuality.invalidCitations.length > 0 ? (
                <li>Invalid citations: {citationQuality.invalidCitations.join(", ")}</li>
              ) : null}
              {citationQuality.uncitedClaimCount > 0 ? (
                <li>
                  {citationQuality.uncitedClaimCount.toLocaleString()} of{" "}
                  {citationQuality.checkedSentenceCount.toLocaleString()} checked claims lack a valid citation.
                </li>
              ) : null}
              {citationQuality.uncitedSourceNumbers.length > 0 ? (
                <li>Returned but not cited: {formatSourceNumbers(citationQuality.uncitedSourceNumbers)}</li>
              ) : null}
            </ul>
          )}
        </div>
        {citationQuality.claimRows.length > 0 ? (
          <div className="mt-3">
            <button
              type="button"
              onClick={() => setShowClaimAudit((current) => !current)}
              className="inline-flex items-center gap-2 rounded-md border border-line bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              {showClaimAudit ? "Hide Claim Audit" : "Show Claim Audit"}
              <span className="text-xs font-medium text-slate-500">
                {citationQuality.claimRows.length.toLocaleString()} claims
              </span>
            </button>
            {showClaimAudit ? (
              <div className="mt-3 space-y-3">
                {citationQuality.claimRows.map((claim) => (
                  <ClaimAuditRow key={claim.id} claim={claim} />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {diagnostics.topScores.length > 0 ? (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Top Retrieval Scores</p>
          <div className="mt-2 space-y-2">
            {diagnostics.topScores.slice(0, 4).map((score) => (
              <div
                key={`${score.sourceNumber}-${score.chunkId}`}
                className="grid gap-2 rounded-md border border-line bg-white px-3 py-2 text-sm md:grid-cols-[56px_90px_1fr]"
              >
                <span className="font-semibold text-slate-950">[S{score.sourceNumber}]</span>
                <span className="text-slate-600">{formatScore(score.score)}</span>
                <span className="min-w-0 truncate text-slate-700">{score.conversationTitle}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm text-slate-600">No source chunks were strong enough to cite.</p>
      )}
    </div>
  );
}

function ClaimAuditRow({ claim }: { claim: RagAnswer["diagnostics"]["citationQuality"]["claimRows"][number] }) {
  return (
    <div className="rounded-lg border border-line bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm leading-6 text-slate-800">{claim.claimText}</p>
        <StatusPill tone={claim.status === "cited" ? "success" : claim.status === "invalid" ? "danger" : "warning"}>
          {claim.status}
        </StatusPill>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {claim.validSourceNumbers.length > 0 ? (
          <span className="text-xs font-medium text-slate-600">Cited {formatSourceNumbers(claim.validSourceNumbers)}</span>
        ) : null}
        {claim.invalidCitations.length > 0 ? (
          <span className="text-xs font-medium text-red-700">Invalid {claim.invalidCitations.join(", ")}</span>
        ) : null}
        {claim.status === "uncited" ? <span className="text-xs font-medium text-amber-700">No valid citation</span> : null}
      </div>
      {claim.sourceSnippets.length > 0 ? (
        <div className="mt-3 space-y-2">
          {claim.sourceSnippets.map((source) => (
            <div
              key={`${claim.id}-${source.sourceNumber}`}
              className="rounded-md border border-line bg-slate-50 px-3 py-2 text-sm leading-6 text-slate-700"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  [S{source.sourceNumber}] {source.conversationTitle}
                </span>
                <span className="text-xs text-slate-500">{Math.round(source.overlapScore * 100)}% term overlap</span>
              </div>
              <p className="mt-1">{source.snippet}</p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function EvidenceMetric({
  label,
  value,
  detail,
  tone = "neutral"
}: {
  label: string;
  value: string;
  detail?: string;
  tone?: "neutral" | "good" | "warn" | "bad";
}) {
  return (
    <div className="rounded-lg border border-line bg-white p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p
        className={
          tone === "good"
            ? "mt-1 text-lg font-semibold text-emerald-700"
            : tone === "warn"
              ? "mt-1 text-lg font-semibold text-amber-700"
              : tone === "bad"
                ? "mt-1 text-lg font-semibold text-red-700"
                : "mt-1 text-lg font-semibold text-slate-950"
        }
      >
        {value}
      </p>
      {detail ? <p className="mt-1 truncate text-xs text-slate-500">{detail}</p> : null}
    </div>
  );
}

function SourceCard({
  source,
  onOpenConversation
}: {
  source: RagSource;
  onOpenConversation: (conversationId: string, messageId?: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpenConversation(source.conversationId, source.messageId)}
      className="w-full rounded-lg border border-line bg-slate-50 p-4 text-left transition hover:border-slate-300 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-500">S{source.sourceNumber}</p>
          <h3 className="mt-1 break-words text-sm font-semibold text-slate-950">{source.conversationTitle}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill>{roleLabel(source.role)}</StatusPill>
          <StatusPill>{Math.round(source.score * 100)}% match</StatusPill>
          {source.date ? <span className="text-xs text-slate-500">{formatDate(source.date)}</span> : null}
        </div>
      </div>
      <p className="mt-3 text-sm leading-6 text-slate-700">{source.snippet}</p>
      <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
        Open source <ArrowRight size={13} aria-hidden="true" />
      </span>
    </button>
  );
}

function formatScore(score?: number): string {
  if (score === undefined) {
    return "None";
  }

  return `${Math.round(score * 100)}%`;
}

function formatTokenUsage(usage?: RagAnswer["usage"]): string {
  if (!usage) {
    return "Unavailable";
  }

  if (usage.totalTokens !== undefined) {
    return usage.totalTokens.toLocaleString();
  }

  const total = (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
  return total > 0 ? total.toLocaleString() : "Unavailable";
}

function formatSourceNumbers(sourceNumbers: number[]): string {
  return sourceNumbers.map((sourceNumber) => `[S${sourceNumber}]`).join(", ");
}
