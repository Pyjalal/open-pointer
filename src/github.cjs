const api = 'https://api.github.com';

function repository(value) {
  const repo = String(value ?? '').trim();
  if (!repo) return '';
  if (!/^[a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100}$/i.test(repo) ||
      ['.', '..'].includes(repo.split('/')[1])) throw new Error('Enter a GitHub repository as owner/repository.');
  return repo;
}

async function request(path, token, body, signal) {
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: 'Bearer ' + token,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Open-Pointer',
  };
  if (body) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(api + path, {
      headers, redirect: 'error', method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
  } catch {
    throw new Error(body ? 'GitHub did not confirm the write. Check the repository before retrying.' : 'Could not reach GitHub.');
  }
  if (!response.ok) {
    if (response.status === 401) throw new Error('GitHub rejected the token. Check Settings.');
    if ([403, 404].includes(response.status)) throw new Error('Check the repository and the token’s Issues access.');
    if (response.status === 422) throw new Error('GitHub rejected the issue or comment. Check the draft.');
    if (body && response.status >= 500) throw new Error('GitHub did not confirm the write. Check the repository before retrying.');
    throw new Error('GitHub returned HTTP ' + response.status + '.');
  }
  try { return await response.json(); }
  catch {
    if (body) throw new Error('GitHub did not confirm the write. Check the repository before retrying.');
    throw new Error('GitHub returned an invalid response.');
  }
}

async function suggestions(repo, token, signal) {
  const user = await request('/user', token, null, signal);
  if (typeof user.login !== 'string' || !user.login) throw new Error('GitHub did not return a user login.');
  const query = new URLSearchParams({ assignee: user.login, state: 'open', sort: 'updated', direction: 'asc', per_page: '20' });
  const issues = await request('/repos/' + repo + '/issues?' + query, token, null, signal);
  if (!Array.isArray(issues)) throw new Error('GitHub did not return an issue list.');
  return issues.filter(item => !item.pull_request && Number.isSafeInteger(item.number) && item.number > 0)
    .map(item => ({ number: item.number, title: String(item.title).slice(0, 250), updatedAt: item.updated_at }));
}

function prepare(input, repo) {
  const body = String(input.body ?? '').trim();
  if (body.length > 10000) throw new Error('Keep the message under 10,000 characters.');
  if (input.kind === 'comment') {
    const number = Number(input.number);
    if (!Number.isSafeInteger(number) || number <= 0 || !body) throw new Error('Enter an issue number and a comment.');
    return { repo, kind: 'comment', number, body };
  }
  const title = String(input.title ?? '').trim();
  if (input.kind !== 'issue' || !title || title.length > 200) throw new Error('Enter an issue title up to 200 characters.');
  return { repo, kind: 'issue', title, body };
}

async function execute(draft, token, signal) {
  const endpoint = '/repos/' + draft.repo + '/issues';
  const result = draft.kind === 'comment'
    ? await request(endpoint + '/' + draft.number + '/comments', token, { body: draft.body }, signal)
    : await request(endpoint, token, { title: draft.title, body: draft.body }, signal);
  const number = draft.kind === 'comment' ? draft.number : result.number;
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error('GitHub did not confirm the issue number. Check the repository before retrying.');
  return { number, kind: draft.kind };
}

module.exports = { repository, suggestions, prepare, execute };
