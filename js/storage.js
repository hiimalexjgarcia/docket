import { STORAGE_KEY, normalizeProjects } from './model.js';

export function loadProjects(storage = globalThis.localStorage) {
    try {
        const raw = storage.getItem(STORAGE_KEY);
        if (raw === null || raw === '') {
            return { projects: [], error: null };
        }

        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
            return {
                projects: [],
                error: 'Saved project data has an unexpected format and could not be loaded.'
            };
        }

        return { projects: normalizeProjects(parsed), error: null };
    } catch {
        return {
            projects: [],
            error: 'Could not read saved projects from browser storage.'
        };
    }
}

export function saveProjects(projects, storage = globalThis.localStorage) {
    try {
        storage.setItem(STORAGE_KEY, JSON.stringify(projects));
        return { ok: true, error: null };
    } catch {
        return {
            ok: false,
            error: 'Could not save changes to browser storage. Storage may be full or restricted.'
        };
    }
}
