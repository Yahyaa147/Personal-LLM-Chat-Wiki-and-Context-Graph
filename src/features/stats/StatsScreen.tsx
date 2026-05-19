import { AlertTriangle, ArrowRight, BarChart3, CheckCircle2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { MetricCard } from "../../components/MetricCard";
import { PageHeader } from "../../components/PageHeader";
import { StatusPill } from "../../components/StatusPill";
import type { AppStorage } from "../../lib/database";
import { formatDate, pluralize } from "../../lib/format";
import type { LocalDataInfo } from "../../lib/settings";
import type { ArchiveStats } from "../../lib/types";

type StatsScreenProps = {
  localDataInfo?: LocalDataInfo;
  storage: AppStorage;
  onOpenConversation: (conversationId: string) => void;
  onOpenConversations: () => void;
  onOpenFavorites: () => void;
  onOpenImports: (importId?: string) => void;
};

export function StatsScreen({
  localDataInfo,
  storage,
  onOpenConversation,
  onOpenConversations,
  onOpenFavorites,
  onOpenImports
}: StatsScreenProps) {
  const [stats, setStats] = useState<ArchiveStats | undefined>();
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    let cancelled = false;

    storage
      .getArchiveStats()
      .then((nextStats) => {
        if (!cancelled) {
          setStats(nextStats);
          setError(undefined);
        }
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "Could not load archive stats.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [storage]);

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col">
      <PageHeader eyebrow="Stats" title="Stats" description="An overview of your archive." />

      <div className="min-h-0 flex-1 overflow-auto px-8 py-6">
        <section className="max-w-6xl space-y-5">
          {error ? (
            <section className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</section>
          ) : null}

          {!stats ? (
            <section className="rounded-lg border border-line bg-white p-6 text-sm text-slate-500">Loading stats...</section>
          ) : (
            <>
              <DataQualityCallout stats={stats} onOpenImports={() => onOpenImports()} />

              <StatsSection title="Overview">
                <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
                  <MetricCard
                    label="Total Imports"
                    value={stats.overview.importCount.toLocaleString()}
                    actionLabel="View imports"
                    onClick={() => onOpenImports()}
                  />
                  <MetricCard
                    label="Total Conversations"
                    value={stats.overview.conversationCount.toLocaleString()}
                    actionLabel="Browse conversations"
                    onClick={onOpenConversations}
                  />
                  <MetricCard label="Total Messages" value={stats.overview.messageCount.toLocaleString()} />
                  <MetricCard label="Total Chunks" value={stats.overview.chunkCount.toLocaleString()} />
                  <MetricCard
                    label="Favorites"
                    value={stats.overview.favoriteConversationCount.toLocaleString()}
                    actionLabel="View favorites"
                    onClick={onOpenFavorites}
                  />
                  <MetricCard label="Database Size" value={formatBytes(localDataInfo?.databaseSizeBytes ?? 0)} />
                </div>
              </StatsSection>

              <StatsSection title="Library Composition">
                {stats.sourceBreakdown.length === 0 ? (
                  <EmptyLine>No conversations yet.</EmptyLine>
                ) : (
                  <BarList
                    rows={stats.sourceBreakdown.map((row) => ({
                      label: row.source,
                      value: row.conversationCount,
                      valueLabel: pluralize(row.conversationCount, "conversation")
                    }))}
                  />
                )}
              </StatsSection>

              <StatsSection title="Messages by Role">
                {stats.messagesByRole.length === 0 ? (
                  <EmptyLine>No messages yet.</EmptyLine>
                ) : (
                  <BarList
                    rows={stats.messagesByRole.map((row) => ({
                      label: roleLabel(row.role),
                      value: row.messageCount,
                      valueLabel: pluralize(row.messageCount, "message")
                    }))}
                  />
                )}
              </StatsSection>

              <StatsSection title="Top Conversations" description="Top conversations are ranked by message count.">
                {stats.topConversations.length === 0 ? (
                  <EmptyLine>No conversations yet.</EmptyLine>
                ) : (
                  <div className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                    {stats.topConversations.map((conversation) => (
                      <button
                        key={conversation.id}
                        type="button"
                        onClick={() => onOpenConversation(conversation.id)}
                        className="grid w-full gap-3 bg-white px-4 py-3 text-left transition hover:bg-slate-50 md:grid-cols-[1fr_110px_140px] md:items-center"
                      >
                        <span className="min-w-0 break-words text-sm font-semibold text-slate-950">
                          {conversation.title || "Untitled"}
                        </span>
                        <StatusPill>{conversation.sourceType}</StatusPill>
                        <span className="text-sm text-slate-600">
                          {pluralize(conversation.messageCount, "message")}
                          <span className="mt-1 block text-xs font-semibold text-slate-500">Open conversation</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </StatsSection>

              <StatsSection title="Recent Imports" description="Recent import rows open Import History and highlight the selected file.">
                {stats.recentImports.length === 0 ? (
                  <EmptyLine>No imports yet.</EmptyLine>
                ) : (
                  <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
                    {stats.recentImports.map((sourceImport) => (
                      <button
                        key={sourceImport.id}
                        type="button"
                        onClick={() => onOpenImports(sourceImport.id)}
                        className="grid w-full gap-3 px-4 py-3 text-left transition hover:bg-slate-50 md:grid-cols-[1fr_190px_150px_130px_110px_130px] md:items-center"
                      >
                        <span className="min-w-0 truncate text-sm font-semibold text-slate-950">{sourceImport.filename}</span>
                        <span className="text-sm text-slate-600">{formatDate(sourceImport.importedAt)}</span>
                        <span className="text-sm text-slate-600">
                          {pluralize(sourceImport.conversationCount, "conversation")}
                        </span>
                        <span className="text-sm text-slate-600">{pluralize(sourceImport.messageCount, "message")}</span>
                        <span className="text-sm text-slate-600">{pluralize(sourceImport.chunkCount, "chunk")}</span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                          Open import <ArrowRight size={13} aria-hidden="true" />
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </StatsSection>

              <StatsSection
                title="Data Quality"
                description="Data quality checks help detect empty or invalid imports before future processing."
              >
                <DataQuality stats={stats} onOpenImports={() => onOpenImports()} />
              </StatsSection>
            </>
          )}
        </section>
      </div>
    </main>
  );
}

function StatsSection({
  title,
  description,
  children
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-line bg-white p-6 shadow-soft">
      <div className="mb-4 flex items-center gap-2">
        <BarChart3 size={18} className="text-slate-500" aria-hidden="true" />
        <h2 className="text-base font-semibold text-slate-950">{title}</h2>
      </div>
      {description ? <p className="mb-4 text-sm leading-6 text-slate-600">{description}</p> : null}
      {children}
    </section>
  );
}

function BarList({ rows }: { rows: { label: string; value: number; valueLabel: string }[] }) {
  const maxValue = Math.max(...rows.map((row) => row.value), 1);

  return (
    <div className="space-y-3">
      {rows.map((row) => (
        <div key={row.label} className="grid gap-2 md:grid-cols-[160px_1fr_160px] md:items-center">
          <span className="text-sm font-medium text-slate-800">{row.label}</span>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-slate-900"
              style={{ width: `${Math.max(4, (row.value / maxValue) * 100)}%` }}
            />
          </div>
          <span className="text-sm text-slate-600 md:text-right">{row.valueLabel}</span>
        </div>
      ))}
    </div>
  );
}

function DataQualityCallout({ stats, onOpenImports }: { stats: ArchiveStats; onOpenImports: () => void }) {
  const warnings = dataQualityWarnings(stats);

  if (warnings.length === 0) {
    return null;
  }

  const totalWarnings = warnings.reduce((total, warning) => total + warning.count, 0);

  return (
    <section className="rounded-lg border border-amber-200 bg-amber-50 p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 shrink-0 text-amber-700" size={20} aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold text-amber-950">
              {pluralize(totalWarnings, "data quality warning")} detected
            </p>
            <p className="mt-1 text-sm leading-6 text-amber-800">
              Review imports before relying on this archive for later processing.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenImports}
          className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-900 transition hover:bg-amber-100"
        >
          Review imports
          <ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

function DataQuality({ stats, onOpenImports }: { stats: ArchiveStats; onOpenImports: () => void }) {
  const warnings = dataQualityWarnings(stats);

  if (warnings.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
        <CheckCircle2 size={18} aria-hidden="true" />
        No obvious data quality issues found.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {warnings.map((warning) => (
        <div
          key={warning.description}
          className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 shrink-0 text-amber-700" size={18} aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-amber-900">{warning.title}</p>
              <p className="mt-1 text-sm text-amber-800">{warning.description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenImports}
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
          >
            Review imports
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}

function dataQualityWarnings(stats: ArchiveStats): { count: number; title: string; description: string }[] {
  return [
    {
      count: stats.dataQuality.emptyConversationCount,
      title: `${pluralize(stats.dataQuality.emptyConversationCount, "empty conversation")} detected`,
      description: "Conversations with no messages."
    },
    {
      count: stats.dataQuality.emptyImportCount,
      title: `${pluralize(stats.dataQuality.emptyImportCount, "import")} produced 0 conversations`,
      description: "Imports that did not create any conversations."
    },
    {
      count: stats.dataQuality.zeroMessageImportCount,
      title: `${pluralize(stats.dataQuality.zeroMessageImportCount, "import")} has 0 messages`,
      description: "Imports whose conversations currently have no stored messages."
    },
    {
      count: stats.dataQuality.noPreviewConversationCount,
      title: `${pluralize(stats.dataQuality.noPreviewConversationCount, "conversation")} has no preview`,
      description: "Conversations without any non-empty message text."
    },
    {
      count: stats.dataQuality.untitledConversationCount,
      title: `${pluralize(stats.dataQuality.untitledConversationCount, "conversation")} missing a title`,
      description: 'Conversations displayed as "Untitled".'
    },
    {
      count: stats.dataQuality.invalidImportRecordCount,
      title: `${pluralize(stats.dataQuality.invalidImportRecordCount, "import record")} looks invalid`,
      description: "Imported rows with an unknown source or missing hash."
    }
  ].filter((warning) => warning.count > 0);
}

function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-6 text-slate-500">{children}</p>;
}

function roleLabel(role: ArchiveStats["messagesByRole"][number]["role"]): string {
  if (role === "user") {
    return "User";
  }

  if (role === "assistant") {
    return "Assistant";
  }

  return "Other";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return pluralize(bytes, "byte");
  }

  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}
