import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { STORAGE_KEY } from '../js/model.js';
import { loadProjects, saveProjects } from '../js/storage.js';

function createMemoryStorage(initial = {}) {
    const data = new Map(Object.entries(initial));
    return {
        getItem(key) {
            return data.has(key) ? data.get(key) : null;
        },
        setItem(key, value) {
            data.set(key, String(value));
        }
    };
}

describe('storage', () => {
    it('returns empty array with no error when storage is empty', () => {
        const storage = createMemoryStorage();
        assert.deepEqual(loadProjects(storage), { projects: [], error: null });
    });

    it('round-trips saved projects through storage', () => {
        const storage = createMemoryStorage();
        const projects = [
            {
                id: 'p1',
                title: 'Alpha',
                description: 'Desc',
                dueDate: '2026-08-01',
                status: 'active',
                tags: ['work'],
                tasks: [{ id: 't1', title: 'Task 1', completed: false, dependsOn: [] }],
                collapsed: false
            }
        ];

        assert.deepEqual(saveProjects(projects, storage), { ok: true, error: null });
        assert.deepEqual(loadProjects(storage), { projects, error: null });
    });

    it('reports errors for corrupt JSON and non-array payloads', () => {
        const corrupt = createMemoryStorage({ [STORAGE_KEY]: '{not json' });
        const corruptResult = loadProjects(corrupt);
        assert.deepEqual(corruptResult.projects, []);
        assert.ok(corruptResult.error);

        const nonArray = createMemoryStorage({ [STORAGE_KEY]: '{"projects":[]}' });
        const nonArrayResult = loadProjects(nonArray);
        assert.deepEqual(nonArrayResult.projects, []);
        assert.ok(nonArrayResult.error);
    });

    it('handles throwing storage.getItem and storage.setItem gracefully', () => {
        const failing = {
            getItem() {
                throw new Error('SecurityError');
            },
            setItem() {
                const error = new Error('QuotaExceededError');
                error.name = 'QuotaExceededError';
                throw error;
            }
        };

        const loadResult = loadProjects(failing);
        assert.deepEqual(loadResult.projects, []);
        assert.ok(loadResult.error);

        const saveResult = saveProjects([], failing);
        assert.equal(saveResult.ok, false);
        assert.ok(saveResult.error);
    });
});
