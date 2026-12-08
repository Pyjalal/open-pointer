const { spawn } = require('node:child_process');
const path = require('node:path');

function windowsText(screenshot, signal, script = path.join(__dirname, 'screen-text.ps1')) {
  if (process.platform !== 'win32' || !screenshot || signal.aborted) return Promise.resolve([]);
  const command = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise(resolve => {
    const cancel = AbortSignal.any([signal, AbortSignal.timeout(6500)]);
    const child = spawn(command, ['-NoProfile', '-NonInteractive', '-File', script], {
      windowsHide: true, signal: cancel, stdio: ['pipe', 'pipe', 'ignore'],
    });
    let output = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', data => {
      output += data;
      if (output.length > 750000) child.kill();
    });
    child.on('error', () => resolve([]));
    child.stdin.on('error', () => {});
    child.on('close', code => {
      if (code !== 0) return resolve([]);
      try {
        const lines = JSON.parse(output);
        resolve(Array.isArray(lines) ? lines : []);
      } catch { resolve([]); }
    });
    child.stdin.end(screenshot.slice(screenshot.indexOf(',') + 1));
  });
}

function words(text) {
  return String(text).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

function bounds(group) {
  const left = Math.min(...group.map(word => word.left));
  const right = Math.max(...group.map(word => word.right));
  const top = Math.min(...group.map(word => word.top));
  const bottom = Math.max(...group.map(word => word.bottom));
  if (![left, right, top, bottom].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) return null;
  return { x: (left + right) / 2, y: (top + bottom) / 2,
    labelBox: { x: left, y: top, width: right - left, height: bottom - top } };
}

function locateLabel(lines, point) {
  const label = words(point.label);
  const targets = [label.join(' ')];
  if (label.length > 1 && ['button', 'control', 'link', 'tab', 'menu', 'item'].includes(label.at(-1))) {
    targets.push(label.slice(0, -1).join(' '));
  }
  if (!targets[0]) return null;
  for (const target of targets) {
    const count = target.split(' ').length;
    const candidates = [];
    for (const line of lines) {
      if (!Array.isArray(line)) continue;
      const tokens = line.flatMap(word => words(word.text).map(value => ({ ...word, value })));
      for (let i = 0; i <= tokens.length - count; i++) {
        const group = tokens.slice(i, i + count);
        if (group.map(word => word.value).join(' ') !== target) continue;
        const position = bounds(group);
        if (position) candidates.push({ ...position, distance: Math.hypot(position.x - point.x, position.y - point.y) });
      }
    }
    candidates.sort((first, second) => first.distance - second.distance);
    if (candidates.length === 1) return candidates[0].distance < .38 ? candidates[0] : null;
    if (candidates.length > 1) {
      const [best, next] = candidates;
      return best.distance < .12 && next.distance - best.distance > .07 ? best : null;
    }
  }
  return null;
}

function explicitTargets(question, lines) {
  const intent = /\b(?:point (?:at|to)|locate|where (?:is|are)|show me (?:where|the)|guide me|walk me through|(underline|frame|highlight))\b/i.exec(question);
  if (!intent) return [];
  const tail = ' ' + words(question.slice(intent.index + intent[0].length)).join(' ') + ' ';
  const byText = new Map();
  for (const line of lines) {
    if (!Array.isArray(line) || !line.length || line.length > 7) continue;
    const label = line.map(word => word.text).join(' ').slice(0, 65);
    const term = words(label).join(' ');
    if (term.length < 3) continue;
    const index = tail.indexOf(' ' + term + ' ');
    const position = bounds(line);
    if (index < 0 || !position) continue;
    // An exact name shown in two places is still ambiguous without a model estimate.
    byText.set(term, byText.has(term) ? null : { ...position, index, label, textAnchored: true });
  }
  const explicit = [...byText.values()].filter(Boolean).sort((a, b) => a.index - b.index);
  if (explicit.length > 1 && !/\b(?:first|then|in order|step|steps)\b/i.test(question)) return [];
  const shape = intent[1]?.toLowerCase();
  return explicit.slice(0, 5).map(({ index, ...location }) => ({
    ...location, ...(shape && { shape }), ...(shape === 'highlight' && { box: location.labelBox }),
  }));
}

function anchorReply(answer, lines, question = '') {
  function anchor(point) {
    const match = locateLabel(lines, point);
    if (!match) return point;
    return { ...point, x: match.x, y: match.y, labelBox: match.labelBox, textAnchored: true };
  }
  if (!lines.length) return answer;
  const explicit = explicitTargets(question, lines);
  if (explicit.length > 1) {
    const steps = explicit.map(location => {
      const modelStep = answer.steps?.find(step => words(step.label).join(' ') === words(location.label).join(' '));
      return { ...modelStep, ...location };
    });
    return { ...answer, point: steps[0], steps };
  }
  if (explicit.length && !answer.steps) {
    const modelPoint = answer.point && words(answer.point.label).join(' ') === words(explicit[0].label).join(' ')
      ? answer.point : undefined;
    return { ...answer, point: { ...modelPoint, ...explicit[0] } };
  }
  if (!answer.point) return answer;
  const steps = answer.steps?.map(anchor);
  return { ...answer, point: steps?.[0] || anchor(answer.point), ...(steps && { steps }) };
}

module.exports = { windowsText, anchorReply, explicitTargets };
