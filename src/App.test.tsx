import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { AppStorage } from "./lib/database";

const fakeStorage: AppStorage = {
  previewImport: vi.fn(),
  confirmImport: vi.fn(),
  getArchiveStats: vi.fn(),
  getMlTopicSnapshot: vi.fn(async () => ({
    predictions: [],
    labelCounts: [],
    predictedConversationCount: 0,
    totalConversationCount: 0
  })),
  listImports: vi.fn(async () => []),
  getImportDetails: vi.fn(),
  deleteImport: vi.fn(),
  listConversations: vi.fn(async () => []),
  getConversationsByImport: vi.fn(async () => []),
  getConversation: vi.fn(),
  toggleConversationFavorite: vi.fn(),
  deleteConversation: vi.fn(),
  searchMessages: vi.fn(async () => []),
  getConversationGraph: vi.fn(),
  getRagIndexStatus: vi.fn(),
  buildRagIndex: vi.fn(),
  buildGraphRagIndex: vi.fn(),
  semanticSearch: vi.fn(async () => []),
  askArchive: vi.fn()
};

vi.mock("./lib/database", () => ({
  createAppStorage: vi.fn(async () => fakeStorage)
}));

vi.mock("./lib/settings", () => ({
  DEFAULT_APP_SETTINGS: {
    theme: "system",
    ragAnswerModel: "gemini-3.1-flash-lite",
    ragRerankMode: "local",
    hasGeminiApiKey: false
  },
  applyThemePreference: vi.fn(() => () => undefined),
  loadAppSettings: vi.fn(async () => ({
    theme: "system",
    ragAnswerModel: "gemini-3.1-flash-lite",
    ragRerankMode: "local",
    hasGeminiApiKey: false
  })),
  loadLocalDataInfo: vi.fn(async () => ({
    databasePath: "context_graph.sqlite",
    databaseSizeBytes: 0,
    canOpenDatabaseFolder: false
  })),
  openDatabaseFolder: vi.fn(),
  saveAppSettings: vi.fn(),
  testGeminiConnection: vi.fn()
}));

vi.mock("./features/import/ImportScreen", () => ({
  ImportScreen: () => <main data-testid="import-screen">Import route</main>
}));

vi.mock("./features/imports/ImportsScreen", () => ({
  ImportsScreen: () => <main data-testid="imports-screen">Imports route</main>
}));

vi.mock("./features/ask/AskScreen", () => ({
  AskScreen: () => <main data-testid="ask-screen">Ask route</main>
}));

vi.mock("./features/graph/GraphScreen", () => ({
  GraphScreen: () => <main data-testid="graph-screen">Graph route</main>
}));

vi.mock("./features/ml/MlTopicsScreen", () => ({
  MlTopicsScreen: () => <main data-testid="ml-screen">ML route</main>
}));

vi.mock("./features/conversations/ConversationsScreen", () => ({
  ConversationsScreen: () => <main data-testid="conversations-screen">Conversations route</main>
}));

vi.mock("./features/favorites/FavoritesScreen", () => ({
  FavoritesScreen: () => <main data-testid="favorites-screen">Favorites route</main>
}));

vi.mock("./features/search/SearchScreen", () => ({
  SearchScreen: () => <main data-testid="search-screen">Search route</main>
}));

vi.mock("./features/stats/StatsScreen", () => ({
  StatsScreen: () => <main data-testid="stats-screen">Stats route</main>
}));

vi.mock("./features/settings/SettingsScreen", () => ({
  SettingsScreen: () => <main data-testid="settings-screen">Settings route</main>
}));

describe("App routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Graph and Settings as distinct sidebar routes", async () => {
    render(<App />);

    expect(await screen.findByTestId("import-screen")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    expect(await screen.findByTestId("graph-screen")).toBeInTheDocument();
    expect(screen.queryByTestId("settings-screen")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(await screen.findByTestId("settings-screen")).toBeInTheDocument();
    expect(screen.queryByTestId("graph-screen")).not.toBeInTheDocument();
  });
});
