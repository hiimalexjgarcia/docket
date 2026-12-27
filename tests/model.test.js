import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
    canToggleTask,
    collectAllTags,
    filterProjects,
    formatDate,
    isOverdue,
    mergeProjects,
    normalizeProject,
    normalizeProjects,
    parseBackup,
    parseDate,
    parseTagsInput,
    projectProgress,
    removeTaskFromProject,
    serializeBackup,
    sortProjects,
    validateTaskMutation,
    wouldCreateCycle
} from '../js/model.js';

describe('dates', () => {
    it('parses valid ISO calendar dates and rejects invalid ones', () => {
        const valid = parseDate('2026-04-15');
        assert.ok(valid instanceof Date);
        assert.equal(valid.getFullYear(), 2026);
        assert.equal(valid.getMonth(), 3);
        assert.equal(valid.getDate(), 15);

        assert.equal(parseDate('2026-02-30'), null);
        assert.equal(parseDate('2026-13-01'), null);
        assert.equal(parseDate('2026-4-5'), null);
        assert.equal(parseDate(''), null);
        assert.equal(parseDate(null), null);
    });

    it('formats dates with fallback for empty or invalid values', () => {
        assert.equal(formatDate(''), 'No due date');
        assert.equal(formatDate('not-a-date'), 'not-a-date');
        assert.match(formatDate('2026-05-01', 'en-US'), /May\s+1,\s+2026/);
    });

    it('computes overdue status relative to local midnight and ignores completed projects', () => {
        const reference = new Date(2026, 5, 10, 15, 30);

        assert.equal(isOverdue({ status: 'active', dueDate: '2026-06-09' }, reference), true);
        assert.equal(isOverdue({ status: 'active', dueDate: '2026-06-10' }, reference), false);
        assert.equal(isOverdue({ status: 'active', dueDate: '2026-06-11' }, reference), false);
        assert.equal(isOverdue({ status: 'completed', dueDate: '2026-01-01' }, reference), false);
        assert.equal(isOverdue({ status: 'active', dueDate: '' }, reference), false);
        assert.equal(isOverdue({ status: 'active', dueDate: '2026-02-30' }, reference), false);
    });
});

