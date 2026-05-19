# Backend / Tauri

## What Exists On The Tauri/Rust Side

The Rust backend is intentionally small.

Main files:

| File | Purpose |
| --- | --- |
| `src-tauri/src/main.rs` | Starts the Tauri app by calling `context_graph_lib::run()`. |
| `src-tauri/src/lib.rs` | Builds the Tauri app, registers plugins, and exposes commands. |
| `src-tauri/Cargo.toml` | Rust package and dependency configuration. |
| `src-tauri/tauri.conf.json` | Tauri product, build, window, security, and bundle configuration. |
| `src-tauri/capabilities/default.json` | Tauri capability permissions for the main window. |

## Tauri Plugins

Configured in `src-tauri/src/lib.rs`:

- `tauri-plugin-dialog`
- `tauri-plugin-sql` with SQLite enabled

The frontend also depends on:

- `@tauri-apps/plugin-dialog`
- `@tauri-apps/plugin-sql`
- `@tauri-apps/api`

## Available Tauri Commands

### `read_local_text_file`

Defined in `src-tauri/src/lib.rs`.

Signature:

```rust
#[tauri::command]
fn read_local_text_file(path: String) -> Result<String, String>
```

Behavior:

1. Checks that the path exists and is a file.
2. Reads the file as UTF-8 text.
3. Returns a clear error if metadata lookup fails, the path is not a file, or the file cannot be read as UTF-8.

This command is used by `src/lib/filePicker.ts` after the user chooses a file through the dialog plugin.

### `execute_sqlite_transaction`

Defined in `src-tauri/src/lib.rs`.

Behavior:

1. Looks up the loaded SQLite connection pool managed by the Tauri SQL plugin.
2. Starts a SQLx transaction on one SQLite connection.
3. Executes queued write statements in order.
4. Commits when all statements succeed.
5. Rolls back when any statement fails.

This command is used by `SqliteContextGraphRepository.runInTransaction`. It exists because separate JavaScript calls to the SQL plugin can use different pooled SQLite connections, so a JavaScript-side `BEGIN` / write / `COMMIT` sequence is not reliable.

## Frontend Communication With Backend

The frontend uses two Tauri integration paths:

| Frontend operation | Backend/plugin path |
| --- | --- |
| Open file picker | `@tauri-apps/plugin-dialog` `open()` |
| Read selected file | `@tauri-apps/api/core` `invoke("read_local_text_file", { path })` |
| Open SQLite database | `@tauri-apps/plugin-sql` `Database.load("sqlite:context_graph.sqlite")` |
| Execute/select SQL | Tauri SQL plugin through repository methods |
| Transactional import writes | `@tauri-apps/api/core` `invoke("execute_sqlite_transaction", ...)` |

## File System Responsibilities

The Rust backend reads the selected local JSON file and executes queued SQLite import writes inside one transaction. It does not parse Claude JSON.

The frontend TypeScript layer:

- receives file text;
- hashes file text;
- parses and normalizes content;
- stores data through the repository abstraction.

## Database Responsibilities

Most SQLite access happens in TypeScript through `@tauri-apps/plugin-sql`.

The Rust backend registers the SQL plugin and defines a custom transaction command for batched import writes.

`src/lib/database.ts` loads:

```ts
Database.load("sqlite:context_graph.sqlite")
```

Then it creates `SqliteContextGraphRepository`.

## Tauri Configuration

`src-tauri/tauri.conf.json` includes:

- product name: `Context Graph`;
- version: `0.1.0`;
- identifier: `com.contextgraph.mvp`;
- dev URL: `http://127.0.0.1:1420`;
- frontend dist: `../dist`;
- main window title and size;
- bundle icons, including `icons/icon.ico`.

The current app security config has `"csp": null`.

## Capability Permissions

`src-tauri/capabilities/default.json` currently allows:

- `core:default`;
- `dialog:allow-open`;
- `sql:allow-load`;
- `sql:allow-execute`;
- `sql:allow-select`.

These match the current app needs: file picking and SQLite access.

## Local-First and Security Considerations

Implemented local-first properties:

- selected JSON files are read locally;
- no AI API calls are present;
- no cloud sync is present;
- no login/auth system is present;
- SQLite storage is local.

Current security/privacy considerations:

- raw import text is stored in SQLite in `source_imports.raw_content`;
- the app does not encrypt stored data;
- the Content Security Policy is currently disabled in Tauri config;
- the custom file-reading command reads the selected path supplied by the frontend after a dialog selection.

## Current Limitations

- No streaming file read is implemented.
- The backend does not validate Claude structure; parsing is frontend TypeScript.
- There are no Rust tests for the file-read command.
- Database migrations are implemented as schema initialization and legacy table renaming, not a formal migration system.
- The exact SQLite file path is controlled by the Tauri SQL plugin.

## Unclear / Needs Verification

- Verify final packaged database location for Windows, macOS, and Linux.
- Verify whether stricter Tauri command capabilities are needed before production packaging.
- Review CSP before treating the app as production-ready.
