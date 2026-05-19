import { isTauriRuntime } from "./environment";
import type { RagAnswerModel, RagRerankMode } from "./types";

export type ThemePreference = "system" | "light" | "dark";

export type AppSettings = {
  theme: ThemePreference;
  ragAnswerModel: RagAnswerModel;
  ragRerankMode: RagRerankMode;
  hasGeminiApiKey: boolean;
};

export type LocalDataInfo = {
  databasePath: string;
  databaseSizeBytes: number;
  settingsPath?: string;
  canOpenDatabaseFolder: boolean;
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: "system",
  ragAnswerModel: "gemini-3.1-flash-lite",
  ragRerankMode: "local",
  hasGeminiApiKey: false
};

const SETTINGS_STORAGE_KEY = "context-graph-settings";
const BROWSER_DATABASE_STORAGE_KEY = "context-graph-browser-store-v2";

export async function loadAppSettings(): Promise<AppSettings> {
  if (isTauriRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return normalizeSettings(await invoke<AppSettings>("load_app_settings"));
  }

  const stored = localStorage.getItem(SETTINGS_STORAGE_KEY);
  if (!stored) {
    return DEFAULT_APP_SETTINGS;
  }

  try {
    return normalizeSettings(JSON.parse(stored));
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export type SaveAppSettingsInput = Partial<Pick<AppSettings, "theme" | "ragAnswerModel" | "ragRerankMode">> & {
  geminiApiKey?: string;
  clearGeminiApiKey?: boolean;
};

export async function saveAppSettings(settings: SaveAppSettingsInput): Promise<AppSettings> {
  const normalized = normalizeSettings(settings);

  if (isTauriRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return normalizeSettings(
      await invoke<AppSettings>("save_app_settings", {
        settings: {
          ...normalized,
          geminiApiKey: settings.geminiApiKey,
          clearGeminiApiKey: settings.clearGeminiApiKey ?? false
        }
      })
    );
  }

  const current = await loadAppSettings();
  const next = {
    ...current,
    ...normalized,
    hasGeminiApiKey: settings.clearGeminiApiKey
      ? false
      : Boolean(settings.geminiApiKey?.trim()) || current.hasGeminiApiKey
  };
  localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export async function loadLocalDataInfo(): Promise<LocalDataInfo> {
  if (isTauriRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<LocalDataInfo>("get_local_data_info");
  }

  const stored = localStorage.getItem(BROWSER_DATABASE_STORAGE_KEY) ?? "";
  return {
    databasePath: `Browser localStorage:${BROWSER_DATABASE_STORAGE_KEY}`,
    databaseSizeBytes: new Blob([stored]).size,
    canOpenDatabaseFolder: false
  };
}

export async function openDatabaseFolder(): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }

  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("open_database_folder");
}

export async function testGeminiConnection(): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }

  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("gemini_test_connection");
}

export function applyThemePreference(theme: ThemePreference): () => void {
  const apply = () => {
    const effectiveTheme =
      theme === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : theme;

    document.documentElement.dataset.theme = effectiveTheme;
    document.documentElement.style.colorScheme = effectiveTheme;
  };

  apply();

  if (theme !== "system") {
    return () => undefined;
  }

  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", apply);
  return () => media.removeEventListener("change", apply);
}

function normalizeSettings(value: unknown): AppSettings {
  if (!value || typeof value !== "object") {
    return DEFAULT_APP_SETTINGS;
  }

  const theme = (value as { theme?: unknown }).theme;
  const ragAnswerModel = (value as { ragAnswerModel?: unknown }).ragAnswerModel;
  const ragRerankMode = (value as { ragRerankMode?: unknown }).ragRerankMode;
  const hasGeminiApiKey = (value as { hasGeminiApiKey?: unknown }).hasGeminiApiKey;

  return {
    theme: theme === "light" || theme === "dark" || theme === "system" ? theme : DEFAULT_APP_SETTINGS.theme,
    ragAnswerModel: normalizeRagAnswerModel(ragAnswerModel),
    ragRerankMode: normalizeRagRerankMode(ragRerankMode),
    hasGeminiApiKey: typeof hasGeminiApiKey === "boolean" ? hasGeminiApiKey : DEFAULT_APP_SETTINGS.hasGeminiApiKey
  };
}

function normalizeRagAnswerModel(value: unknown): RagAnswerModel {
  if (value === "gemini-3.1-flash-lite" || value === "gemini-2.5-flash") {
    return value;
  }

  if (value === "gemini-2.5-flash-lite") {
    return DEFAULT_APP_SETTINGS.ragAnswerModel;
  }

  return DEFAULT_APP_SETTINGS.ragAnswerModel;
}

function normalizeRagRerankMode(value: unknown): RagRerankMode {
  return value === "gemini" ? "gemini" : DEFAULT_APP_SETTINGS.ragRerankMode;
}
