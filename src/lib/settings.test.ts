import { beforeEach, describe, expect, it } from "vitest";
import { loadAppSettings, saveAppSettings } from "./settings";

describe("settings", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("tracks whether a Gemini key exists without returning the key", async () => {
    const saved = await saveAppSettings({
      theme: "dark",
      ragAnswerModel: "gemini-2.5-flash-lite",
      geminiApiKey: "secret-key"
    });
    const loaded = await loadAppSettings();

    expect(saved).toMatchObject({
      theme: "dark",
      ragAnswerModel: "gemini-2.5-flash-lite",
      hasGeminiApiKey: true
    });
    expect(loaded).toEqual(saved);
    expect(JSON.stringify(loaded)).not.toContain("secret-key");
  });
});
