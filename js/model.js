export const STORAGE_KEY = 'pm.projects.v1';
export const EXPORT_SCHEMA_VERSION = 1;

export function uid() {
    return globalThis.crypto?.randomUUID?.()
        ?? ('p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10));
}

export function parseDate(value) {
    if (typeof value !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);

    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) {
        return null;
    }

    return date;
}

export function formatDate(value, locale = undefined) {
    const date = parseDate(value);
    return date
        ? date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })
        : value || 'No due date';
}

export function isOverdue(project, referenceDate = new Date()) {
    const dueDate = parseDate(project.dueDate);
    if (project.status === 'completed' || !dueDate) return false;

    const today = new Date(
        referenceDate.getFullYear(),
        referenceDate.getMonth(),
        referenceDate.getDate()
    );
    return dueDate < today;
}

export function findProject(projects, id) {
    return projects.find((project) => project.id === id);
}

export function findTask(project, id) {
    return project.tasks.find((task) => task.id === id);
}

export function taskDependencies(project, task) {
    return task.dependsOn.map((id) => findTask(project, id)).filter(Boolean);
}

export function unmetDependencies(project, task) {
    return taskDependencies(project, task).filter((dependency) => !dependency.completed);
}

export function completedDependents(project, task) {
    return project.tasks.filter((item) => (
        item.id !== task.id && item.completed && item.dependsOn.includes(task.id)
    ));
}

export function dependentTasks(project, taskId) {
    return project.tasks.filter((item) => (
        item.id !== taskId && item.dependsOn.includes(taskId)
    ));
}

export function wouldCreateCycle(project, taskId, dependencyIds) {
    const byId = new Map(project.tasks.map((task) => [task.id, task]));

    const reachesTask = (id, seen) => {
        if (id === taskId) return true;
        if (seen.has(id)) return false;
        seen.add(id);

        const task = byId.get(id);
        return Boolean(task) && task.dependsOn.some((nextId) => reachesTask(nextId, seen));
    };

    return dependencyIds.some((id) => reachesTask(id, new Set()));
}

export function projectProgress(project) {
    if (!project.tasks.length) return 0;
    const doneCount = project.tasks.filter((task) => task.completed).length;
    return Math.round((doneCount / project.tasks.length) * 100);
}

export function parseTagsInput(value) {
    if (typeof value !== 'string') return [];
    return [...new Set(value.split(',').map((tag) => tag.trim()).filter(Boolean))];
}

function reachesAccepted(accepted, startId, targetId, seen = new Set()) {
    if (startId === targetId) return true;
    if (seen.has(startId)) return false;
    seen.add(startId);

    const deps = accepted.get(startId);
    return Boolean(deps) && deps.some((nextId) => reachesAccepted(accepted, nextId, targetId, seen));
}

export function sanitizeTaskGraph(tasks) {
    const taskIds = new Set(tasks.map((task) => task.id));
    const accepted = new Map(tasks.map((task) => [task.id, []]));

    const sanitized = tasks.map((task) => {
        const rawDeps = Array.isArray(task.dependsOn)
            ? [...new Set(task.dependsOn.filter((id) => typeof id === 'string' && id && id !== task.id && taskIds.has(id)))]
            : [];

        const validDeps = [];
        for (const depId of rawDeps) {
            if (!reachesAccepted(accepted, depId, task.id)) {
                validDeps.push(depId);
                accepted.get(task.id).push(depId);
            }
        }

        return {
            id: task.id,
            title: task.title,
            completed: Boolean(task.completed),
            dependsOn: validDeps
        };
    });

    const byId = new Map(sanitized.map((task) => [task.id, task]));
    let changed = true;
    while (changed) {
        changed = false;
        for (const task of sanitized) {
            if (!task.completed) continue;
            const hasUnfinishedDep = task.dependsOn.some((depId) => {
                const dep = byId.get(depId);
                return dep && !dep.completed;
            });
            if (hasUnfinishedDep) {
                task.completed = false;
                changed = true;
            }
        }
    }

    return sanitized;
}

