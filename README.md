# Docket

A small project and task manager that stores everything in `localStorage`.
Built with [Vite](https://vite.dev/).

## Features

- Create, edit, collapse, complete/reopen, and delete projects with descriptions, due dates (with overdue highlighting), and tags
- Manage per-project tasks with dependency chains, cycle detection, and blocked/locked state enforcement
- Search projects/tags/tasks, filter by tag (toolbar dropdown or clickable card chips), and sort by due date, title, or progress
- Export and import JSON backups (merge or replace mode)
- Hash-routed views (`#dashboard` and `#completed`), cross-tab `localStorage` sync, and surfaced storage error notifications

## Development

```sh
npm install
npm run dev
```

Vite serves the app at the URL it prints, usually <http://localhost:5173>.

Opening `index.html` directly from disk is no longer supported because the app
uses ES modules and must be served over HTTP.

## Tests

```sh
npm test
```

Runs the built-in Node test suite (`node --test`) for domain logic and storage helpers.

## Production build

```sh
npm run build
npm run preview
```

The build is written to `dist/` with relative asset paths (`base: './'` in
`vite.config.js`). `npm run preview` serves the production build locally so
you can verify it.

## Project structure

```text
index.html        app markup, dialogs, and templates
css/styles.css    presentation and responsive layout
js/model.js       pure project, task, dependency, filter, sort, and backup logic
js/storage.js     localStorage persistence wrapper
js/app.js         DOM rendering, routing, dialogs, and event handling
tests/            unit tests for model and storage modules
vite.config.js    Vite build configuration (relative asset base)
```