describe('normalization and invariants', () => {
    it('rejects projects without a non-empty string title', () => {
        assert.equal(normalizeProject(null), null);
        assert.equal(normalizeProject({}), null);
        assert.equal(normalizeProject({ title: '   ' }), null);
        assert.equal(normalizeProject({ title: 123 }), null);
    });

    it('trims fields, deduplicates tags, strips self/dangling deps, and deduplicates task IDs', () => {
        const project = normalizeProject({
            id: 'proj-1',
            title: '  Demo  ',
            description: 'Notes',
            dueDate: ' 2026-07-01 ',
            status: 'unknown',
            tags: [' work ', 'work', '', 42, 'idea'],
            collapsed: 1,
            tasks: [
                { id: 't1', title: ' First ', completed: false, dependsOn: ['t1', 'missing'] },
                { id: 't1', title: 'Second', completed: false, dependsOn: ['t1'] },
                { id: 't2', title: '   ', completed: false, dependsOn: [] },
                { title: 123 }
            ]
        });

        assert.equal(project.id, 'proj-1');
        assert.equal(project.title, 'Demo');
        assert.equal(project.dueDate, '2026-07-01');
        assert.equal(project.status, 'active');
        assert.deepEqual(project.tags, ['work', 'idea']);
        assert.equal(project.collapsed, true);
        assert.equal(project.tasks.length, 3);
        assert.equal(project.tasks[0].title, 'First');
        assert.deepEqual(project.tasks[0].dependsOn, []);
        assert.notEqual(project.tasks[1].id, project.tasks[0].id);
        assert.deepEqual(project.tasks[1].dependsOn, ['t1']);
        assert.equal(project.tasks[2].title, 'Untitled task');
    });

    it('breaks 2-node and 3-node cycles deterministically', () => {
        const twoNode = normalizeProject({
            title: 'Two node',
            tasks: [
                { id: 'a', title: 'A', completed: false, dependsOn: ['b'] },
                { id: 'b', title: 'B', completed: false, dependsOn: ['a'] }
            ]
        });
        assert.equal(wouldCreateCycle(twoNode, 'a', twoNode.tasks[0].dependsOn), false);
        assert.equal(wouldCreateCycle(twoNode, 'b', twoNode.tasks[1].dependsOn), false);
        assert.deepEqual(twoNode.tasks[0].dependsOn, ['b']);
        assert.deepEqual(twoNode.tasks[1].dependsOn, []);

        const threeNode = normalizeProject({
            title: 'Three node',
            tasks: [
                { id: 'a', title: 'A', completed: false, dependsOn: ['b'] },
                { id: 'b', title: 'B', completed: false, dependsOn: ['c'] },
                { id: 'c', title: 'C', completed: false, dependsOn: ['a'] }
            ]
        });
        assert.deepEqual(threeNode.tasks[0].dependsOn, ['b']);
        assert.deepEqual(threeNode.tasks[1].dependsOn, ['c']);
        assert.deepEqual(threeNode.tasks[2].dependsOn, []);
    });

    it('repairs transitive completed-depends-on-unfinished inconsistencies', () => {
        const project = normalizeProject({
            title: 'Chain',
            tasks: [
                { id: 'c', title: 'C', completed: true, dependsOn: ['b'] },
                { id: 'b', title: 'B', completed: true, dependsOn: ['a'] },
                { id: 'a', title: 'A', completed: false, dependsOn: [] }
            ]
        });

        assert.equal(project.tasks.find((t) => t.id === 'a').completed, false);
        assert.equal(project.tasks.find((t) => t.id === 'b').completed, false);
        assert.equal(project.tasks.find((t) => t.id === 'c').completed, false);
    });

    it('deduplicates duplicate project IDs in normalizeProjects', () => {
        const projects = normalizeProjects([
            { id: 'dup', title: 'One' },
            { id: 'dup', title: 'Two' },
            null
        ]);
        assert.equal(projects.length, 2);
        assert.equal(projects[0].id, 'dup');
        assert.notEqual(projects[1].id, 'dup');
    });

    it('parses comma-separated tags', () => {
        assert.deepEqual(parseTagsInput(' work, personal, work , , idea '), ['work', 'personal', 'idea']);
        assert.deepEqual(parseTagsInput(''), []);
    });
});

