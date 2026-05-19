import { isTauriRuntime } from "./environment";
import type { PickedImportFile } from "./types";

export type PickedJsonFile = PickedImportFile;

export async function pickJsonFile(): Promise<PickedJsonFile | undefined> {
  if (isTauriRuntime()) {
    const [{ open }, { invoke }] = await Promise.all([
      import("@tauri-apps/plugin-dialog"),
      import("@tauri-apps/api/core")
    ]);

    const selected = await open({
      multiple: false,
      filters: [{ name: "JSON", extensions: ["json"] }]
    });

    const path = Array.isArray(selected) ? selected[0] : selected;

    if (!path || typeof path !== "string") {
      return undefined;
    }

    const text = await invoke<string>("read_local_text_file", { path });

    return {
      filename: path.split(/[\\/]/).pop() ?? "claude-export.json",
      path,
      text
    };
  }

  return pickJsonFileInBrowser();
}

function pickJsonFileInBrowser(): Promise<PickedJsonFile | undefined> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";

    input.addEventListener(
      "change",
      async () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(undefined);
          return;
        }

        try {
          resolve({
            filename: file.name,
            text: await file.text()
          });
        } catch (error) {
          reject(error);
        }
      },
      { once: true }
    );

    input.click();
  });
}