export function normalizeProject(raw) {
    if (!raw || typeof raw.title !== 'string' || !raw.title.trim()) return null;

    const status = raw.status === 'completed' ? 'completed' : 'active';
    const tags = Array.isArray(raw.tags) ? raw.tags : [];
    const rawTasks = Array.isArray(raw.tasks) ? raw.tasks : [];

    const seenTaskIds = new Set();
    const normalizedTasks = rawTasks
        .filter((task) => task && typeof task.title === 'string')
        .map((task) => {
            let id = typeof task.id === 'string' && task.id ? task.id : uid();
            while (seenTaskIds.has(id)) {
                id = uid();
            }
            seenTaskIds.add(id);

            return {
                id,
                title: task.title.trim() || 'Untitled task',
                completed: Boolean(task.completed),
                dependsOn: Array.isArray(task.dependsOn)
                    ? task.dependsOn.filter((depId) => typeof depId === 'string' && depId)
                    : []
            };
        });

    return {
        id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
        title: raw.title.trim(),
        description: typeof raw.description === 'string' ? raw.description : '',
        dueDate: typeof raw.dueDate === 'string' ? raw.dueDate.trim() : '',
        status,
        tags: [...new Set(tags.map((tag) => (typeof tag === 'string' ? tag.trim() : '')).filter(Boolean))],
        tasks: sanitizeTaskGraph(normalizedTasks),
        collapsed: Boolean(raw.collapsed)
    };
}

export function normalizeProjects(rawList) {
    if (!Array.isArray(rawList)) return [];

    const seenProjectIds = new Set();
    return rawList
        .map(normalizeProject)
        .filter(Boolean)
        .map((project) => {
            let id = project.id;
            while (seenProjectIds.has(id)) {
                id = uid();
            }
            seenProjectIds.add(id);
            return id === project.id ? project : { ...project, id };
        });
}

export function canToggleTask(project, task, nextCompleted) {
    if (nextCompleted) {
        const blockers = unmetDependencies(project, task);
        if (blockers.length > 0) {
            return { ok: false, reason: 'blocked', blockers };
        }
    } else {
        const blockers = completedDependents(project, task);
        if (blockers.length > 0) {
            return { ok: false, reason: 'locked', blockers };
        }
    }

    return { ok: true };
}

export function validateTaskMutation(project, { taskId, title, dependencyIds, existingTask = null }) {
    const trimmedTitle = typeof title === 'string' ? title.trim() : '';
    if (!trimmedTitle) {
        return { ok: false, error: 'Please enter a task title.' };
    }

    const cleanedDeps = [...new Set(
        (Array.isArray(dependencyIds) ? dependencyIds : [])
            .filter((id) => typeof id === 'string' && id && id !== taskId)
    )];

    if (wouldCreateCycle(project, taskId, cleanedDeps)) {
        return { ok: false, error: 'That dependency would create a loop between tasks.' };
    }

    if (existingTask && existingTask.completed) {
        const unfinished = cleanedDeps
            .map((id) => findTask(project, id))
            .filter((dependency) => dependency && !dependency.completed);

        if (unfinished.length > 0) {
            return { ok: false, error: 'A completed task cannot depend on unfinished tasks.' };
        }
    }

    return { ok: true, title: trimmedTitle, dependencyIds: cleanedDeps };
}

export function removeTaskFromProject(project, taskId) {
    const removed = findTask(project, taskId) || null;
    const affectedDependents = dependentTasks(project, taskId);
    const tasks = project.tasks
        .filter((item) => item.id !== taskId)
        .map((item) => ({
            ...item,
            dependsOn: item.dependsOn.filter((id) => id !== taskId)
        }));

    return { tasks, removed, affectedDependents };
}

