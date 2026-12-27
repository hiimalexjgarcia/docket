import {
    STORAGE_KEY,
    canToggleTask,
    collectAllTags,
    completedDependents,
    dependentTasks,
    filterProjects,
    findProject,
    findTask,
    formatDate,
    isOverdue,
    mergeProjects,
    parseBackup,
    parseTagsInput,
    projectProgress,
    removeTaskFromProject,
    serializeBackup,
    sortProjects,
    taskDependencies,
    uid,
    unmetDependencies,
    validateTaskMutation
} from './model.js';
import { loadProjects, saveProjects } from './storage.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const dashboardView = $('#dashboardView');
const completedView = $('#completedView');
const projectsContainer = $('#projectsContainer');
const completedContainer = $('#completedContainer');
const projectsEmpty = $('#projectsEmpty');
const completedEmpty = $('#completedEmpty');
const projectSummary = $('#projectSummary');
const completedSummary = $('#completedSummary');
const navToggle = $('#navToggle');
const headerMenu = $('#headerMenu');
const exportButton = $('#exportButton');
const importButton = $('#importButton');

const appNotice = $('#appNotice');
const appNoticeText = $('#appNoticeText');
const appNoticeClose = $('#appNoticeClose');

const projectToolbar = $('#projectToolbar');
const searchInput = $('#searchInput');
const tagFilter = $('#tagFilter');
const sortSelect = $('#sortSelect');
const clearFiltersButton = $('#clearFiltersButton');

const projectDialog = $('#projectDialog');
const projectForm = $('#projectForm');
const projectError = $('#projectError');

const taskDialog = $('#taskDialog');
const taskForm = $('#taskForm');
const taskError = $('#taskError');

const deleteDialog = $('#deleteDialog');
const deleteForm = $('#deleteForm');
const deleteConfirmInput = $('#deleteConfirmInput');
const confirmDeleteButton = $('#confirmDeleteButton');
const deleteError = $('#deleteError');

const deleteTaskDialog = $('#deleteTaskDialog');
const deleteTaskForm = $('#deleteTaskForm');
const deleteTaskTitle = $('#deleteTaskTitle');
const deleteTaskDependents = $('#deleteTaskDependents');

const importDialog = $('#importDialog');
const importForm = $('#importForm');
const importFile = $('#importFile');
const importPreview = $('#importPreview');
const importError = $('#importError');
const confirmImportButton = $('#confirmImportButton');

const projectTemplate = $('#projectTemplate');
const taskTemplate = $('#taskTemplate');

let { projects, error: initialLoadError } = loadProjects();
let currentView = viewFromHash(window.location.hash);
let searchQuery = '';
let selectedTag = '';
let sortBy = 'default';
let pendingImport = null;

function viewFromHash(hash) {
    return hash === '#completed' ? 'completed' : 'dashboard';
}

function pluralize(count, singular, plural = singular + 's') {
    return count === 1 ? singular : plural;
}

function showNotice(message, type = 'info') {
    appNoticeText.textContent = message;
    appNotice.classList.toggle('error', type === 'error');
    appNotice.setAttribute('role', type === 'error' ? 'alert' : 'status');
    appNotice.hidden = false;
}

function clearNotice() {
    appNotice.hidden = true;
    appNoticeText.textContent = '';
}

function persistProjects() {
    const result = saveProjects(projects);
    if (!result.ok) {
        showNotice(result.error, 'error');
        return false;
    }
    return true;
}

function showView(view, { updateHash = false } = {}) {
    currentView = view === 'completed' ? 'completed' : 'dashboard';
    const showCompleted = currentView === 'completed';

    dashboardView.hidden = showCompleted;
    completedView.hidden = !showCompleted;

    const activeSection = showCompleted ? completedView : dashboardView;
    const activeHeader = $('.view-header', activeSection);
    if (activeHeader) activeHeader.after(projectToolbar);

    $$('.nav-link').forEach((link) => {
        link.classList.toggle('active', link.dataset.view === currentView);
    });

    headerMenu.classList.remove('show');
    navToggle.setAttribute('aria-expanded', 'false');

    if (updateHash) {
        const nextHash = '#' + currentView;
        if (window.location.hash !== nextHash) {
            window.location.hash = nextHash;
        }
    }

    render();
}

