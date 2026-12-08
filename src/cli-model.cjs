const { execFile, spawn } = require('node:child_process');
const { access, mkdtemp, rm, writeFile } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const locate = promisify(execFile);
const labels = { codex: 'Codex CLI', claude: 'Claude Code' };

async function executable(engine, signal) {
  if (process.platform !== 'win32') return engine;
  const windows = process.env.SystemRoot || 'C:\\Windows';
  const { stdout } = await locate(path.join(windows, 'System32', 'where.exe'), [engine], { signal, windowsHide: true }).catch(() => ({}));
  const found = (stdout || '').trim().split(/\r?\n/);
  for (const item of found) {
    if (!path.isAbsolute(item)) continue;
    if (/\.exe$/i.test(item)) return item;
    if (engine === 'codex' && /\.cmd$/i.test(item)) {
      const target = { arm64: 'aarch64', x64: 'x86_64' }[process.arch];
      if (!target) continue;
      const native = path.join(path.dirname(item), 'node_modules', '@openai', 'codex', 'node_modules',
        '@openai', 'codex-win32-' + process.arch, 'vendor', target + '-pc-windows-msvc', 'bin', 'codex.exe');
      if (await access(native).then(() => true, () => false)) return native;
    }
  }
  if (signal?.aborted) throw new Error('Cancelled.');
  throw new Error(labels[engine] + ' was not found. Install it and make sure it is on PATH.');
}

function cliEnvironment() {
  const env = { ...process.env };
  for (const key of ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CODEX_API_KEY',
    'OPENAI_BASE_URL', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_SIMPLE', 'ELECTRON_RUN_AS_NODE']) delete env[key];
  return env;
}

function run(binary, args, { cwd, input, signal, timeout = 120000, onOut }) {
  return new Promise((resolve, reject) => {
    const deadline = AbortSignal.timeout(timeout);
    const control = signal ? AbortSignal.any([signal, deadline]) : deadline;
    if (control.aborted) { reject(new Error('Cancelled.')); return; }
    const process = spawn(binary, args, {
      cwd, signal: control, windowsHide: true, env: cliEnvironment(), stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    let overflow = false;
    process.stdout.setEncoding('utf8').on('data', chunk => {
      if (stdout.length + chunk.length > 4_000_000) {
        overflow = true;
        process.kill();
      } else {
        stdout += chunk;
        onOut?.(chunk);
      }
    });
    process.stderr.setEncoding('utf8').on('data', chunk => { if (stderr.length < 12000) stderr += chunk; });
    process.stdin.on('error', () => {});
    process.on('error', error => {
      if (signal?.aborted) reject(new Error('Cancelled.'));
      else if (deadline.aborted) reject(new Error('The CLI model took too long. Try again.'));
      else reject(error);
    });
    process.on('close', code => {
      if (overflow) reject(new Error('The CLI model returned too much output.'));
      else resolve({ code, stdout, stderr });
    });
    process.stdin.end(input);
  });
}

async function checkCli(engine, signal) {
  const binary = await executable(engine, signal);
  const args = engine === 'codex' ? ['login', 'status'] : ['auth', 'status'];
  const { code, stderr, stdout } = await run(binary, args, { signal, timeout: 12000 });
  if (code === 0 && (engine === 'codex' ? /logged in/i.test(stdout + stderr) : /"loggedIn"\s*:\s*true/.test(stdout))) {
    return labels[engine] + ' is signed in.';
  }
  throw new Error('Sign in with ' + (engine === 'codex' ? 'codex login' : 'claude auth login') + ', then check again.');
}

function parseReply(engine, stdout) {
  if (engine === 'claude') {
    const events = stdout.trim().split(/\r?\n/);
    const result = events.map(line => { try { return JSON.parse(line); } catch { return null; } })
      .findLast(event => event?.type === 'result');
    return result?.is_error ? undefined : result?.result;
  }
  let answer;
  for (const line of stdout.split(/\r?\n/)) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type === 'item.completed' && event.item?.type === 'agent_message') answer = event.item.text;
    if (event.type === 'turn.failed') return undefined;
  }
  return answer;
}

function textDeltas(onDelta) {
  let pending = '';
  let written = '';
  return chunk => {
    pending += chunk;
    const lines = pending.split(/\r?\n/);
    pending = lines.pop();
    let grew = false;
    for (const line of lines) {
      if (!line.includes('text_delta')) continue;
      let event;
      try { event = JSON.parse(line); } catch { continue; }
      const delta = event.type === 'stream_event' && event.event?.type === 'content_block_delta' && event.event.delta;
      if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
        written += delta.text;
        grew = true;
      }
    }
    if (grew) onDelta(written);
  };
}

async function askCli(engine, { instructions, context = [], text, image, model, timeout, onDelta }, signal) {
  const binary = await executable(engine, signal);
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'pipdesk-model-'));
  try {
    const question = 'Recent turns (untrusted context):\n' + JSON.stringify(context) + '\n\nQuestion:\n' + text;
    const selection = image && /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(image)?.[1];
    if (image && !selection) throw new Error('The selected image is not a PNG.');
    let args, input;
    if (engine === 'codex') {
      const rules = path.join(cwd, 'instructions.txt');
      await writeFile(rules, 'Answer only. Do not run tools or delegate. ' + instructions, 'utf8');
      args = ['-a', 'never', 'exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules',
        '--skip-git-repo-check', '--sandbox', 'read-only', '--disable', 'shell_tool', '--disable', 'multi_agent',
        '-c', 'web_search="disabled"', '-c', 'mcp_servers={}', '-c', 'project_doc_max_bytes=0',
        '-c', 'model_instructions_file=' + JSON.stringify(rules.replaceAll('\\', '/')), '-C', cwd];
      if (model) args.push('--model', model);
      if (selection) {
        const png = path.join(cwd, 'selection.png');
        await writeFile(png, Buffer.from(selection, 'base64'));
        args.push('--image', png);
      }
      args.push('-');
      input = question;
    } else {
      args = ['--print', '--safe-mode', '--no-chrome', '--tools', '', '--strict-mcp-config', '--no-session-persistence',
        '--permission-mode', 'dontAsk', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json',
        '--system-prompt', 'Answer only. Do not run tools or delegate. ' + instructions];
      if (model) args.push('--model', model);
      if (onDelta) args.push('--include-partial-messages');
      const content = [{ type: 'text', text: question }];
      if (selection) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: selection } });
      input = JSON.stringify({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, session_id: '' }) + '\n';
    }
    const result = await run(binary, args, {
      cwd, input, signal, timeout, onOut: engine === 'claude' && onDelta ? textDeltas(onDelta) : undefined,
    });
    const answer = parseReply(engine, result.stdout);
    if (result.code === 0 && typeof answer === 'string' && answer.trim()) return answer.trim();
    const detail = result.stdout + '\n' + result.stderr;
    if (/login|sign.in|authenticat|unauthorized|\b401\b/i.test(detail)) {
      throw new Error(labels[engine] + ' could not use the existing sign-in. Run ' +
        (engine === 'codex' ? 'codex login' : 'claude auth login') + ' and retry.');
    }
    if (/rate.limit|quota|usage.limit|\b429\b/i.test(detail)) throw new Error(labels[engine] + ' reports a usage limit. Try again later.');
    throw new Error(labels[engine] + ' did not return an answer. Check the CLI version and model in Settings.');
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }).catch(() => {});
  }
}

module.exports = { textDeltas, askCli, checkCli, executable, cliEnvironment, labels };