export function collectAllTags(projects) {
    const tags = new Set();
    for (const project of projects) {
        for (const tag of project.tags) {
            tags.add(tag);
        }
    }
    return [...tags].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

export function filterProjects(projects, { query = '', tag = '' } = {}) {
    const normalizedQuery = query.trim().toLowerCase();

    return projects.filter((project) => {
        if (tag && !project.tags.includes(tag)) return false;
        if (!normalizedQuery) return true;

        return (
            project.title.toLowerCase().includes(normalizedQuery) ||
            project.description.toLowerCase().includes(normalizedQuery) ||
            project.tags.some((item) => item.toLowerCase().includes(normalizedQuery)) ||
            project.tasks.some((task) => task.title.toLowerCase().includes(normalizedQuery))
        );
    });
}

function compareTitles(a, b) {
    return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
}

export function sortProjects(projects, sortBy = 'default', referenceDate = new Date()) {
    void referenceDate;
    const copy = [...projects];

    switch (sortBy) {
        case 'due-asc':
            return copy.sort((a, b) => {
                const dateA = parseDate(a.dueDate);
                const dateB = parseDate(b.dueDate);
                if (dateA && dateB) return dateA - dateB || compareTitles(a, b);
                if (dateA) return -1;
                if (dateB) return 1;
                return compareTitles(a, b);
            });
        case 'due-desc':
            return copy.sort((a, b) => {
                const dateA = parseDate(a.dueDate);
                const dateB = parseDate(b.dueDate);
                if (dateA && dateB) return dateB - dateA || compareTitles(a, b);
                if (dateA) return -1;
                if (dateB) return 1;
                return compareTitles(a, b);
            });
        case 'title-asc':
            return copy.sort(compareTitles);
        case 'progress-desc':
            return copy.sort((a, b) => (
                projectProgress(b) - projectProgress(a) ||
                (Number(b.tasks.length > 0) - Number(a.tasks.length > 0)) ||
                compareTitles(a, b)
            ));
        case 'default':
        default:
            return copy;
    }
}

export function serializeBackup(projects, exportedAt = new Date()) {
    return JSON.stringify({
        app: 'Docket',
        version: EXPORT_SCHEMA_VERSION,
        exportedAt: exportedAt.toISOString(),
        projects
    }, null, 2);
}

export function parseBackup(jsonText) {
    if (typeof jsonText !== 'string' || !jsonText.trim()) {
        return { ok: false, error: 'The selected file is empty.' };
    }

    let parsed;
    try {
        parsed = JSON.parse(jsonText);
    } catch {
        return { ok: false, error: 'The selected file is not valid JSON.' };
    }

    let rawProjects;
    if (Array.isArray(parsed)) {
        rawProjects = parsed;
    } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.projects)) {
        rawProjects = parsed.projects;
    } else {
        return { ok: false, error: 'Unrecognized backup format. Expected a JSON array or an object with a "projects" array.' };
    }

    if (rawProjects.length === 0) {
        return { ok: false, error: 'The backup file does not contain any projects.' };
    }

    const normalized = normalizeProjects(rawProjects);
    if (normalized.length === 0) {
        return { ok: false, error: 'The backup file does not contain any valid projects.' };
    }

    return {
        ok: true,
        projects: normalized,
        skippedCount: rawProjects.length - normalized.length
    };
}

export function mergeProjects(existingProjects, importedProjects) {
    const usedIds = new Set(existingProjects.map((project) => project.id));
    const merged = [...existingProjects];

    for (const project of importedProjects) {
        let id = project.id;
        while (!id || usedIds.has(id)) {
            id = uid();
        }
        usedIds.add(id);

        merged.push({
            ...project,
            id,
            tags: [...project.tags],
            tasks: project.tasks.map((task) => ({
                ...task,
                dependsOn: [...task.dependsOn]
            }))
        });
    }

    return merged;
}
