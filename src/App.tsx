import { useCallback, useEffect, useMemo, useState } from "react";
import { ImportScreen } from "./features/import/ImportScreen";
import { ImportsScreen } from "./features/imports/ImportsScreen";
import { AskScreen } from "./features/ask/AskScreen";
import { GraphScreen } from "./features/graph/GraphScreen";
import { MlTopicsScreen } from "./features/ml/MlTopicsScreen";
import { ConversationsScreen } from "./features/conversations/ConversationsScreen";
import { FavoritesScreen } from "./features/favorites/FavoritesScreen";
import { SearchScreen } from "./features/search/SearchScreen";
import { StatsScreen } from "./features/stats/StatsScreen";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { Sidebar, type ViewKey } from "./components/Sidebar";
import { createAppStorage, type AppStorage } from "./lib/database";
import type { ConversationSummary, ImportReceipt, ImportSummary, PickedImportFile, PreparedImport } from "./lib/types";
import {
  DEFAULT_APP_SETTINGS,
  applyThemePreference,
  loadAppSettings,
  loadLocalDataInfo,
  openDatabaseFolder,
  saveAppSettings,
  testGeminiConnection,
  type AppSettings,
  type LocalDataInfo,
  type SaveAppSettingsInput,
  type ThemePreference
} from "./lib/settings";