function setEmptyStateMessage(element, { filtered, isCompleted }) {
    if (filtered) {
        element.textContent = 'No projects match your current search or tag filter.';
        return;
    }

    if (isCompleted) {
        element.textContent = 'No completed projects yet. Mark a project as complete from the dashboard.';
        return;
    }

    const strong = document.createElement('strong');
    strong.textContent = 'New Project';
    element.replaceChildren(
        document.createTextNode('No active projects yet. Click '),
        strong,
        document.createTextNode(' to get started.')
    );
}

function updateTagFilterOptions(viewProjects) {
    const tags = collectAllTags(viewProjects);
    if (selectedTag && !tags.includes(selectedTag)) {
        selectedTag = '';
    }

    const defaultOption = document.createElement('option');
    defaultOption.value = '';
    defaultOption.textContent = 'All tags';

    const options = tags.map((tag) => {
        const option = document.createElement('option');
        option.value = tag;
        option.textContent = tag;
        return option;
    });

    tagFilter.replaceChildren(defaultOption, ...options);
    tagFilter.value = selectedTag;
}

function createTaskItem(task, project) {
    const item = taskTemplate.content.firstElementChild.cloneNode(true);
    const checkbox = $('.task-checkbox', item);
    const text = $('.task-text', item);
    const dependencyText = $('.task-dependencies', item);
    const edit = $('[data-action="edit-task"]', item);
    const remove = $('[data-action="delete-task"]', item);

    const dependencies = taskDependencies(project, task);
    const unmet = unmetDependencies(project, task);
    const dependents = completedDependents(project, task);
    const blocked = !task.completed && unmet.length > 0;
    const locked = task.completed && dependents.length > 0;

    item.classList.toggle('blocked', blocked);
    item.classList.toggle('locked', locked);

    checkbox.checked = task.completed;
    checkbox.dataset.taskId = task.id;
    checkbox.disabled = blocked || locked;

    if (blocked) {
        checkbox.title = 'Blocked by: ' + unmet.map((dependency) => dependency.title).join(', ');
        checkbox.setAttribute('aria-label', 'Cannot complete "' + task.title + '"; blocked by ' +
            unmet.map((dependency) => '"' + dependency.title + '"').join(', '));
    } else if (locked) {
        checkbox.title = 'Needed by: ' + dependents.map((dependent) => dependent.title).join(', ');
        checkbox.setAttribute('aria-label', 'Cannot reopen "' + task.title + '"; needed by ' +
            dependents.map((dependent) => '"' + dependent.title + '"').join(', '));
    } else {
        checkbox.setAttribute('aria-label', 'Mark "' + task.title + '" as ' +
            (task.completed ? 'not completed' : 'completed'));
    }

    text.textContent = task.title;
    text.classList.toggle('completed', task.completed);

    if (blocked) {
        dependencyText.textContent = 'Blocked by: ' + unmet.map((dependency) => dependency.title).join(', ');
    } else if (locked) {
        dependencyText.textContent = 'Needed by: ' + dependents.map((dependent) => dependent.title).join(', ');
    } else if (dependencies.length) {
        dependencyText.textContent = 'After: ' + dependencies.map((dependency) => dependency.title).join(', ');
    }
    dependencyText.hidden = !blocked && !locked && dependencies.length === 0;

    edit.dataset.taskId = task.id;
    edit.setAttribute('aria-label', 'Edit task "' + task.title + '"');

    remove.dataset.taskId = task.id;
    remove.setAttribute('aria-label', 'Delete task "' + task.title + '"');

    return item;
}

