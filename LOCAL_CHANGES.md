# Local Fork Changes (`local-patches`)

This document tracks every local customization carried on top of upstream `master`.
All non-trivial logic and styling live in dedicated `local-*` files, connected to upstream code only through minimal hook lines so upstream merges and rebases stay low-conflict. No upstream README or test files are modified.

## Overview

| # | Customization | Dedicated Local File(s) | Upstream Hook File(s) | Upstream Diff Size |
|---|---|---|---|---|
| 1 | Consolidated UI/CSS overrides (tap highlight, mobile Settings `100dvh`, hero input floor, wider active session title, sidebar scroll CSS, desktop Plugin Manager `100cqh` scroll fix) | `packages/client/ui-theme/src/styles/local-overrides.css` | `packages/client/ui-theme/src/client/styles.ts` | +1 line |
| 2 | Full-width mobile sidebar drawer | — | `packages/client/ui-layout/src/client/AppFrame.tsx` | 1 line |
| 3 | Windows Desktop `AppUserModelId` and window icon | `apps/desktop/src/local-windows-identity.ts` | `apps/desktop/src/main.ts` | +2 lines |
| 4 | Unified Desktop + Web launch (`DSH_DESKTOP_WEB_*` flags and state file) | `apps/desktop-host/src/local-web-exposure.ts` | `apps/desktop-host/src/index.ts` | 5 single-line hooks |
| 5 | Hide right-sidebar Browser guide & shortcut on non-Desktop Web clients | `packages/client/ui-sidebar-browser/src/client/local-web-carrier-filter.ts` | `packages/client/ui-sidebar-browser/src/client/index.ts` | 3 single-line hooks |
| 6 | Unhide `session-search` bundle in Plugin Manager | — | `packages/experimental/session-search/package.json` | 1 line |
| 7 | Android Chrome fractional-DPR sidebar scroll fix (JS state tracker + CSS) | `packages/client/ui-sidebar/src/client/local-sidebar-scroll-fix.ts` + section 5 of `local-overrides.css` | `packages/client/ui-sidebar/src/client/scroll-handoff.ts` | 3 single-line hooks |
| 8 | Per-task (and optional global default) model selection for scheduled jobs + Automation tasks UI picker | `packages/schedule/schedule/src/local-model-selection.ts`, `packages/client/ui-schedule/src/client/local-model-select.tsx` + `local-model-select.module.css`, `packages/client/ui-schedule/src/client/locales/local-model-select.ts` | `packages/schedule/schedule/src/{types,storage,index,runtime}.ts`, `packages/schedule/tool-schedule/src/index.ts`, `packages/client/ui-schedule/src/client/{index,TaskDetail,TaskEditorFields}.{ts,tsx}` | Minimal hooks (no schema version bump, no upstream locale edits) |

---

## Detailed Notes

### 1. Consolidated UI / CSS Overrides

- **Local file**: `packages/client/ui-theme/src/styles/local-overrides.css`
- **Upstream hook**: `packages/client/ui-theme/src/client/styles.ts` (`import '../styles/local-overrides.css'`)
- **What it changes**:
  1. **Disable mobile tap highlight**: sets `* { -webkit-tap-highlight-color: transparent; }` globally.
  2. **Mobile Settings modal `100dvh` height**: overrides `[data-shortcut-modal='settings'][role='dialog']` height with `100dvh` inside `@supports (height: 100dvh)` so mobile browser toolbars do not clip the dialog. Specificity `(0, 2, 0)` beats `.panel` `(0, 1, 0)` while still yielding to upstream's narrow-browser `@media (max-width: 767px)` `height: 100%` rule `(0, 3, 1)`.
  3. **Taller hero composer input**: raises `[data-conversation-content][data-content-phase='hero'] [data-composer-input]` `min-height` from `52px` to `60px` so larger content fonts keep breathing room below two lines.
  4. **Wider active session title in header breadcrumbs**: raises the current breadcrumb `max-width` to `480px` and the active subagent switcher button `max-width` to `504px` via `[data-conversation-header-leading] ~ div nav > span:last-child ...`. Ancestor breadcrumbs and ancestor subagent switchers automatically retain upstream's `220px` / `244px` caps.
  5. **Sidebar scroll fix CSS**: companion styles for Customization #7 (see below).
  6. **Desktop Plugin Manager phantom scroll fix**: switches `section[data-plugin-panel]` from `inline-size` to `size` containment and overrides the Plugin Manager sidebar (`nav[aria-busy]`), mobile list (`nav[aria-busy][data-mobile]`), and empty landing pane (`div[data-empty]`) from `100dvh` to `100cqh`, eliminating the ~40px phantom vertical scroll caused by the Windows/Linux Electron titlebar padding on `.frame` when a plugin page does not overflow.