describe('dependency graph and mutations', () => {
    it('detects self, 2-node, and 3-node cycles while allowing diamond DAGs', () => {
        const project = {
            tasks: [
                { id: 'a', title: 'A', completed: false, dependsOn: [] },
                { id: 'b', title: 'B', completed: false, dependsOn: ['a'] },
                { id: 'c', title: 'C', completed: false, dependsOn: ['a'] },
                { id: 'd', title: 'D', completed: false, dependsOn: ['b', 'c'] }
            ]
        };

        assert.equal(wouldCreateCycle(project, 'a', ['a']), true);
        assert.equal(wouldCreateCycle(project, 'a', ['b']), true);
        assert.equal(wouldCreateCycle(project, 'a', ['d']), true);
        assert.equal(wouldCreateCycle(project, 'd', ['b', 'c']), false);
        assert.equal(wouldCreateCycle(project, 'new', ['b', 'c', 'd']), false);
    });

    it('blocks completing tasks with unmet deps and locks reopening tasks with completed dependents', () => {
        const a = { id: 'a', title: 'A', completed: true, dependsOn: [] };
        const b = { id: 'b', title: 'B', completed: true, dependsOn: ['a'] };
        const c = { id: 'c', title: 'C', completed: false, dependsOn: ['b'] };
        const d = { id: 'd', title: 'D', completed: false, dependsOn: ['c'] };
        const project = { tasks: [a, b, c, d] };

        assert.deepEqual(canToggleTask(project, a, false), {
            ok: false,
            reason: 'locked',
            blockers: [b]
        });
        assert.deepEqual(canToggleTask(project, d, true), {
            ok: false,
            reason: 'blocked',
            blockers: [c]
        });
        assert.deepEqual(canToggleTask(project, c, true), { ok: true });
        assert.deepEqual(canToggleTask(project, b, false), { ok: true });
    });

    it('validates task mutations', () => {
        const a = { id: 'a', title: 'A', completed: true, dependsOn: [] };
        const b = { id: 'b', title: 'B', completed: false, dependsOn: [] };
        const c = { id: 'c', title: 'C', completed: false, dependsOn: ['b'] };
        const project = { tasks: [a, b, c] };

        assert.equal(
            validateTaskMutation(project, { taskId: 'x', title: '   ', dependencyIds: [] }).ok,
            false
        );
        assert.equal(
            validateTaskMutation(project, { taskId: 'b', title: 'B', dependencyIds: ['c'], existingTask: b }).ok,
            false
        );
        assert.equal(
            validateTaskMutation(project, { taskId: 'a', title: 'A', dependencyIds: ['b'], existingTask: a }).ok,
            false
        );

        const valid = validateTaskMutation(project, {
            taskId: 'a',
            title: '  A updated ',
            dependencyIds: ['a'],
            existingTask: a
        });
        assert.deepEqual(valid, { ok: true, title: 'A updated', dependencyIds: [] });
    });

    it('removes a task without mutating input and reports affected dependents', () => {
        const project = {
            tasks: [
                { id: 'a', title: 'A', completed: true, dependsOn: [] },
                { id: 'b', title: 'B', completed: false, dependsOn: ['a'] },
                { id: 'c', title: 'C', completed: false, dependsOn: [] }
            ]
        };

        const result = removeTaskFromProject(project, 'a');
        assert.equal(result.removed.id, 'a');
        assert.deepEqual(result.affectedDependents.map((t) => t.id), ['b']);
        assert.deepEqual(result.tasks.map((t) => t.id), ['b', 'c']);
        assert.deepEqual(result.tasks[0].dependsOn, []);

        assert.equal(project.tasks.length, 3);
        assert.deepEqual(project.tasks[1].dependsOn, ['a']);
    });
});

describe('search, filtering, and sorting', () => {
    const sample = [
        {
            id: 'p1',
            title: 'Gamma',
            description: 'Home renovation notes',
            dueDate: '2026-08-10',
            tags: ['home', 'Urgent'],
            tasks: [
                { id: 't1', title: 'Paint kitchen', completed: true, dependsOn: [] },
                { id: 't2', title: 'Install lights', completed: false, dependsOn: [] }
            ]
        },
        {
            id: 'p2',
            title: 'Alpha',
            description: 'Quarterly planning',
            dueDate: '',
            tags: ['work'],
            tasks: []
        },
        {
            id: 'p3',
            title: 'Beta',
            description: 'Launch checklist',
            dueDate: '2026-07-01',
            tags: ['work', 'home'],
            tasks: [
                { id: 't3', title: 'Verify build', completed: true, dependsOn: [] }
            ]
        }
    ];

    it('computes progress percentage', () => {
        assert.equal(projectProgress(sample[0]), 50);
        assert.equal(projectProgress(sample[1]), 0);
        assert.equal(projectProgress(sample[2]), 100);
    });

    it('collects unique tags sorted case-insensitively', () => {
        assert.deepEqual(collectAllTags(sample), ['home', 'Urgent', 'work']);
    });

    it('filters by title, description, tags, task titles, and exact tag', () => {
        assert.deepEqual(filterProjects(sample, { query: 'alpha' }).map((p) => p.id), ['p2']);
        assert.deepEqual(filterProjects(sample, { query: 'renovation' }).map((p) => p.id), ['p1']);
        assert.deepEqual(filterProjects(sample, { query: 'urgent' }).map((p) => p.id), ['p1']);
        assert.deepEqual(filterProjects(sample, { query: 'verify build' }).map((p) => p.id), ['p3']);
        assert.deepEqual(filterProjects(sample, { tag: 'home' }).map((p) => p.id), ['p1', 'p3']);
        assert.deepEqual(filterProjects(sample, { query: 'checklist', tag: 'work' }).map((p) => p.id), ['p3']);
    });

    it('sorts without mutating the input array', () => {
        const originalOrder = sample.map((p) => p.id);

        assert.deepEqual(sortProjects(sample, 'default').map((p) => p.id), ['p1', 'p2', 'p3']);
        assert.deepEqual(sortProjects(sample, 'due-asc').map((p) => p.id), ['p3', 'p1', 'p2']);
        assert.deepEqual(sortProjects(sample, 'due-desc').map((p) => p.id), ['p1', 'p3', 'p2']);
        assert.deepEqual(sortProjects(sample, 'title-asc').map((p) => p.id), ['p2', 'p3', 'p1']);
        assert.deepEqual(sortProjects(sample, 'progress-desc').map((p) => p.id), ['p3', 'p1', 'p2']);
        assert.deepEqual(sample.map((p) => p.id), originalOrder);
    });
});