function applyCollapsedState(card, project) {
    const collapsed = Boolean(project.collapsed);
    const body = $('.project-body', card);
    const toggle = $('[data-action="toggle-collapse"]', card);

    card.classList.toggle('collapsed', collapsed);
    body.hidden = collapsed;
    toggle.textContent = collapsed ? '\u25B8' : '\u25BE';
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label',
        (collapsed ? 'Expand' : 'Collapse') + ' project "' + project.title + '"');
    toggle.title = collapsed ? 'Expand project' : 'Collapse project';
}

function createProjectCard(project) {
    const card = projectTemplate.content.firstElementChild.cloneNode(true);
    const isCompleted = project.status === 'completed';
    const doneCount = project.tasks.filter((task) => task.completed).length;
    const progress = projectProgress(project);

    card.dataset.id = project.id;
    card.classList.toggle('completed', isCompleted);

    const body = $('.project-body', card);
    body.id = 'project-body-' + project.id.replace(/[^a-zA-Z0-9_-]/g, '-');
    $('[data-action="toggle-collapse"]', card).setAttribute('aria-controls', body.id);

    $('.project-title', card).textContent = project.title;

    const date = $('.project-date', card);
    date.textContent = project.dueDate ? 'Due ' + formatDate(project.dueDate) : 'No due date';
    date.classList.toggle('overdue', isOverdue(project));

    const badge = $('.badge', card);
    badge.textContent = isCompleted ? 'Completed' : 'Active';
    badge.classList.add(project.status);

    const description = $('.project-description', card);
    description.textContent = project.description;
    description.hidden = !project.description;

    const tags = $('.project-tags', card);
    tags.hidden = project.tags.length === 0;
    project.tags.forEach((tag) => {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'tag';
        element.dataset.action = 'filter-tag';
        element.dataset.tag = tag;
        element.textContent = tag;

        const isActive = tag === selectedTag;
        element.classList.toggle('active', isActive);
        element.setAttribute('aria-pressed', String(isActive));
        tags.appendChild(element);
    });

    const taskList = $('.task-list', card);
    const blockedCount = project.tasks.filter((task) => (
        !task.completed && unmetDependencies(project, task).length > 0
    )).length;

    $('.task-count', card).textContent = doneCount + '/' + project.tasks.length + ' done' +
        (blockedCount ? ' \u00B7 ' + blockedCount + ' blocked' : '');
    $('.task-empty', card).hidden = project.tasks.length > 0;
    project.tasks.forEach((task) => taskList.appendChild(createTaskItem(task, project)));

    const progressBar = $('.progress', card);
    progressBar.setAttribute('aria-valuenow', String(progress));
    $('span', progressBar).style.width = progress + '%';

    const toggleButton = $('[data-action="toggle-complete"]', card);
    toggleButton.textContent = isCompleted ? 'Reopen' : 'Complete';
    if (isCompleted) toggleButton.classList.replace('btn-success', 'btn-warning');

    applyCollapsedState(card, project);

    return card;
}

function render() {
    const activeAll = projects.filter((project) => project.status !== 'completed');
    const completedAll = projects.filter((project) => project.status === 'completed');

    updateTagFilterOptions(currentView === 'completed' ? completedAll : activeAll);

    if (searchInput.value !== searchQuery) searchInput.value = searchQuery;
    if (sortSelect.value !== sortBy) sortSelect.value = sortBy;

    const hasFilters = Boolean(searchQuery.trim() || selectedTag);
    clearFiltersButton.hidden = !(hasFilters || sortBy !== 'default');

    const active = sortProjects(filterProjects(activeAll, { query: searchQuery, tag: selectedTag }), sortBy);
    const completed = sortProjects(filterProjects(completedAll, { query: searchQuery, tag: selectedTag }), sortBy);

    projectsContainer.replaceChildren(...active.map(createProjectCard));
    completedContainer.replaceChildren(...completed.map(createProjectCard));

    projectsEmpty.hidden = active.length > 0;
    completedEmpty.hidden = completed.length > 0;
    setEmptyStateMessage(projectsEmpty, { filtered: hasFilters && activeAll.length > 0, isCompleted: false });
    setEmptyStateMessage(completedEmpty, { filtered: hasFilters && completedAll.length > 0, isCompleted: true });

    projectSummary.textContent = hasFilters
        ? 'Showing ' + active.length + ' of ' + activeAll.length + ' active ' + pluralize(activeAll.length, 'project')
        : activeAll.length + ' active ' + pluralize(activeAll.length, 'project');

    completedSummary.textContent = hasFilters
        ? 'Showing ' + completed.length + ' of ' + completedAll.length + ' completed ' + pluralize(completedAll.length, 'project')
        : completedAll.length + ' completed ' + pluralize(completedAll.length, 'project');
}