- **How to revert**: Delete individual sections from `local-overrides.css`; if all sections are retired, delete `local-overrides.css` and remove its 1-line import from `packages/client/ui-theme/src/client/styles.ts`.

---

### 2. Full-Width Mobile Sidebar Drawer

- **Upstream hook**: `packages/client/ui-layout/src/client/AppFrame.tsx`
- **What it changes**: Sets `const sidebarWidth = drawer ? viewport : cols.sidebar` instead of capping the drawer at `Math.min(layoutInfo.sidebar || SIDEBAR_DEFAULT, Math.max(0, viewport - 48))`, so the mobile sidebar drawer uses the full viewport width.
- **How to revert**: Restore the upstream 3-line `sidebarWidth` calculation in `AppFrame.tsx`.

---

### 3. Windows Desktop Identity & Window Icon

- **Local file**: `apps/desktop/src/local-windows-identity.ts`
- **Upstream hook**: `apps/desktop/src/main.ts` (1 import + `await installWindowsDesktopIdentity()` as the first line of `main()`)
- **What it changes**: On `win32`, sets `app.setAppUserModelId(...)` (`com.deepseek.harness.development` in dev, or `dshDesktopAppId` from `package.json` when packaged) and registers a `browser-window-created` listener that applies `icon-windows.png` / `icon.png` to every created Electron `BrowserWindow` (including welcome and auth windows), detaching the listener on `will-quit`.
- **Why isolated**: Keeps upstream's `development`, `manifest`, and `applicationIconPath` declarations untouched at their original lines inside `apps/desktop/src/main.ts`.
- **How to revert**: Remove the 2 lines in `apps/desktop/src/main.ts` and delete `apps/desktop/src/local-windows-identity.ts`.

---

### 4. Unified Desktop + Web Launch (`desktop-host`)

- **Local file**: `apps/desktop-host/src/local-web-exposure.ts`
- **Upstream hook**: `apps/desktop-host/src/index.ts` (1 import, `createDesktopWebExposure(process.env)`, `args: webExposure.args`, `await webExposure.cleanup()` in `stop()`, and `webExposure.readyCallback(ctx, url, canPublish)` on `process.send`)
- **What it changes**: Allows a single running Desktop Host process to also serve external Web clients:
  - `DSH_DESKTOP_WEB_PORT`: bind port (`0`–`65535`, defaults to `0`).
  - `DSH_DESKTOP_WEB_PUBLIC_URL`: forwarded as `--public-url` and used to compute `tokenUrl`.
  - `DSH_DESKTOP_WEB_TRUSTED_HOSTS`: whitespace/comma-separated list forwarded as `--trusted-host`.
  - `DSH_DESKTOP_WEB_STATE_FILE`: path where an atomic JSON state file (`{ pid, ppid, port, url, localTokenUrl, tokenUrl }`) is written once Electron acknowledges `ready` (with Windows transient rename retries), and removed on `ctx` disposal or `stop()` only if `pid` still matches `process.pid`.
  - When none of these environment variables are set, `args` matches upstream's exact `['--no-open', '--host', '127.0.0.1', '--port', '0']` and the state-file hooks are no-ops.
- **How to revert**: Remove the 5 single-line hooks in `apps/desktop-host/src/index.ts` and delete `apps/desktop-host/src/local-web-exposure.ts`.

---

### 5. Hide Right-Sidebar Browser Guide & Shortcut on Web Clients

- **Local file**: `packages/client/ui-sidebar-browser/src/client/local-web-carrier-filter.ts`
- **Upstream hook**: `packages/client/ui-sidebar-browser/src/client/index.ts` (1 import, 1 early `return` inside `ctx.inject(['shortcuts'], ...)`, and `filterBrowserTabDefinition(...)` wrapping `ctx.sidebarRightTabs.register(...)`)
- **What it changes**: Under unified Desktop + Web launch, the `desktop` profile serves `ui-sidebar-browser` to external Web browsers as well as Electron. Because a Web carrier has no Electron `<webview>` (iframes cannot frame most sites and cannot load `http://` from an `https:` page), this hook omits the `browser.new` shortcut and clears `guide: []` whenever `globalThis.dshDesktop?.protocolVersion === 1 && .browser` is absent. Saved browser tabs and delegated chat links continue to render via iframe.
- **How to revert**: Remove the 3 single-line hooks in `packages/client/ui-sidebar-browser/src/client/index.ts` and delete `packages/client/ui-sidebar-browser/src/client/local-web-carrier-filter.ts`.

