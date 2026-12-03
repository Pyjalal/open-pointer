(() => {
  const get = id => document.getElementById(id);
  const api = window.pointer;
  const dialog = get('tasks');
  const form = get('github-action');
  const status = get('task-status');
  let state;
  let kind;
  let draft;
  let busy = false;

  function setView(view) {
    get('task-list-view').hidden = view !== 'list';
    form.hidden = view !== 'draft';
    get('github-review').hidden = view !== 'review';
  }

  function makeButton(label, callback) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', callback);
    return button;
  }

  function render(next) {
    state = next;
    get('tasks-repo').textContent = state.repo;
    get('tasks-count').textContent = state.items.length || '';
    get('tasks-count').hidden = state.items.length === 0;
    get('tasks-settings').hidden = state.connected;
    get('refresh-tasks').hidden = !state.connected;
    get('refresh-tasks').disabled = state.busy;
    get('new-issue').hidden = !state.connected;
    get('issue-comment').hidden = !state.connected;
    const list = get('suggestions-list');
    list.replaceChildren();
    if (!state.connected) {
      list.textContent = 'Connect a GitHub repository to get suggested tasks and review issue actions.';
    } else if (state.busy) {
      list.textContent = 'Checking assigned issues…';
    } else if (state.items.length === 0) {
      list.textContent = state.error || 'No suggested tasks. Refresh to check for open issues assigned to you.';
    } else {
      for (const issue of state.items) {
        const item = document.createElement('article');
        const title = document.createElement('strong');
        title.textContent = '#' + issue.number + ' · ' + issue.title;
        const rationale = document.createElement('p');
        const date = new Date(issue.updatedAt);
        rationale.textContent = 'Draft a status update or clarify the next step.' +
          (Number.isFinite(date.getTime()) ? ' Last updated ' + date.toLocaleDateString() + '.' : '');
        const actions = document.createElement('div');
        actions.className = 'task-tools';
        actions.append(
          makeButton('Draft an update', () => startDraft('comment', issue.number)),
          makeButton('Dismiss', () => api.dismissTask(issue.number).catch(report)),
        );
        item.append(title, rationale, actions);
        list.append(item);
      }
    }
  }

  function startDraft(action, number) {
    kind = action;
    draft = undefined;
    form.reset();
    get('action-title').textContent = kind === 'comment' ? 'Draft an issue comment' : 'Draft a new issue';
    get('issue-number-label').hidden = kind !== 'comment';
    get('issue-name-label').hidden = kind !== 'issue';
    form.elements.number.required = kind === 'comment';
    form.elements.title.required = kind === 'issue';
    form.elements.body.required = kind === 'comment';
    if (number) {
      form.elements.number.value = number;
      form.elements.body.value = 'Status:\n\nNext step:';
    }
    status.textContent = '';
    setView('draft');
    (number ? form.elements.body : kind === 'comment' ? form.elements.number : form.elements.title).focus();
  }

  function report(error) { status.textContent = error.message; }

  async function open() {
    if (dialog.open || document.querySelector('dialog[open]')) return;
    status.textContent = '';
    setView('list');
    dialog.showModal();
    try { render(await api.taskState()); }
    catch (error) { report(error); }
  }

  get('tasks-button').onclick = open;
  get('close-tasks').onclick = () => dialog.close();
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  get('tasks-settings').onclick = () => {
    dialog.close();
    get('settings-button').click();
  };
  get('refresh-tasks').onclick = () => {
    status.textContent = '';
    api.refreshTasks().catch(report);
  };
  get('new-issue').onclick = () => startDraft('issue');
  get('issue-comment').onclick = () => startDraft('comment');
  get('cancel-draft').onclick = () => { status.textContent = ''; setView('list'); };
  get('edit-draft').onclick = () => { status.textContent = ''; setView('draft'); };
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    status.textContent = '';
    try {
      draft = await api.reviewGithub({ kind, ...Object.fromEntries(new FormData(form)) });
      get('review-target').textContent = draft.kind === 'issue'
        ? 'Create an issue in ' + draft.repo
        : 'Comment on ' + draft.repo + '#' + draft.number;
      get('review-title').textContent = draft.title || '';
      get('review-body').textContent = draft.body || 'No description.';
      setView('review');
      get('edit-draft').focus();
    } catch (error) { report(error); }
    finally { submit.disabled = false; }
  };
  get('send-github').onclick = async () => {
    if (busy || !draft) return;
    busy = true;
    for (const id of ['send-github', 'edit-draft', 'close-tasks']) get(id).disabled = true;
    status.textContent = 'Sending to GitHub…';
    const approved = draft;
    draft = undefined;
    try {
      const result = await api.submitGithub(approved.id);
      status.textContent = result.kind === 'comment'
        ? 'Comment posted on ' + approved.repo + '#' + result.number + '.'
        : 'Issue created as ' + approved.repo + '#' + result.number + '.';
      setView('list');
    } catch (error) {
      report(error);
      setView('draft');
    } finally {
      busy = false;
      for (const id of ['send-github', 'edit-draft', 'close-tasks']) get(id).disabled = false;
    }
  };
  api.onTaskState(render);
  api.onOpenTasks(open);
  api.taskState().then(render, report);
})();