function openProjectDialog(project) {
    const fields = projectForm.elements;

    projectDialog.dataset.projectId = project ? project.id : '';
    projectForm.reset();
    projectError.textContent = '';
    $('#projectDialogTitle').textContent = project ? 'Edit Project' : 'New Project';

    if (project) {
        fields.title.value = project.title;
        fields.description.value = project.description;
        fields.dueDate.value = project.dueDate;
        fields.status.value = project.status;
        fields.tags.value = project.tags.join(', ');
    }

    projectDialog.showModal();
    fields.title.focus();
}

function renderTaskDependencies(project, task) {
    const editing = Boolean(task);
    const candidates = project.tasks.filter((candidate) => !editing || candidate.id !== task.id);
    const dependencyList = $('#taskDependencies');

    if (candidates.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'dependency-empty';
        empty.textContent = 'No other tasks in this project yet.';
        dependencyList.replaceChildren(empty);
    } else {
        dependencyList.replaceChildren(...candidates.map((candidate) => {
            const option = document.createElement('label');
            option.className = 'dependency-option';

            const input = document.createElement('input');
            input.type = 'checkbox';
            input.name = 'dependencies';
            input.value = candidate.id;
            input.checked = editing && task.dependsOn.includes(candidate.id);

            const title = document.createElement('span');
            title.className = 'dependency-title';
            title.textContent = candidate.title;

            const state = document.createElement('span');
            state.className = 'dependency-state';
            state.textContent = candidate.completed ? 'Done' : 'Open';

            option.append(input, title, state);
            return option;
        }));
    }

    $('#taskDependencyHint').textContent = candidates.length
        ? 'Blocked tasks cannot be completed until their dependencies are done.'
        : 'Add another task to create a dependency.';
}

function openTaskDialog(project, task) {
    const fields = taskForm.elements;
    const editing = Boolean(task);
    const currentProject = findProject(projects, project.id) || project;

    taskDialog.dataset.projectId = currentProject.id;
    taskDialog.dataset.taskId = editing ? task.id : '';
    taskForm.reset();
    taskError.textContent = '';
    $('#taskDialogProject').textContent = currentProject.title;
    $('#taskDialogTitle').textContent = editing ? 'Edit Task' : 'Add Task';
    $('#taskSubmitButton').textContent = editing ? 'Save Task' : 'Add Task';

    if (editing) fields.title.value = task.title;

    renderTaskDependencies(currentProject, task);

    taskDialog.showModal();
    fields.title.focus();
}

function openDeleteDialog(project) {
    deleteDialog.dataset.projectId = project.id;
    deleteForm.reset();
    deleteError.textContent = '';
    $('#deleteProjectTitle').textContent = project.title;
    confirmDeleteButton.disabled = true;
    deleteDialog.showModal();
    deleteConfirmInput.focus();
}

function updateDeleteTaskDialogContent(project, task) {
    deleteTaskTitle.textContent = task.title;
    const dependents = dependentTasks(project, task.id);

    if (dependents.length > 0) {
        deleteTaskDependents.textContent =
            'Removing this task will also remove it as a dependency from: ' +
            dependents.map((item) => '"' + item.title + '"').join(', ') + '.';
        deleteTaskDependents.hidden = false;
    } else {
        deleteTaskDependents.textContent = '';
        deleteTaskDependents.hidden = true;
    }
}