---

### 6. Unhide `session-search` Experimental Bundle

- **Upstream hook**: `packages/experimental/session-search/package.json`
- **What it changes**: Flips `dsh.bundle.listedByDefault` from `false` to `true` so `@deepseek-ai/dsh-experimental-session-search` appears directly in the Plugin Manager list without manual lookup.
- **How to revert**: Set `"listedByDefault": false` in `packages/experimental/session-search/package.json`.

---

### 7. Android Chrome Fractional-DPR Sidebar Scroll Fix

- **Local files**:
  - `packages/client/ui-sidebar/src/client/local-sidebar-scroll-fix.ts`
  - Section 5 of `packages/client/ui-theme/src/styles/local-overrides.css`
- **Upstream hook**: `packages/client/ui-sidebar/src/client/scroll-handoff.ts` (1 import, `isDrawerScrollport(viewport)` early return in wheel handler, and `attachSidebarScrollState(element)` / disposer inside `bindViewportRef`)
- **Problem & Root Cause**:
  On Android Chrome devices with fractional Device Scale Factor (e.g. DPR 2.625 or 2.75), opening the sidebar drawer and clicking "Show more sessions" eventually freezes the session list after scrolling ~118px past the top navigation links. Upstream nests `[data-sidebar-list-area]` (`max-height: 100cqh`) inside `[data-sidebar-scrollport]` (`container-type: scroll-state`) and locks `.listArea` at `overflow-y: hidden` via `@container scroll-state(scrollable: bottom)`. Under real zoom-for-DSF scaling, Chromium's compositor (`cc`) touch clamp (`floor(118 * 2.75) = 324` physical px) stops 1 physical pixel short of Blink's `PaintLayerScrollableArea::MaximumScrollOffset()` (`325` physical px). Because `ScrollStateQuerySnapshot::UpdateSnapshot` uses strict `offset.y() < max_offset.y()` with zero tolerance, `scrollable: bottom` stays true forever and `.listArea` never unlocks.
- **Fix (Options A + B shipped together)**:
  - **Option B (non-drawer two-scroller layout)**: `local-sidebar-scroll-fix.ts` watches `scroll`, `ResizeObserver`, and `MutationObserver` on `[data-sidebar-scrollport]` with a `< 1px` tolerance matching `scroll-handoff.ts`, toggling `data-sidebar-scroll-locked` (never inside the drawer). Higher-specificity rules in `local-overrides.css` override the strict `@container scroll-state` query so macOS translucent vibrancy clipping is preserved without sub-pixel stalls on fractional-DPR/zoomed screens.
  - **Option A (mobile drawer single-scroller layout)**: Inside `[data-sidebar-drawer]`, `local-overrides.css` removes the `100cqh` cap on `WorkspaceBrowser`, sets `[data-sidebar-list-area]` to `overflow: visible`, pins `[data-sidebar-workspace-header]` as `position: sticky; top: 0` with `var(--dsw-specific-sidebar-fill)`, and adds `overscroll-behavior-y: contain` on `[data-sidebar-scrollport]`. `scroll-handoff.ts` skips wheel interception when `isDrawerScrollport(viewport)` is true, giving touch users one continuous native inertial fling across navigation and all sessions.
- **How to revert**: Remove the 3 hooks in `packages/client/ui-sidebar/src/client/scroll-handoff.ts`, delete `packages/client/ui-sidebar/src/client/local-sidebar-scroll-fix.ts`, and delete section 5 from `packages/client/ui-theme/src/styles/local-overrides.css`.

---

### 8. Per-Task & Global Default Model Selection for Scheduled Jobs

- **Local files**:
  - `packages/schedule/schedule/src/local-model-selection.ts`
  - `packages/client/ui-schedule/src/client/local-model-select.tsx`
  - `packages/client/ui-schedule/src/client/local-model-select.module.css`
  - `packages/client/ui-schedule/src/client/locales/local-model-select.ts`