export default function App() {
  const [activeView, setActiveView] = useState<ViewKey>("import");
  const [storage, setStorage] = useState<AppStorage | undefined>();
  const [imports, setImports] = useState<ImportSummary[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversationImportFilter, setConversationImportFilter] = useState<ImportSummary | undefined>();
  const [selectedConversationId, setSelectedConversationId] = useState<string | undefined>();
  const [targetImport, setTargetImport] = useState<{ id: string; requestId: number } | undefined>();
  const [targetMessage, setTargetMessage] = useState<{ id: string; requestId: number } | undefined>();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [localDataInfo, setLocalDataInfo] = useState<LocalDataInfo | undefined>();
  const [startupError, setStartupError] = useState<string | undefined>();

  const refreshImports = useCallback(async (client: AppStorage = storage as AppStorage) => {
    if (!client) {
      return [];
    }

    const nextImports = await client.listImports();
    setImports(nextImports);
    return nextImports;
  }, [storage]);

  const refreshConversations = useCallback(async (client: AppStorage = storage as AppStorage, importId?: string) => {
    if (!client) {
      return [];
    }

    const nextConversations = importId
      ? await client.getConversationsByImport(importId)
      : await client.listConversations();
    setConversations(nextConversations);
    return nextConversations;
  }, [storage]);

  useEffect(() => {
    let cancelled = false;

    createAppStorage()
      .then(async (client) => {
        if (cancelled) {
          return;
        }

        setStorage(client);
        const [loadedImports, loadedConversations] = await Promise.all([
          client.listImports(),
          client.listConversations()
        ]);
        if (!cancelled) {
          setImports(loadedImports);
          setConversations(loadedConversations);
          setSelectedConversationId((current) => current ?? loadedConversations[0]?.id);
        }
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : "Could not initialize local storage.";
        setStartupError(message);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => applyThemePreference(settings.theme), [settings.theme]);

  useEffect(() => {
    let cancelled = false;

    Promise.all([loadAppSettings(), loadLocalDataInfo()])
      .then(([loadedSettings, dataInfo]) => {
        if (!cancelled) {
          setSettings(loadedSettings);
          setLocalDataInfo(dataInfo);
        }
      })
      .catch((error) => {
        console.error("Could not load app settings.", error);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const previewImport = useCallback(
    async (file: PickedImportFile): Promise<PreparedImport> => {
      if (!storage) {
        throw new Error("Local storage is still starting up.");
      }

      return storage.previewImport(file);
    },
    [storage]
  );

  const confirmImport = useCallback(
    async (preparedImport: PreparedImport): Promise<ImportReceipt> => {
      if (!storage) {
        throw new Error("Local storage is still starting up.");
      }

      const receipt = await storage.confirmImport(preparedImport);
      const [nextConversations] = await Promise.all([
        refreshConversations(storage),
        refreshImports(storage)
      ]);
      setConversationImportFilter(undefined);
      setSelectedConversationId(nextConversations[0]?.id);
      return receipt;
    },
    [refreshConversations, refreshImports, storage]
  );

  const getImportDetails = useCallback(
    async (importId: string) => {
      if (!storage) {
        return undefined;
      }

      return storage.getImportDetails(importId);
    },
    [storage]
  );

  const selectConversation = useCallback((conversationId: string) => {
    setSelectedConversationId(conversationId);
    setTargetMessage(undefined);
  }, []);

  const openConversation = useCallback((conversationId: string, messageId?: string) => {
    setSelectedConversationId(conversationId);
    if (messageId) {
      setTargetMessage((current) => ({
        id: messageId,
        requestId: (current?.requestId ?? 0) + 1
      }));
    } else {
      setTargetMessage(undefined);
    }
    setActiveView("conversations");
  }, []);

  const openImportHistory = useCallback((importId?: string) => {
    if (importId) {
      setTargetImport((current) => ({
        id: importId,
        requestId: (current?.requestId ?? 0) + 1
      }));
    } else {
      setTargetImport(undefined);
    }

    setActiveView("imports");
  }, []);

  const openAskArchive = useCallback(() => {
    setActiveView("ask");
  }, []);

  const openAllConversations = useCallback(async () => {
    if (storage) {
      const nextConversations = await refreshConversations(storage);
      setConversationImportFilter(undefined);
      setSelectedConversationId((current) =>
        current && nextConversations.some((conversation) => conversation.id === current)
          ? current
          : nextConversations[0]?.id
      );
      setTargetMessage(undefined);
    }

    setActiveView("conversations");
  }, [refreshConversations, storage]);

  const openFavorites = useCallback(() => {
    setActiveView("favorites");
  }, []);

  const openImportConversations = useCallback(
    async (importSummary: ImportSummary) => {
      if (!storage) {
        return;
      }

      const nextConversations = await refreshConversations(storage, importSummary.id);
      setConversationImportFilter(importSummary);
      setSelectedConversationId(nextConversations[0]?.id);
      setTargetMessage(undefined);
      setActiveView("conversations");
    },
    [refreshConversations, storage]
  );

  const deleteImport = useCallback(
    async (importSummary: ImportSummary) => {
      if (!storage) {
        return;
      }

      await storage.deleteImport(importSummary.id);
      const [nextConversations] = await Promise.all([
        refreshConversations(storage),
        refreshImports(storage)
      ]);
      setConversationImportFilter(undefined);
      setSelectedConversationId((current) =>
        current && nextConversations.some((conversation) => conversation.id === current)
          ? current
          : nextConversations[0]?.id
      );
    },
    [refreshConversations, refreshImports, storage]
  );

  const deleteConversation = useCallback(
    async (conversationId: string) => {
      if (!storage) {
        return;
      }

      await storage.deleteConversation(conversationId);
      const [nextConversations] = await Promise.all([
        refreshConversations(storage, conversationImportFilter?.id),
        refreshImports(storage)
      ]);
      setSelectedConversationId(nextConversations[0]?.id);
      setTargetMessage(undefined);
    },
    [conversationImportFilter?.id, refreshConversations, refreshImports, storage]
  );

  const toggleConversationFavorite = useCallback(
    async (conversationId: string, isFavorite: boolean) => {
      if (!storage) {
        return;
      }

      await storage.toggleConversationFavorite(conversationId, isFavorite);
      await refreshConversations(storage, conversationImportFilter?.id);
    },
    [conversationImportFilter?.id, refreshConversations, storage]
  );

  const clearConversationImportFilter = useCallback(async () => {
    if (!storage) {
      return;
    }

    const nextConversations = await refreshConversations(storage);
    setConversationImportFilter(undefined);
    setSelectedConversationId((current) =>
      current && nextConversations.some((conversation) => conversation.id === current)
        ? current
        : nextConversations[0]?.id
    );
  }, [refreshConversations, storage]);

  const updateTheme = useCallback(async (theme: ThemePreference) => {
    const nextSettings = await saveAppSettings({ ...settings, theme });
    setSettings(nextSettings);
  }, [settings]);

  const updateAiSettings = useCallback(async (input: SaveAppSettingsInput): Promise<AppSettings> => {
    const nextSettings = await saveAppSettings({ ...settings, ...input });
    setSettings(nextSettings);
    return nextSettings;
  }, [settings]);

  const content = useMemo(() => {
    if (startupError) {
      return (
        <main className="flex min-h-screen flex-1 items-center justify-center bg-mist p-8">
          <div className="max-w-lg rounded-lg border border-red-200 bg-white p-6 shadow-soft">
            <p className="text-sm font-semibold text-red-700">Storage failed to start</p>
            <p className="mt-2 text-sm leading-6 text-slate-700">{startupError}</p>
          </div>
        </main>
      );
    }

    if (!storage) {
      return (
        <main className="flex min-h-screen flex-1 items-center justify-center bg-mist p-8">
          <p className="text-sm text-slate-500">Starting local workspace...</p>
        </main>
      );
    }

    if (activeView === "import") {
      return (
        <ImportScreen
          onLookupImport={getImportDetails}
          onPreview={previewImport}
          onImport={confirmImport}
          onOpenAskArchive={openAskArchive}
          onViewImportHistory={openImportHistory}
        />
      );
    }

    if (activeView === "imports") {
      return (
        <ImportsScreen
          imports={imports}
          highlightImportId={targetImport?.id}
          highlightImportRequestId={targetImport?.requestId}
          onDeleteImport={deleteImport}
          onHighlightedImportHandled={() => setTargetImport(undefined)}
          onOpenImport={openImportConversations}
        />
      );
    }

    if (activeView === "ask") {
      return <AskScreen storage={storage} onOpenConversation={openConversation} />;
    }

    if (activeView === "graph") {
      return <GraphScreen storage={storage} imports={imports} onOpenConversation={openConversation} />;
    }

    if (activeView === "ml") {
      return <MlTopicsScreen storage={storage} onOpenConversation={openConversation} />;
    }

    if (activeView === "conversations") {
      return (
        <ConversationsScreen
          storage={storage}
          conversations={conversations}
          importFilter={conversationImportFilter}
          selectedConversationId={selectedConversationId}
          targetMessageId={targetMessage?.id}
          targetMessageRequestId={targetMessage?.requestId}
          onTargetMessageHandled={() => setTargetMessage(undefined)}
          onClearImportFilter={clearConversationImportFilter}
          onDeleteConversation={deleteConversation}
          onSelectConversation={selectConversation}
          onToggleFavorite={toggleConversationFavorite}
        />
      );
    }

    if (activeView === "favorites") {
      return (
        <FavoritesScreen
          conversations={conversations}
          onOpenConversation={openConversation}
          onToggleFavorite={toggleConversationFavorite}
          onViewConversations={() => void openAllConversations()}
        />
      );
    }

    if (activeView === "search") {
      return <SearchScreen storage={storage} onOpenConversation={openConversation} />;
    }

    if (activeView === "stats") {
      return (
        <StatsScreen
          localDataInfo={localDataInfo}
          storage={storage}
          onOpenConversation={openConversation}
          onOpenConversations={() => void openAllConversations()}
          onOpenFavorites={openFavorites}
          onOpenImports={openImportHistory}
        />
      );
    }

    if (activeView === "settings") {
      return (
        <SettingsScreen
          conversations={conversations}
          imports={imports}
          localDataInfo={localDataInfo}
          settings={settings}
          onOpenDatabaseFolder={openDatabaseFolder}
          onAiSettingsChange={updateAiSettings}
          onTestGeminiConnection={testGeminiConnection}
          onThemeChange={updateTheme}
        />
      );
    }

    return (
      <main className="flex min-h-screen flex-1 items-center justify-center bg-mist p-8">
        <div className="max-w-md rounded-lg border border-amber-200 bg-white p-6 shadow-soft">
          <p className="text-sm font-semibold text-amber-800">Unknown view</p>
          <p className="mt-2 text-sm leading-6 text-slate-700">
            The requested workspace view could not be resolved. Choose another section from the sidebar.
          </p>
        </div>
      </main>
    );
  }, [
    activeView,
    conversations,
    conversationImportFilter,
    clearConversationImportFilter,
    confirmImport,
    deleteConversation,
    deleteImport,
    getImportDetails,
    imports,
    openImportHistory,
    openImportConversations,
    openAskArchive,
    openAllConversations,
    openFavorites,
    openConversation,
    previewImport,
    selectConversation,
    selectedConversationId,
    startupError,
    storage,
    targetImport,
    targetMessage,
    toggleConversationFavorite,
    localDataInfo,
    settings,
    updateAiSettings,
    updateTheme
  ]);

  return (
    <div className="flex min-h-screen bg-mist text-ink">
      <Sidebar
        activeView={activeView}
        conversationCount={conversations.length}
        onNavigate={setActiveView}
      />
      {content}
    </div>
  );
}