function openDeleteTaskDialog(project, task) {
    deleteTaskDialog.dataset.projectId = project.id;
    deleteTaskDialog.dataset.taskId = task.id;
    updateDeleteTaskDialogContent(project, task);
    deleteTaskDialog.showModal();
}

function openImportDialog() {
    importForm.reset();
    importFile.value = '';
    pendingImport = null;
    importPreview.textContent = '';
    importPreview.hidden = true;
    importError.textContent = '';
    confirmImportButton.disabled = true;
    importDialog.showModal();
    importFile.focus();
}

function setProjectStatus(project, status) {
    project.status = status;
    persistProjects();
    render();
}

function reconcileOpenDialogs() {
    const messages = [];

    if (projectDialog.open && projectDialog.dataset.projectId) {
        if (!findProject(projects, projectDialog.dataset.projectId)) {
            projectDialog.close();
            messages.push('The project being edited was removed in another tab.');
        }
    }

    if (taskDialog.open) {
        const project = findProject(projects, taskDialog.dataset.projectId);
        const taskId = taskDialog.dataset.taskId;
        if (!project) {
            taskDialog.close();
            messages.push('The project for this task was removed in another tab.');
        } else if (taskId && !findTask(project, taskId)) {
            taskDialog.close();
            messages.push('The task being edited was removed in another tab.');
        }
    }

    if (deleteDialog.open) {
        const project = findProject(projects, deleteDialog.dataset.projectId);
        if (!project) {
            deleteDialog.close();
            messages.push('The project selected for deletion was already removed in another tab.');
        } else {
            $('#deleteProjectTitle').textContent = project.title;
            confirmDeleteButton.disabled = deleteConfirmInput.value.trim() !== project.title;
        }
    }

    if (deleteTaskDialog.open) {
        const project = findProject(projects, deleteTaskDialog.dataset.projectId);
        const task = project && findTask(project, deleteTaskDialog.dataset.taskId);
        if (!project || !task) {
            deleteTaskDialog.close();
            messages.push('The task selected for deletion was removed in another tab.');
        } else {
            updateDeleteTaskDialogContent(project, task);
        }
    }

    if (messages.length > 0) {
        showNotice(messages.join(' '));
    }
}

function handleCardClick(event) {
    const button = event.target.closest('button[data-action]');
    if (!button) return;

    const card = button.closest('.project-card');
    const project = card && findProject(projects, card.dataset.id);
    if (!project) return;

    switch (button.dataset.action) {
        case 'add-task':
            openTaskDialog(project);
            break;
        case 'toggle-collapse':
            project.collapsed = !project.collapsed;
            applyCollapsedState(card, project);
            persistProjects();
            break;
        case 'edit-task': {
            const task = findTask(project, button.dataset.taskId);
            if (task) openTaskDialog(project, task);
            break;
        }
        case 'edit':
            openProjectDialog(project);
            break;
        case 'delete':
            openDeleteDialog(project);
            break;
        case 'toggle-complete':
            setProjectStatus(project, project.status === 'completed' ? 'active' : 'completed');
            break;
        case 'delete-task': {
            const task = findTask(project, button.dataset.taskId);
            if (task) openDeleteTaskDialog(project, task);
            break;
        }
        case 'filter-tag': {
            const tag = button.dataset.tag;
            selectedTag = selectedTag === tag ? '' : tag;
            render();
            break;
        }
    }
}

function handleTaskToggle(event) {
    const checkbox = event.target.closest('input[data-action="toggle-task"]');
    if (!checkbox) return;

    const card = checkbox.closest('.project-card');
    const project = card && findProject(projects, card.dataset.id);
    const task = project && findTask(project, checkbox.dataset.taskId);
    if (!task) return;

    const check = canToggleTask(project, task, checkbox.checked);
    if (!check.ok) {
        render();
        return;
    }

    task.completed = checkbox.checked;
    persistProjects();
    render();
}

function formatBackupDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return year + '-' + month + '-' + day;
}

$('#newProjectButton').addEventListener('click', () => openProjectDialog(null));
appNoticeClose.addEventListener('click', clearNotice);

projectsContainer.addEventListener('click', handleCardClick);
completedContainer.addEventListener('click', handleCardClick);
projectsContainer.addEventListener('change', handleTaskToggle);
completedContainer.addEventListener('change', handleTaskToggle);

searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    render();
});

tagFilter.addEventListener('change', () => {
    selectedTag = tagFilter.value;
    render();
});

sortSelect.addEventListener('change', () => {
    sortBy = sortSelect.value;
    render();
});

clearFiltersButton.addEventListener('click', () => {
    searchQuery = '';
    selectedTag = '';
    sortBy = 'default';
    render();
});

exportButton.addEventListener('click', () => {
    const json = serializeBackup(projects);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'docket-backup-' + formatBackupDate(new Date()) + '.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);

    showNotice('Exported ' + projects.length + ' ' + pluralize(projects.length, 'project') + ' to JSON.');
});

importButton.addEventListener('click', openImportDialog);

navToggle.addEventListener('click', () => {
    const open = headerMenu.classList.toggle('show');
    navToggle.setAttribute('aria-expanded', String(open));
});

$$('.nav-link').forEach((link) => {
    link.addEventListener('click', (event) => {
        event.preventDefault();
        showView(link.dataset.view, { updateHash: true });
    });
});

window.addEventListener('hashchange', () => {
    showView(viewFromHash(window.location.hash));
});

document.addEventListener('click', (event) => {
    const closer = event.target.closest('[data-close]');
    if (closer) $(`#${closer.dataset.close}`)?.close();
});

$$('dialog').forEach((dialog) => {
    let pointerDownOnBackdrop = false;

    dialog.addEventListener('pointerdown', (event) => {
        pointerDownOnBackdrop = event.target === dialog;
    });

    dialog.addEventListener('click', (event) => {
        if (event.target === dialog && pointerDownOnBackdrop) {
            dialog.close();
        }
        pointerDownOnBackdrop = false;
    });
});

projectForm.addEventListener('submit', (event) => {
    event.preventDefault();

    const fields = projectForm.elements;
    const title = fields.title.value.trim();
    projectError.textContent = '';

    if (!title) {
        projectError.textContent = 'Please enter a project title.';
        fields.title.focus();
        return;
    }

    const status = fields.status.value === 'completed' ? 'completed' : 'active';
    const data = {
        title,
        description: fields.description.value.trim(),
        dueDate: fields.dueDate.value,
        status,
        tags: parseTagsInput(fields.tags.value)
    };
    const id = projectDialog.dataset.projectId;

    if (id) {
        const project = findProject(projects, id);
        if (!project) {
            projectDialog.close();
            return;
        }
        Object.assign(project, data);
    } else {
        projects.push({
            id: uid(),
            ...data,
            tasks: [],
            collapsed: false
        });
    }

    persistProjects();
    projectDialog.close();
    render();
});

taskForm.addEventListener('submit', (event) => {
    event.preventDefault();

    const fields = taskForm.elements;
    taskError.textContent = '';

    const project = findProject(projects, taskDialog.dataset.projectId);
    if (!project) {
        taskDialog.close();
        return;
    }

    const existingId = taskDialog.dataset.taskId;
    const existing = existingId ? findTask(project, existingId) : null;
    const taskId = existing ? existing.id : uid();
    const dependencyIds = $$('input[name="dependencies"]:checked', taskDialog).map((input) => input.value);

    const validation = validateTaskMutation(project, {
        taskId,
        title: fields.title.value,
        dependencyIds,
        existingTask: existing
    });

    if (!validation.ok) {
        taskError.textContent = validation.error;
        if (!fields.title.value.trim()) fields.title.focus();
        return;
    }

    if (existing) {
        existing.title = validation.title;
        existing.dependsOn = validation.dependencyIds;
    } else {
        project.tasks.push({
            id: taskId,
            title: validation.title,
            completed: false,
            dependsOn: validation.dependencyIds
        });
    }

    persistProjects();
    taskDialog.close();
    render();
});