describe('backup export, import, and merge', () => {
    it('round-trips the versioned backup envelope and accepts raw arrays', () => {
        const projects = normalizeProjects([
            {
                id: 'p1',
                title: 'Backup Test',
                description: 'Desc',
                dueDate: '2026-09-01',
                status: 'active',
                tags: ['ops'],
                tasks: [{ id: 't1', title: 'Task 1', completed: false, dependsOn: [] }]
            }
        ]);

        const json = serializeBackup(projects, new Date('2026-12-27T12:00:00.000Z'));
        const envelope = JSON.parse(json);
        assert.equal(envelope.app, 'Docket');
        assert.equal(envelope.version, 1);
        assert.equal(envelope.exportedAt, '2026-12-27T12:00:00.000Z');

        const parsedEnvelope = parseBackup(json);
        assert.equal(parsedEnvelope.ok, true);
        assert.equal(parsedEnvelope.skippedCount, 0);
        assert.deepEqual(parsedEnvelope.projects, projects);

        const parsedLegacy = parseBackup(JSON.stringify({ app: 'ProjectManager', version: 1, projects }));
        assert.equal(parsedLegacy.ok, true);
        assert.deepEqual(parsedLegacy.projects, projects);

        const parsedArray = parseBackup(JSON.stringify(projects));
        assert.equal(parsedArray.ok, true);
        assert.equal(parsedArray.projects.length, 1);
    });

    it('rejects malformed, wrong-schema, empty, and all-invalid backups', () => {
        assert.equal(parseBackup('').ok, false);
        assert.equal(parseBackup('{bad json').ok, false);
        assert.equal(parseBackup('{"foo": 123}').ok, false);
        assert.equal(parseBackup('{"projects": []}').ok, false);
        assert.equal(parseBackup('[{"title": "  "}]').ok, false);
    });

    it('reports skipped invalid entries in a partially valid backup', () => {
        const result = parseBackup(JSON.stringify({
            projects: [{ id: 'ok', title: 'Valid' }, { title: '' }, null]
        }));
        assert.equal(result.ok, true);
        assert.equal(result.projects.length, 1);
        assert.equal(result.skippedCount, 2);
    });

    it('merges imported projects and regenerates colliding IDs without mutating originals', () => {
        const existing = normalizeProjects([{ id: 'same', title: 'Existing' }]);
        const imported = normalizeProjects([
            { id: 'same', title: 'Imported 1', tags: ['a'], tasks: [{ id: 't1', title: 'T1', completed: false, dependsOn: [] }] },
            { id: 'unique', title: 'Imported 2' }
        ]);

        const merged = mergeProjects(existing, imported);
        assert.equal(merged.length, 3);
        assert.equal(merged[0].id, 'same');
        assert.notEqual(merged[1].id, 'same');
        assert.equal(merged[2].id, 'unique');

        merged[1].tags.push('mutated');
        assert.deepEqual(imported[0].tags, ['a']);
    });
});
