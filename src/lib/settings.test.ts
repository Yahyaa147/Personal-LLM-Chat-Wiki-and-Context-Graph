import { beforeEach, describe, expect, it } from "vitest";
import { loadAppSettings, saveAppSettings } from "./settings";

describe("settings", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("tracks whether a Gemini key exists without returning the key", async () => {
    const saved = await saveAppSettings({
      theme: "dark",
      ragAnswerModel: "gemini-3.1-flash-lite",
      ragRerankMode: "gemini",
      geminiApiKey: "secret-key"
    });
    const loaded = await loadAppSettings();

    expect(saved).toMatchObject({
      theme: "dark",
      ragAnswerModel: "gemini-3.1-flash-lite",
      ragRerankMode: "gemini",
      hasGeminiApiKey: true
    });
    expect(loaded).toEqual(saved);
    expect(JSON.stringify(loaded)).not.toContain("secret-key");
  });

  it("migrates the old Flash Lite setting to Gemini 3.1 Flash-Lite", async () => {
    localStorage.setItem(
      "context-graph-settings",
      JSON.stringify({
        theme: "system",
        ragAnswerModel: "gemini-2.5-flash-lite",
        hasGeminiApiKey: true
      })
    );

    await expect(loadAppSettings()).resolves.toMatchObject({
      ragAnswerModel: "gemini-3.1-flash-lite",
      ragRerankMode: "local",
      hasGeminiApiKey: true
    });
  });
});
