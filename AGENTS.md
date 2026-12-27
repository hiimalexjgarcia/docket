# AGENTS.md

Guidance for coding agents working in the **Docket** repository.

## Project Overview

Docket is a client-side personal project and task manager built with vanilla HTML, CSS, and ES modules (`"type": "module"` in `package.json`). It has zero runtime dependencies, uses Vite 8 (`vite` as the sole `devDependency`) for development and bundling, and persists all state in browser `localStorage` under the key `pm.projects.v1` (kept for backward compatibility).

## Repository Layout

```text
index.html             App shell, views (#dashboardView, #completedView), native <dialog> modals, and <template> definitions
css/styles.css         Custom properties, layout, component styles, and responsive breakpoint (max-width: 768px)
js/model.js            Pure, DOM-free domain logic (dates, normalization, DAG dependencies, filtering, sorting, backup JSON)
js/storage.js          localStorage load/save wrapper returning structured { projects, error } / { ok, error } results
js/app.js              DOM rendering, hash routing, dialogs, notifications, event delegation, and cross-tab sync
tests/model.test.js    Unit tests for js/model.js (node:test + node:assert/strict)
tests/storage.test.js  Unit tests for js/storage.js using an in-memory mock Storage
vite.config.js         Vite config (base: './' for relative asset paths)
README.md              User-facing overview, setup, test, and build docs
docs/                  Historical deepseek-r1:8b transcript and postmortem (not loaded by the app; leave untouched unless asked)
dist/                  Production build output (gitignored)
```

## Commands

- `npm install` — install `devDependencies` (Vite).
- `npm run dev` — start the Vite dev server. Opening `index.html` directly from disk is unsupported because the app uses ES modules.
- `npm test` — run unit tests via Node's built-in test runner (`node --test`).
- `npm run build` — build production output to `dist/` with relative `./assets/` paths (`base: './'`).
- `npm run preview` — serve `dist/` locally for manual checks.
- `node --check js/model.js && node --check js/storage.js && node --check js/app.js && node --check vite.config.js` — fast syntax check.

Note: there is no linter or formatter configured in this repo. Match existing formatting (4-space indentation, single quotes in JS, semicolons).

## Architecture & Conventions

### Dependencies & Module Boundaries
- **Zero runtime dependencies**: prefer standard Web Platform APIs (`<dialog>`, `<template>`, `localStorage`, `crypto.randomUUID`, `Blob`, `URL.createObjectURL`) and built-in Node modules (`node:test`, `node:assert/strict`).
- **Keep `js/model.js` pure and DOM-free**: do not reference `document`, `window`, or `localStorage` so domain rules stay directly unit-testable in Node.
- **Keep `js/storage.js` injectable**: `loadProjects(storage)` and `saveProjects(projects, storage)` default to `globalThis.localStorage` so tests can pass in-memory mocks.
- **No redundant IIFE in ES modules**: `js/app.js` is loaded with `<script type="module">`, which is already strict and module-scoped.

### Security (XSS)
- Never use `innerHTML`, `outerHTML`, or `insertAdjacentHTML`.
- Always render user-controlled data via `textContent`, `<template>` cloning, and explicit DOM element creation.

### Data Model & Invariants (`pm.projects.v1`)
- Preserve backward compatibility with the persisted project shape:
  ```js
  {
    id, title, description, dueDate,
    status: 'active' | 'completed',
    tags: string[],
    tasks: [{ id, title, completed: boolean, dependsOn: string[] }],
    collapsed: boolean
  }
  ```
- Preserve JSON backup compatibility in `serializeBackup` / `parseBackup`: versioned envelope `{ app: 'Docket', version: 1, exportedAt, projects }`, legacy `ProjectManager` envelopes, plus raw-array import fallback.
- Maintain task dependency invariants on both mutation (`validateTaskMutation`, `canToggleTask`) and load/import (`sanitizeTaskGraph` via `normalizeProject`):
  - Unique project and task IDs (regenerate on collision).
  - No self-dependencies, dangling task IDs, or dependency cycles (DAG).
  - Completion invariant: no completed task may depend on an unfinished task (blocked tasks cannot be completed; completed tasks with completed dependents cannot be reopened).
- Keep `parseDate` strict `YYYY-MM-DD` local-calendar parsing to avoid UTC timezone shifts and JavaScript `Date` rollover (e.g., rejecting `2026-02-30`).
- Use `removeTaskFromProject` when deleting tasks and warn users in `#deleteTaskDialog` when downstream tasks depend on the deleted task.

### UI, CSS & Accessibility Pitfalls
- Avoid inline `style` attributes in `index.html`; place rules in `css/styles.css`.
- Because `* { margin: 0; }` resets native `<dialog>` centering, keep `margin: auto;` on `.dialog`.
- Keep `align-items: start;` on `.projects-grid` so collapsed project cards do not stretch to match taller neighbors.
- Preserve keyboard focus rings: use `:focus:not(:focus-visible) { outline: none; }` instead of clearing `outline` on `:focus`.
- The base `button` rule sets `padding`, `color`, and `font-weight`; custom buttons (`.tag`, `.header-btn`, `.notice-close`, `.btn-secondary`) must explicitly override `background`, `color`, and `padding`.
- Keep `pointerdown` + `click` target checks for `<dialog>` backdrop dismissal so drag-selecting text inside a modal does not close it when releasing over the backdrop.
- Keep `#dashboard` / `#completed` hash routing (`viewFromHash`, `hashchange`), `#appNotice` persistence error surfacing, and cross-tab `storage` event dialog reconciliation intact.
- Keep `#projectToolbar` as a single DOM instance moved into the active view by `showView` (no duplicate element IDs).
- On mobile (`<= 768px`), `#navToggle` controls `#headerMenu` so both navigation links and Export/Import controls toggle together.
- Keep async file-read guards on `#importFile` (`importDialog.open` and active file match after `await file.text()`) and reset `importFile.value = ''` when opening `#importDialog` so re-selecting the same file still fires `change`.

## Verification Checklist

When making changes:
1. Add or update unit tests in `tests/model.test.js` and/or `tests/storage.test.js` for domain or persistence changes.
2. Run `npm test` and confirm all tests pass.
3. Run `node --check` on modified `.js` files.
4. Run `npm run build` and confirm `dist/index.html` references relative `./assets/` paths.
5. Check `js/` has no `innerHTML` usage (`grep -rn "innerHTML" js/`).
6. Verify `index.html` has balanced tags, unique IDs, and every `$('#...')` ID referenced in `js/app.js` exists in `index.html`.
