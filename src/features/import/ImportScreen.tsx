import { AlertTriangle, ArrowRight, CheckCircle2, FileJson, Loader2, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { StatusPill } from "../../components/StatusPill";
import { createDemoArchiveFile } from "../../lib/demo/demoArchive";
import { pickJsonFile, type PickedJsonFile } from "../../lib/filePicker";
import { formatDate, pluralize } from "../../lib/format";
import type { ImportPreview, ImportReceipt, ImportSummary, PreparedImport } from "../../lib/types";

type ImportScreenProps = {
  onPreview: (file: PickedJsonFile) => Promise<PreparedImport>;
  onImport: (preparedImport: PreparedImport) => Promise<ImportReceipt>;
  onLookupImport: (importId: string) => Promise<ImportSummary | undefined>;
  onOpenAskArchive: () => void;
  onViewImportHistory: (importId?: string) => void;
};

type ImportState = {
  file?: PickedJsonFile;
  preparedImport?: PreparedImport;
  preview?: ImportPreview;
  error?: string;
  receipt?: ImportReceipt;
  duplicateImport?: ImportSummary;
  isDemoArchive?: boolean;
};

export function ImportScreen({ onLookupImport, onPreview, onImport, onOpenAskArchive, onViewImportHistory }: ImportScreenProps) {
  const [state, setState] = useState<ImportState>({});
  const [isPicking, setIsPicking] = useState(false);
  const [isLoadingDemo, setIsLoadingDemo] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  const canImport = Boolean(state.preparedImport && !isPicking && !isLoadingDemo && !isImporting);
  const isBusy = isPicking || isLoadingDemo || isImporting;

  async function previewPickedFile(file: PickedJsonFile, isDemoArchive: boolean) {
    const preparedImport = await onPreview(file);
    setState({
      file,
      preparedImport,
      preview: preparedImport.preview,
      isDemoArchive
    });
  }

  async function handlePickFile() {
    setIsPicking(true);
    setState({});

    try {
      const file = await pickJsonFile();
      if (!file) {
        return;
      }

      await previewPickedFile(file, false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not read the selected file.";
      setState({ error: message });
    } finally {
      setIsPicking(false);
    }
  }

  async function handleLoadDemoArchive() {
    setIsLoadingDemo(true);
    setState({});

    try {
      await previewPickedFile(createDemoArchiveFile(), true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load the demo archive.";
      setState({ error: message });
    } finally {
      setIsLoadingDemo(false);
    }
  }

  async function handleConfirmImport() {
    if (!state.preparedImport) {
      return;
    }

    setIsImporting(true);

    try {
      const receipt = await onImport(state.preparedImport);
      const duplicateImport = receipt.duplicateSourceId
        ? await onLookupImport(receipt.duplicateSourceId)
        : undefined;
      setState((current) => ({ ...current, receipt, duplicateImport, error: undefined }));
    } catch (error) {
      const detail = error instanceof Error ? error.message : "The database rejected the import.";
      const message = detail.startsWith("Database write failed")
        ? detail
        : `Database write failed. The import could not be saved. ${detail}`;
      setState((current) => ({ ...current, error: message }));
    } finally {
      setIsImporting(false);
    }
  }

  const fileMeta = useMemo(() => {
    if (!state.file) {
      return undefined;
    }

    return state.file.path ? `${state.file.filename} · ${state.file.path}` : state.file.filename;
  }, [state.file]);

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col">
      <PageHeader
        eyebrow="Import"
        title="Claude Export"
        description="Preview the JSON structure before writing conversations to the local database."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleLoadDemoArchive()}
              disabled={isBusy}
              className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoadingDemo ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <FileJson size={17} aria-hidden="true" />}
              Load Demo Archive
            </button>
            <button
              type="button"
              onClick={() => void handlePickFile()}
              disabled={isBusy}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isPicking ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <Upload size={17} aria-hidden="true" />}
              Select JSON
            </button>
          </div>
        }
      />

      <div className="min-h-0 flex-1 overflow-auto px-8 py-6">
        <section className="max-w-5xl space-y-5">
          {state.error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 shrink-0 text-red-600" size={18} aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-red-800">Import error</p>
                  <p className="mt-1 text-sm leading-6 text-red-700">{state.error}</p>
                </div>
              </div>
            </div>
          ) : null}

          {state.receipt ? (
            <div className={`rounded-lg border p-4 ${state.receipt.duplicateSourceId ? "border-amber-200 bg-amber-50" : "border-emerald-200 bg-emerald-50"}`}>
              <div className="flex items-start gap-3">
                {state.receipt.duplicateSourceId ? (
                  <AlertTriangle className="mt-0.5 shrink-0 text-amber-700" size={18} aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-700" size={18} aria-hidden="true" />
                )}
                <div>
                  <p className={`text-sm font-semibold ${state.receipt.duplicateSourceId ? "text-amber-900" : "text-emerald-900"}`}>
                    {state.receipt.duplicateSourceId ? "Duplicate import skipped" : "Import complete"}
                  </p>
                  <p className={`mt-1 text-sm leading-6 ${state.receipt.duplicateSourceId ? "text-amber-800" : "text-emerald-800"}`}>
                    {state.receipt.duplicateSourceId
                      ? `This file was already imported${state.duplicateImport ? ` on ${formatDate(state.duplicateImport.importedAt)}` : ""}. Skipped ${pluralize(state.receipt.skippedConversationCount, "conversation")} and ${pluralize(state.receipt.skippedMessageCount, "message")}. View it in Import History.`
                      : `${state.receipt.replacedIncompleteDuplicate ? "Replaced an incomplete previous import. " : ""}Saved ${pluralize(state.receipt.conversationCount, "conversation")}, ${pluralize(state.receipt.messageCount, "message")}, and ${pluralize(state.receipt.chunkCount, "chunk")}.${state.receipt.skippedConversationCount > 0 ? ` Skipped ${pluralize(state.receipt.skippedConversationCount, "conversation")} that could not be imported.` : ""}`}
                  </p>
                  {!state.receipt.duplicateSourceId && state.receipt.skippedConversationReasons?.length ? (
                    <ul className="mt-2 space-y-1 text-sm leading-6 text-emerald-800">
                      {state.receipt.skippedConversationReasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  ) : null}
                  {state.receipt.duplicateSourceId ? (
                    <button
                      type="button"
                      onClick={() => onViewImportHistory(state.duplicateImport?.id ?? state.receipt?.duplicateSourceId)}
                      className="mt-3 inline-flex items-center rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
                    >
                      View Import History
                    </button>
                  ) : null}
                  {!state.receipt.duplicateSourceId ? (
                    <button
                      type="button"
                      onClick={onOpenAskArchive}
                      className="mt-3 inline-flex items-center gap-2 rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-100"
                    >
                      Open Ask Archive <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {!state.preview ? (
            <EmptyImportState
              isLoadingDemo={isLoadingDemo}
              isPicking={isPicking}
              onLoadDemoArchive={handleLoadDemoArchive}
              onPickFile={handlePickFile}
            />
          ) : (
            <div className="space-y-5">
              <div className="rounded-lg border border-line bg-white p-5 shadow-soft">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <FileJson size={18} className="text-slate-500" aria-hidden="true" />
                      <p className="truncate text-sm font-semibold text-slate-900">{fileMeta}</p>
                      {state.isDemoArchive ? <StatusPill>Demo archive</StatusPill> : null}
                    </div>
                    <p className="mt-2 text-sm text-slate-600">
                      {pluralize(state.preview.detectedConversationCount, "conversation")} detected
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleConfirmImport}
                    disabled={!canImport}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isImporting ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={17} aria-hidden="true" />}
                    Confirm Import
                  </button>
                </div>
              </div>

              <PreviewGrid preview={state.preview} />
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function EmptyImportState({
  isLoadingDemo,
  isPicking,
  onLoadDemoArchive,
  onPickFile
}: {
  isLoadingDemo: boolean;
  isPicking: boolean;
  onLoadDemoArchive: () => void;
  onPickFile: () => void;
}) {
  return (
    <div className="flex min-h-[420px] items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white p-8">
      <div className="max-w-md text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
          <FileJson size={24} aria-hidden="true" />
        </div>
        <h2 className="mt-5 text-lg font-semibold text-slate-950">Select a Claude JSON export</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          The app reads the file locally and shows a preview before saving anything.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => void onLoadDemoArchive()}
            disabled={isPicking || isLoadingDemo}
            className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoadingDemo ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <FileJson size={17} aria-hidden="true" />}
            Load Demo Archive
          </button>
          <button
            type="button"
            onClick={() => void onPickFile()}
            disabled={isPicking || isLoadingDemo}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isPicking ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <Upload size={17} aria-hidden="true" />}
            Select JSON
          </button>
        </div>
      </div>
    </div>
  );
}

function PreviewGrid({ preview }: { preview: ImportPreview }) {
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
      <section className="rounded-lg border border-line bg-white p-5 shadow-soft">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-950">Top-Level Keys</h2>
          <StatusPill>{pluralize(preview.topLevelKeys.length, "key")}</StatusPill>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {preview.topLevelKeys.map((key) => (
            <span key={key} className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
              {key}
            </span>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-line bg-white p-5 shadow-soft">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-950">Message Fields</h2>
          <StatusPill>{pluralize(preview.detectedMessageFields.length, "field")}</StatusPill>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {preview.detectedMessageFields.length > 0 ? (
            preview.detectedMessageFields.map((field) => (
              <span key={field} className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                {field}
              </span>
            ))
          ) : (
            <p className="text-sm text-slate-500">No message fields detected.</p>
          )}
        </div>
      </section>

      <section className="rounded-lg border border-line bg-white p-5 shadow-soft xl:col-span-2">
        <h2 className="text-sm font-semibold text-slate-950">First Conversation</h2>
        {preview.firstConversation ? (
          <div className="mt-4 grid gap-4 md:grid-cols-[220px_1fr]">
            <div className="space-y-3 text-sm">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Title</p>
                <p className="mt-1 break-words text-slate-900">{preview.firstConversation.title}</p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">External ID</p>
                <p className="mt-1 break-all text-slate-700">{preview.firstConversation.externalId}</p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Messages</p>
                <p className="mt-1 text-slate-700">{preview.firstConversation.messageCount.toLocaleString()}</p>
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-4 text-sm leading-6 text-slate-700">
              {preview.firstConversation.preview || "No message preview available."}
            </div>
          </div>
        ) : (
          <p className="mt-3 text-sm text-slate-500">No readable conversation preview.</p>
        )}
      </section>

      {preview.warnings.length > 0 ? (
        <section className="rounded-lg border border-amber-200 bg-amber-50 p-5 xl:col-span-2">
          <h2 className="text-sm font-semibold text-amber-900">Parser Warnings</h2>
          <ul className="mt-3 space-y-2 text-sm leading-6 text-amber-800">
            {preview.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
