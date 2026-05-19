import { BrainCircuit, Copy, Database, FolderOpen, KeyRound, Monitor, Moon, ShieldCheck, Sun } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import clsx from "clsx";
import packageJson from "../../../package.json";
import { MetricCard } from "../../components/MetricCard";
import { PageHeader } from "../../components/PageHeader";
import { StatusPill } from "../../components/StatusPill";
import { pluralize } from "../../lib/format";
import type { AppSettings, LocalDataInfo, SaveAppSettingsInput, ThemePreference } from "../../lib/settings";
import type { ConversationSummary, ImportSummary } from "../../lib/types";

type SettingsScreenProps = {
  conversations: ConversationSummary[];
  imports: ImportSummary[];
  localDataInfo?: LocalDataInfo;
  settings: AppSettings;
  onAiSettingsChange: (settings: SaveAppSettingsInput) => Promise<AppSettings>;
  onOpenDatabaseFolder: () => Promise<void>;
  onTestGeminiConnection: () => Promise<void>;
  onThemeChange: (theme: ThemePreference) => Promise<void>;
};

const themeOptions = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon }
] satisfies { value: ThemePreference; label: string; icon: typeof Monitor }[];

export function SettingsScreen({
  conversations,
  imports,
  localDataInfo,
  settings,
  onAiSettingsChange,
  onOpenDatabaseFolder,
  onTestGeminiConnection,
  onThemeChange
}: SettingsScreenProps) {
  const [copiedPath, setCopiedPath] = useState(false);
  const [folderError, setFolderError] = useState<string | undefined>();
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [aiStatus, setAiStatus] = useState<string | undefined>();
  const [aiError, setAiError] = useState<string | undefined>();
  const [isSavingAi, setIsSavingAi] = useState(false);
  const [isTestingAi, setIsTestingAi] = useState(false);

  const dataStats = useMemo(
    () => ({
      importCount: imports.length,
      conversationCount: conversations.length,
      messageCount: imports.reduce((total, item) => total + item.messageCount, 0)
    }),
    [conversations.length, imports]
  );

  async function copyDatabasePath() {
    if (!localDataInfo?.databasePath) {
      return;
    }

    await navigator.clipboard.writeText(localDataInfo.databasePath);
    setCopiedPath(true);
    window.setTimeout(() => setCopiedPath(false), 1200);
  }

  async function openFolder() {
    setFolderError(undefined);

    try {
      await onOpenDatabaseFolder();
    } catch (error) {
      setFolderError(error instanceof Error ? error.message : "Could not open the database folder.");
    }
  }

  async function saveApiKey() {
    setIsSavingAi(true);
    setAiError(undefined);
    setAiStatus(undefined);

    try {
      await onAiSettingsChange({
        theme: settings.theme,
        ragAnswerModel: settings.ragAnswerModel,
        geminiApiKey: apiKeyInput
      });
      setApiKeyInput("");
      setAiStatus("Gemini API key saved locally.");
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "Could not save the Gemini API key.");
    } finally {
      setIsSavingAi(false);
    }
  }

  async function clearApiKey() {
    setIsSavingAi(true);
    setAiError(undefined);
    setAiStatus(undefined);

    try {
      await onAiSettingsChange({
        theme: settings.theme,
        ragAnswerModel: settings.ragAnswerModel,
        clearGeminiApiKey: true
      });
      setApiKeyInput("");
      setAiStatus("Gemini API key cleared.");
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "Could not clear the Gemini API key.");
    } finally {
      setIsSavingAi(false);
    }
  }

  async function updateAnswerModel(ragAnswerModel: AppSettings["ragAnswerModel"]) {
    setAiError(undefined);
    setAiStatus(undefined);

    try {
      await onAiSettingsChange({
        theme: settings.theme,
        ragAnswerModel
      });
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "Could not save the answer model.");
    }
  }

  async function updateRerankMode(ragRerankMode: AppSettings["ragRerankMode"]) {
    setAiError(undefined);
    setAiStatus(undefined);

    try {
      await onAiSettingsChange({
        theme: settings.theme,
        ragAnswerModel: settings.ragAnswerModel,
        ragRerankMode
      });
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "Could not save the rerank mode.");
    }
  }

  async function testConnection() {
    setIsTestingAi(true);
    setAiError(undefined);
    setAiStatus(undefined);

    try {
      await onTestGeminiConnection();
      setAiStatus("Gemini connection works.");
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "Gemini connection test failed.");
    } finally {
      setIsTestingAi(false);
    }
  }

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col">
      <PageHeader eyebrow="Settings" title="App Settings" description="Local preferences and storage details." />

      <div className="min-h-0 flex-1 overflow-auto px-8 py-6">
        <section className="max-w-4xl space-y-5">
          <SettingsSection title="Appearance" icon={<Monitor size={20} aria-hidden="true" />}>
            <div>
              <p className="text-sm font-semibold text-slate-950">Theme</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {themeOptions.map((option) => {
                  const Icon = option.icon;
                  const isSelected = settings.theme === option.value;

                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => void onThemeChange(option.value)}
                      className={clsx(
                        "inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition",
                        isSelected
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-line bg-white text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      <Icon size={16} aria-hidden="true" />
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </SettingsSection>

          <SettingsSection title="Data" icon={<Database size={20} aria-hidden="true" />}>
            <div className="grid gap-3 sm:grid-cols-3">
              <MetricCard label="Imports" value={dataStats.importCount.toLocaleString()} />
              <MetricCard label="Conversations" value={dataStats.conversationCount.toLocaleString()} />
              <MetricCard label="Messages" value={dataStats.messageCount.toLocaleString()} />
            </div>

            <div className="mt-5 rounded-lg border border-line bg-slate-50 p-4">
              <p className="text-sm font-semibold text-slate-950">SQLite Database</p>
              <p className="mt-2 break-all text-sm leading-6 text-slate-700">
                {localDataInfo?.databasePath ?? "Loading database location..."}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <StatusPill>{formatBytes(localDataInfo?.databaseSizeBytes ?? 0)}</StatusPill>
                <button
                  type="button"
                  onClick={copyDatabasePath}
                  disabled={!localDataInfo?.databasePath}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Copy size={14} aria-hidden="true" />
                  {copiedPath ? "Copied" : "Copy path"}
                </button>
                <button
                  type="button"
                  onClick={() => void openFolder()}
                  disabled={!localDataInfo?.canOpenDatabaseFolder}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <FolderOpen size={14} aria-hidden="true" />
                  Open folder
                </button>
              </div>
              {folderError ? <p className="mt-2 text-sm text-red-700">{folderError}</p> : null}
            </div>
          </SettingsSection>

          <SettingsSection title="RAG and Gemini" icon={<BrainCircuit size={20} aria-hidden="true" />}>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
              Gemini free-tier requests may be used to improve Google products. Use fake demo exports unless the API key
              belongs to a paid project with the data-use terms you want.
            </div>

            <div className="mt-5 grid gap-5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-slate-950">Gemini API Key</p>
                  <StatusPill tone={settings.hasGeminiApiKey ? "success" : "neutral"}>
                    {settings.hasGeminiApiKey ? "Saved locally" : "Not configured"}
                  </StatusPill>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <label className="flex min-w-[260px] flex-1 items-center gap-2 rounded-lg border border-line bg-slate-50 px-3 py-2.5 focus-within:border-slate-400 focus-within:bg-white">
                    <KeyRound size={16} className="shrink-0 text-slate-500" aria-hidden="true" />
                    <input
                      value={apiKeyInput}
                      onChange={(event) => setApiKeyInput(event.target.value)}
                      type="password"
                      placeholder={settings.hasGeminiApiKey ? "Paste a new key to replace the saved key" : "Paste Gemini API key"}
                      className="min-w-0 flex-1 bg-transparent text-sm text-slate-950 outline-none placeholder:text-slate-400"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void saveApiKey()}
                    disabled={isSavingAi || apiKeyInput.trim().length === 0}
                    className="rounded-lg border border-slate-900 bg-slate-900 px-3 py-2 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isSavingAi ? "Saving..." : "Save key"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void clearApiKey()}
                    disabled={isSavingAi || !settings.hasGeminiApiKey}
                    className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => void testConnection()}
                    disabled={isTestingAi || !settings.hasGeminiApiKey}
                    className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isTestingAi ? "Testing..." : "Test"}
                  </button>
                </div>
              </div>

              <div>
                <p className="text-sm font-semibold text-slate-950">Answer Model</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {[
                    { value: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite" },
                    { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash" }
                  ].map((option) => {
                    const isSelected = settings.ragAnswerModel === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => void updateAnswerModel(option.value as AppSettings["ragAnswerModel"])}
                        className={clsx(
                          "rounded-lg border px-3 py-2 text-sm font-medium transition",
                          isSelected
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-line bg-white text-slate-700 hover:bg-slate-50"
                        )}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-sm font-semibold text-slate-950">Reranker</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {[
                    { value: "local", label: "Local reranker", detail: "Cheaper, faster, no extra Gemini call." },
                    { value: "gemini", label: "Gemini reranker", detail: "Better judgment, sends candidate chunks to Gemini." }
                  ].map((option) => {
                    const isSelected = settings.ragRerankMode === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => void updateRerankMode(option.value as AppSettings["ragRerankMode"])}
                        className={clsx(
                          "rounded-lg border px-3 py-2 text-left text-sm transition",
                          isSelected
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-line bg-white text-slate-700 hover:bg-slate-50"
                        )}
                      >
                        <span className="block font-semibold">{option.label}</span>
                        <span className={clsx("mt-1 block text-xs", isSelected ? "text-slate-200" : "text-slate-500")}>
                          {option.detail}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {aiStatus ? <p className="text-sm text-emerald-700">{aiStatus}</p> : null}
              {aiError ? <p className="text-sm text-red-700">{aiError}</p> : null}
            </div>
          </SettingsSection>

          <SettingsSection title="About" icon={<ShieldCheck size={20} aria-hidden="true" />}>
            <div className="flex flex-wrap gap-2">
              <StatusPill>Context Graph</StatusPill>
              <StatusPill>Version {packageJson.version}</StatusPill>
              <StatusPill tone="success">Local-first</StatusPill>
            </div>
            <p className="mt-4 text-sm leading-6 text-slate-600">
              A local-first desktop app for importing and searching AI chat history.
            </p>
          </SettingsSection>
        </section>
      </div>
    </main>
  );
}

function SettingsSection({
  title,
  icon,
  children
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-line bg-white p-6 shadow-soft">
      <div className="flex items-start gap-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-slate-950">{title}</h2>
          <div className="mt-4">{children}</div>
        </div>
      </div>
    </section>
  );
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