deleteConfirmInput.addEventListener('input', () => {
    const project = findProject(projects, deleteDialog.dataset.projectId);
    confirmDeleteButton.disabled = !project || deleteConfirmInput.value.trim() !== project.title;
    if (!confirmDeleteButton.disabled) deleteError.textContent = '';
});

deleteForm.addEventListener('submit', (event) => {
    event.preventDefault();

    const project = findProject(projects, deleteDialog.dataset.projectId);
    if (!project) {
        deleteDialog.close();
        return;
    }

    if (deleteConfirmInput.value.trim() !== project.title) {
        deleteError.textContent = 'The title does not match. Please try again.';
        return;
    }

    projects = projects.filter((item) => item.id !== project.id);
    persistProjects();
    deleteDialog.close();
    render();
});

deleteTaskForm.addEventListener('submit', (event) => {
    event.preventDefault();

    const project = findProject(projects, deleteTaskDialog.dataset.projectId);
    if (!project) {
        deleteTaskDialog.close();
        return;
    }

    const { tasks } = removeTaskFromProject(project, deleteTaskDialog.dataset.taskId);
    project.tasks = tasks;
    persistProjects();
    deleteTaskDialog.close();
    render();
});

importFile.addEventListener('change', async () => {
    pendingImport = null;
    importError.textContent = '';
    importPreview.textContent = '';
    importPreview.hidden = true;
    confirmImportButton.disabled = true;

    const file = importFile.files?.[0];
    if (!file) return;

    let text;
    try {
        text = await file.text();
    } catch {
        if (!importDialog.open || importFile.files?.[0] !== file) return;
        importError.textContent = 'Could not read the selected file.';
        return;
    }

    if (!importDialog.open || importFile.files?.[0] !== file) return;

    const parsed = parseBackup(text);
    if (!parsed.ok) {
        importError.textContent = parsed.error;
        return;
    }

    pendingImport = parsed.projects;
    const activeCount = parsed.projects.filter((project) => project.status !== 'completed').length;
    const completedCount = parsed.projects.length - activeCount;

    let message = 'Found ' + parsed.projects.length + ' ' + pluralize(parsed.projects.length, 'project') +
        ' (' + activeCount + ' active, ' + completedCount + ' completed).';
    if (parsed.skippedCount > 0) {
        message += ' Skipped ' + parsed.skippedCount + ' invalid ' +
            pluralize(parsed.skippedCount, 'entry', 'entries') + '.';
    }

    importPreview.textContent = message;
    importPreview.hidden = false;
    confirmImportButton.disabled = false;
});

importForm.addEventListener('submit', (event) => {
    event.preventDefault();

    if (!pendingImport) {
        importError.textContent = 'Please choose a valid backup file first.';
        return;
    }

    const mode = importForm.elements.importMode.value === 'replace' ? 'replace' : 'merge';
    const importedCount = pendingImport.length;

    projects = mode === 'replace'
        ? pendingImport.map((project) => ({
            ...project,
            tags: [...project.tags],
            tasks: project.tasks.map((task) => ({ ...task, dependsOn: [...task.dependsOn] }))
        }))
        : mergeProjects(projects, pendingImport);

    pendingImport = null;
    const saved = persistProjects();
    importDialog.close();
    render();

    if (saved) {
        showNotice(
            'Imported ' + importedCount + ' ' + pluralize(importedCount, 'project') +
            (mode === 'replace' ? ' (replaced existing projects).' : ' (merged with existing projects).')
        );
    }
});

window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
        const result = loadProjects();
        if (result.error) {
            showNotice(result.error, 'error');
        }
        projects = result.projects;
        reconcileOpenDialogs();
        render();
    }
});

if (initialLoadError) {
    showNotice(initialLoadError, 'error');
}

showView(currentView);
