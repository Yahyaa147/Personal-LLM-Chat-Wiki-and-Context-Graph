# Frontend

## Main Frontend Folder Structure

```text
src/
  App.tsx
  main.tsx
  styles.css
  components/
    PageHeader.tsx
    Sidebar.tsx
    StatusPill.tsx
  features/
    conversations/
      ConversationsScreen.tsx
    import/
      ImportScreen.tsx
    search/
      SearchScreen.tsx
    settings/
      SettingsScreen.tsx
  lib/
    database.ts
    environment.ts
    filePicker.ts
    format.ts
    types.ts
    db/
    normalizers/
    parsers/
    services/
    utils/
  test/
    setup.ts
```

## Entry Points

| File | Purpose |
| --- | --- |
| `src/main.tsx` | Creates the React root and renders `App`. |
| `src/App.tsx` | Owns main app state, initializes storage, routes between screens, and passes callbacks/data to feature screens. |
| `src/styles.css` | Tailwind entry file and small global CSS reset. |

## Important React Components

| Component | File | Responsibility |
| --- | --- | --- |
| `Sidebar` | `src/components/Sidebar.tsx` | Left navigation for Import, Ask, Conversations, Search, and Settings. Shows conversation count. |
| `PageHeader` | `src/components/PageHeader.tsx` | Reusable screen header with eyebrow, title, description, and optional actions. |
| `StatusPill` | `src/components/StatusPill.tsx` | Small visual label used for status/source/message counts. |

## Feature Screens

### Import Screen

File: `src/features/import/ImportScreen.tsx`

Responsibilities:

- lets the user select a JSON file;
- calls `pickJsonFile`;
- calls `onPreview(file)`;
- displays import preview metadata;
- calls `onImport(preparedImport)` after user confirmation;
- displays parse/import errors;
- displays duplicate import and success states.

The screen does not directly parse JSON or write to SQLite. Those operations are delegated through props.

### Conversations Screen

File: `src/features/conversations/ConversationsScreen.tsx`

Responsibilities:

- displays imported conversation cards;
- loads a selected conversation through `storage.getConversation`;
- shows metadata and messages in order;
- visually distinguishes user, assistant, and unknown messages;
- supports copying individual message content with `navigator.clipboard.writeText`.

### Search Screen

File: `src/features/search/SearchScreen.tsx`

Responsibilities:

- stores the current search query in local component state;
- debounces search by 180 ms;
- calls `storage.searchMessages(trimmedQuery)`;
- displays result count and result cards;
- opens the matching conversation when a result is clicked.

Search opens the conversation, but it does not currently scroll to or highlight the exact matched message.

### Settings Screen

File: `src/features/settings/SettingsScreen.tsx`

Responsibilities:

- displays app name/version;
- displays local-first/privacy messaging;
- states that cloud sync, login, browser extensions, API keys, and AI summarization are not included.

It is informational only in the current implementation.

## State Management Approach

The app uses React local state and effects. There is no external state management library.

`App.tsx` owns:

- active view;
- storage service instance;
- conversation summaries;
- selected conversation ID;
- startup storage error.

Feature screens own their own temporary UI state, such as:

- import preview/receipt/error/loading state;
- selected conversation detail loading state;
- search query/results/loading state;

## UI Interaction With Storage/Backend

The UI interacts with storage through the `AppStorage` interface from `src/lib/services/appService.ts`.

```text
React screen
-> AppStorage interface
-> AppService
-> ImportService or ContextGraphRepository
-> SQLite repository or memory repository
```

File picking is handled separately:

```text
ImportScreen
-> pickJsonFile
-> Tauri dialog plugin
-> read_local_text_file Rust command
```

## UI/UX Limitations

- There is no router; screen navigation is state-based inside `App.tsx`.
- Search result clicks open the conversation but do not jump to the exact message.
- Long imports do not show detailed progress by conversation/message count.
- Large file parsing can still occupy the renderer because the file text and parsed JSON are held in memory.
- There is no delete/import management UI.
- There is no settings UI for database location, retention, export, or privacy controls.
- The app is desktop-oriented. The layout uses fixed sidebar and split conversation/detail columns.

## Unclear / Needs Verification

- Clipboard behavior should be verified in packaged builds on each target OS.
- Accessibility beyond semantic buttons/labels has not been audited.
- Very long message rendering should be tested with large fake conversations.