- **Upstream hooks**:
  - `packages/schedule/schedule/src/types.ts` — export `ScheduleModelSelection` and add optional `modelSelection` to `ScheduleCatalogEntry`, `ScheduleCreateRequest`, and `SchedulePatch` (`null` clears).
  - `packages/schedule/schedule/src/storage.ts` — add optional `modelSelection: scheduleModelSelectionSchema.optional()` on `scheduleTaskSchema` (keeps `scheduleDomain` at version `2` so untouched tasks stay identical to upstream and never collide with a future upstream v3).
  - `packages/schedule/schedule/src/index.ts` — add optional `defaultModel` to `ScheduleService.Config` (fallback when a task specifies none) and wire `normalizeScheduleModelSelection` / `patchedModelSelection` through `create`, `revisedTask`, and `entry`.
  - `packages/schedule/schedule/src/runtime.ts` — own `ScheduleModelEnforcer`, split due recurring `session` batches by effective model key so differently-configured tasks do not merge, prepare/arm deliveries by `messageId`, and dispose on shutdown.
  - `packages/schedule/tool-schedule/src/index.ts` — omit `modelSelection` in `modelTask()` so the existing `additionalProperties: false` model-facing tool output schemas stay untouched.
  - `packages/client/ui-schedule/src/client/index.ts` — add `loadModelCatalog: () => loadScheduleModelCatalog(ctx)` on `detail.hostActions`.
  - `packages/client/ui-schedule/src/client/TaskDetail.tsx` — declare optional `loadModelCatalog` on `HostTaskActions`, forward `modelSelection` on manual create, and pass `loadModelCatalog` into `TaskEditorFields`.
  - `packages/client/ui-schedule/src/client/TaskEditorFields.tsx` — add optional `modelSelection` on `TaskEditorDraft`, seed/patch/reapply it, and render `<ScheduleModelRows ... />` inside `.ruleRows`.
- **How it works**:
  - **Precedence**: `task.modelSelection ?? config.defaultModel` (when neither is set, scheduled jobs inherit the Session / Host default model unchanged).
  - **Delivery & restoration**: For `new` / `new_once` targets while idle, `agent.model.select(...)` runs immediately before `agent.followup(message)` so the selection flushes durably with the reminder. Every delivery is also armed by `messageId` on `agent/inbox/claimed` (synchronously before `ReactLoopAgent.preStep()` reads `agent.model.current()`), so busy Sessions are never hijacked mid-turn; for existing `session` targets, the previous selection is restored on `turn/end` unless the user manually switched models mid-turn.
  - **UI**: `ScheduleModelRows` reads the model catalog through `ctx.get('remote.session')` and renders a searchable **Model** selector (plus **Reasoning effort** when the selected model advertises efforts or carries a saved effort) using the existing `RuleSelectRow` component and EN/ZH copy in `locales/local-model-select.ts`. The menu uses `local-model-select.module.css` (`height: fit-content` with the zone menu's 420px cap) instead of the zone inventory's fixed-height class, so short model lists leave no empty card below them.
- **How to revert**: Remove the hooks in the 8 upstream files listed above and delete the 3 `local-*` files.

---

## Repository & Local Environment Settings (No Upstream Diff)

These settings live outside git history (GitHub repo settings or untracked local files) so they never conflict with upstream `.github/workflows/` or `lefthook.yml`:

- **GitHub Actions disabled on fork (`Hayden2018/deepseek-harness`)**: Actions are disabled at the repository level (`gh api -X PUT repos/Hayden2018/deepseek-harness/actions/permissions -F enabled=false`) to prevent upstream cron/push/PR workflows (which depend on upstream secrets, private actions, and self-hosted runners) from firing false-positive failure emails. Re-enable in GitHub **Settings → Actions → General** or with `-F enabled=true`.
- **Local Lefthook overrides (`lefthook-local.yml`, excluded via `.git/info/exclude`)**: Skips `pre-merge-commit` and `pre-push` (`pnpm run typecheck`) while keeping `pre-commit` hooks (staged `oxlint`, whitespace, etc.) active across `pnpm install` runs. On a fresh clone, recreate `lefthook-local.yml` with `skip: true` under `pre-merge-commit` and `pre-push` and add `lefthook-local.yml` to `.git/info/exclude`.

---

## Updating Against Upstream `master`

```sh
git fetch origin
git rebase origin/master   # or: git merge origin/master
```

If a conflict ever appears in one of the upstream hook files, re-apply the corresponding minimal hook from the table above; none of the `local-*` files or `LOCAL_CHANGES.md` will conflict with upstream.
