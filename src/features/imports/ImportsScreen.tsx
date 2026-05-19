import { AlertTriangle, ArrowRight, History, Loader2, Trash2 } from "lucide-react";
import clsx from "clsx";
import { useEffect, useState, type KeyboardEvent, type MouseEvent } from "react";
import { PageHeader } from "../../components/PageHeader";
import { StatusPill } from "../../components/StatusPill";
import { formatDate, pluralize } from "../../lib/format";
import type { ImportSummary } from "../../lib/types";

type ImportsScreenProps = {
  imports: ImportSummary[];
  highlightImportId?: string;
  highlightImportRequestId?: number;
  onDeleteImport: (importSummary: ImportSummary) => Promise<void>;
  onHighlightedImportHandled?: () => void;
  onOpenImport: (importSummary: ImportSummary) => void | Promise<void>;
};

export function ImportsScreen({
  imports,
  highlightImportId,
  highlightImportRequestId,
  onDeleteImport,
  onHighlightedImportHandled,
  onOpenImport
}: ImportsScreenProps) {
  const [deletingImportId, setDeletingImportId] = useState<string | undefined>();
  const [deleteError, setDeleteError] = useState<string | undefined>();
  const [highlightedImportId, setHighlightedImportId] = useState<string | undefined>();

  useEffect(() => {
    if (!highlightImportId || highlightImportRequestId === undefined) {
      return;
    }

    const element = Array.from(document.querySelectorAll<HTMLElement>("[data-import-id]")).find(
      (node) => node.dataset.importId === highlightImportId
    );

    if (!element) {
      onHighlightedImportHandled?.();
      return;
    }

    element.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedImportId(undefined);

    const highlightTimer = window.setTimeout(() => {
      setHighlightedImportId(highlightImportId);
    }, 0);
    const clearTimer = window.setTimeout(() => {
      setHighlightedImportId((current) => (current === highlightImportId ? undefined : current));
    }, 1500);

    onHighlightedImportHandled?.();

    return () => {
      window.clearTimeout(highlightTimer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightImportId, highlightImportRequestId, imports, onHighlightedImportHandled]);

  async function handleDeleteImport(importSummary: ImportSummary, event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();

    const confirmed = window.confirm(
      `Delete this import? This will remove ${importSummary.conversationCount.toLocaleString()} conversations and ${importSummary.messageCount.toLocaleString()} messages. This action cannot be undone.`
    );

    if (!confirmed) {
      return;
    }

    setDeletingImportId(importSummary.id);
    setDeleteError(undefined);

    try {
      await onDeleteImport(importSummary);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The import could not be deleted.";
      setDeleteError(message);
    } finally {
      setDeletingImportId(undefined);
    }
  }

  function handleOpenImportWithKeyboard(importSummary: ImportSummary, event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      void onOpenImport(importSummary);
    }
  }

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col">
      <PageHeader
        eyebrow="Imports"
        title="Import History"
        description="Review completed local imports and open the conversations created from each file."
      />

      <div className="min-h-0 flex-1 overflow-auto px-8 py-6">
        <section className="max-w-6xl space-y-5">
          {deleteError ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 shrink-0 text-red-600" size={18} aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-red-800">Delete failed</p>
                  <p className="mt-1 text-sm leading-6 text-red-700">{deleteError}</p>
                </div>
              </div>
            </div>
          ) : null}

          {imports.length === 0 ? (
            <div className="flex min-h-[320px] items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white p-8">
              <div className="max-w-md text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                  <History size={24} aria-hidden="true" />
                </div>
                <h2 className="mt-5 text-lg font-semibold text-slate-950">No completed imports yet</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Successfully imported Claude files will appear here with their current conversation, message, and chunk totals.
                </p>
              </div>
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-line bg-white shadow-soft">
              <div className="hidden grid-cols-[minmax(220px,1.7fr)_120px_190px_140px_140px_120px_110px] gap-4 border-b border-line bg-slate-50 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 lg:grid">
                <span>File Name</span>
                <span>Source</span>
                <span>Imported At</span>
                <span>Conversations</span>
                <span>Messages</span>
                <span>Chunks</span>
                <span>Actions</span>
              </div>

              <div className="divide-y divide-line">
                {imports.map((importSummary) => (
                  <div
                    key={importSummary.id}
                    data-import-id={importSummary.id}
                    onClick={() => onOpenImport(importSummary)}
                    onKeyDown={(event) => handleOpenImportWithKeyboard(importSummary, event)}
                    role="button"
                    tabIndex={0}
                    className={clsx(
                      "grid cursor-pointer gap-4 px-5 py-4 text-left transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-inset lg:grid-cols-[minmax(220px,1.7fr)_120px_190px_140px_140px_120px_110px] lg:items-center",
                      highlightedImportId === importSummary.id && "bg-amber-50"
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold text-slate-950">{importSummary.filename}</p>
                        <ArrowRight size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
                      </div>
                      <p className="mt-1 text-xs text-slate-500 lg:hidden">Imported {formatDate(importSummary.importedAt)}</p>
                    </div>

                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-slate-500 lg:hidden">Source</p>
                      <div className="mt-1 lg:mt-0">
                        <StatusPill>{importSummary.source}</StatusPill>
                      </div>
                    </div>

                    <div className="hidden text-sm text-slate-700 lg:block">{formatDate(importSummary.importedAt)}</div>

                    <ImportCount label="Conversations" count={importSummary.conversationCount} singular="conversation" />
                    <ImportCount label="Messages" count={importSummary.messageCount} singular="message" />
                    <ImportCount label="Chunks" count={importSummary.chunkCount} singular="chunk" />
                    <div className="flex flex-wrap items-center justify-between gap-3 lg:justify-start">
                      <button
                        type="button"
                        onClick={(event) => void handleDeleteImport(importSummary, event)}
                        disabled={deletingImportId === importSummary.id}
                        className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {deletingImportId === importSummary.id ? (
                          <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 size={14} aria-hidden="true" />
                        )}
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function ImportCount({
  label,
  count,
  singular
}: {
  label: string;
  count: number;
  singular: string;
}) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500 lg:hidden">{label}</p>
      <p className="mt-1 text-sm text-slate-700 lg:mt-0">{pluralize(count, singular)}</p>
    </div>
  );
}
