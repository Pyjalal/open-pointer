(() => {
  const el = id => document.getElementById(id);
  const api = window.pointer;
  const dialog = el('papers');
  const prompt = el('paper-question');
  let paper;
  let modelReady = false;
  let modelLabel = 'the chat model';
  let importing = false;
  let asking = false;
  let previousQuestion = '';
  let screenSource;
  let guideStep = -1;
  let evidenceRequest = 0;

  function button(text, callback) {
    const control = document.createElement('button');
    control.type = 'button';
    control.textContent = text;
    control.addEventListener('click', callback);
    return control;
  }

  function report(text, failed = false) {
    const status = el('paper-status');
    status.textContent = text;
    status.classList.toggle('error', failed);
  }

  function updateControls() {
    el('paper-file').disabled = importing || asking;
    el('paper-open-screen').disabled = importing || asking;
    el('paper-open-text').disabled = importing || asking;
    el('paper-settings').hidden = modelReady || !paper;
    for (const name of ['paper-summarize', 'paper-critique', 'paper-send']) {
      el(name).disabled = !paper || !modelReady || importing || asking;
    }
    el('paper-stop').hidden = !asking;
  }

  function sourceLabel(source) {
    const unit = paper?.screenViews ? 'View ' : 'p. ';
    return (source.page ? unit + source.page + ' · ' : '') + source.section + ' · ' + source.id;
  }

  function setZoom(zoomed) {
    const control = el('paper-zoom');
    const picture = el('paper-view-picture');
    const box = screenSource?.box;
    control.textContent = zoomed ? 'Fit captured view' : 'Zoom to passage';
    control.setAttribute('aria-pressed', String(zoomed));
    picture.style.transform = zoomed ? 'scale(2.3)' : '';
    picture.style.transformOrigin = box ? (box.x + box.width / 2) * 100 + '% ' + (box.y + box.height / 2) * 100 + '%' : '';
    el('paper-view-viewport').classList.toggle('zoomed', zoomed);
  }

  async function showEvidence(id, zoom = false) {
    try {
      const paperId = paper.id;
      const request = ++evidenceRequest;
      const source = await api.paperExcerpt(paperId, id);
      if (paper.id !== paperId || evidenceRequest !== request) return;
      screenSource = source.screenshot ? { id, box: source.box } : null;
      el('paper-screen-evidence').hidden = !screenSource;
      el('paper-highlight-status').hidden = true;
      if (screenSource) {
        el('paper-view-image').src = source.screenshot;
        const highlight = el('paper-view-box');
        highlight.hidden = !source.box;
        el('paper-zoom').disabled = el('paper-highlight').disabled = !source.box;
        if (source.box) {
          const { x, y, width, height } = source.box;
          Object.assign(highlight.style, {
            left: x * 100 + '%', top: y * 100 + '%', width: width * 100 + '%', height: height * 100 + '%',
          });
        }
        setZoom(zoom && Boolean(source.box));
      }
      el('paper-citation-label').textContent = sourceLabel(source);
      el('paper-citation-text').textContent = source.text;
      el('paper-guide-controls').hidden = guideStep < 0;
      const panel = el('paper-evidence');
      panel.hidden = false;
      if (screenSource) await el('paper-view-image').decode().catch(() => {});
      if (evidenceRequest === request) panel.scrollIntoView({ block: 'start' });
    } catch (error) { report(error.message, true); }
  }

  function startGuide(step = 0) {
    const passages = paper.brief.filter(item => item.evidence);
    const item = passages[step];
    if (!item) return;
    guideStep = step;
    el('paper-guide-step').textContent = item.title + ' · ' + (step + 1) + ' of ' + passages.length;
    el('paper-guide-previous').disabled = step === 0;
    el('paper-guide-next').disabled = step >= passages.length - 1;
    void showEvidence(item.evidence.id, true);
  }

  function browseEvidence(id) {
    guideStep = -1;
    void showEvidence(id);
  }

  function showPaper(next) {
    paper = next;
    screenSource = null;
    guideStep = -1;
    el('paper-view-image').removeAttribute('src');
    el('paper-visual-guide').hidden = true;
    el('paper-start-guide').hidden = !paper.screenViews || !paper.brief.some(item => item.evidence);
    previousQuestion = '';
    prompt.value = '';
    el('paper-conversation').replaceChildren();
    el('paper-evidence').hidden = true;
    el('papers-title').textContent = paper.title;
    el('paper-meta').textContent = paper.screenViews
      ? paper.screenViews + (paper.screenViews === 1 ? ' captured view' : ' captured views')
      : paper.pageCount
      ? paper.pageCount + (paper.pageCount === 1 ? ' page' : ' pages')
      : 'Pasted text';
    const brief = el('paper-brief');
    brief.replaceChildren();
    for (const item of paper.brief) {
      const section = document.createElement('section');
      const title = document.createElement('h4');
      title.textContent = item.title;
      const passage = document.createElement('p');
      passage.textContent = item.evidence?.text || 'No clear excerpt found.';
      section.append(title, passage);
      if (item.evidence) section.append(button(sourceLabel(item.evidence), () => browseEvidence(item.evidence.id)));
      brief.append(section);
    }
    el('paper-import').open = false;
    el('paper-layout').hidden = false;
  }

  async function importPaper(load) {
    if (importing || asking) return;
    importing = true;
    updateControls();
    report('Reading paper locally…');
    try {
      showPaper(await load());
      report('');
    } catch (error) { report(error.message, true); }
    finally { importing = false; updateControls(); }
  }

  function addAnswer(question, answer) {
    const item = document.createElement('article');
    item.className = 'paper-turn';
    const title = document.createElement('strong');
    title.textContent = question;
    const body = document.createElement('p');
    const citation = /\[(E\d+)\]/g;
    let start = 0;
    for (const match of answer.text.matchAll(citation)) {
      body.append(document.createTextNode(answer.text.slice(start, match.index)));
      if (answer.citations.includes(match[1])) body.append(button(match[0], () => browseEvidence(match[1])));
      start = match.index + match[0].length;
    }
    body.append(document.createTextNode(answer.text.slice(start)));
    if (answer.uncitedSources.length) {
      const links = document.createElement('div');
      links.className = 'paper-actions';
      for (const source of answer.uncitedSources) links.append(button(sourceLabel(source), () => browseEvidence(source.id)));
      item.append(title, body, links);
    } else {
      item.append(title, body);
    }
    const usage = document.createElement('small');
    usage.textContent = answer.direct ? 'Read directly from the paper · 0 model tokens'
      : answer.cached ? 'Reused this answer without an API call.'
      : answer.inputTokens === null || answer.outputTokens === null ? answer.excerptCount + ' excerpts sent'
        : answer.excerptCount + ' excerpts · ' + answer.inputTokens + ' input / ' + answer.outputTokens + ' output tokens';
    item.append(usage);
    if (answer.incomplete) item.append(document.createTextNode(' Answer reached the output limit.'));
    el('paper-conversation').append(item);
    item.scrollIntoView({ block: 'nearest' });
  }

  async function ask(question, mode) {
    if (!paper || !modelReady || asking || importing || !question) return;
    asking = true;
    updateControls();
    report('Looking up evidence and asking ' + modelLabel + '…');
    try {
      const answer = await api.askPaper({ id: paper.id, question, mode, previous: mode === 'question' ? previousQuestion : '' });
      previousQuestion = question;
      if (mode === 'question') prompt.value = '';
      addAnswer(question, answer);
      report('');
    } catch (error) { report(error.message, true); }
    finally { asking = false; updateControls(); }
  }

  async function openPapers() {
    if (dialog.open || document.querySelector('dialog[open]')) return;
    dialog.showModal();
    try {
      const settings = await api.settings();
      modelReady = settings.paperReady;
      const url = new URL(settings.chatUrl);
      modelLabel = settings.paperProvider === 'openai' ? 'OpenAI' : settings.chatModel;
      const local = settings.paperProvider === 'chat' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      el('paper-privacy').textContent = 'Uses up to six excerpts per request · ' + (local ? 'Local model' : settings.paperProvider === 'openai' ? 'OpenAI' : url.host);
    }
    catch (error) { report(error.message, true); }
    updateControls();
  }
  el('papers-button').onclick = openPapers;
  function showScreenPaper(result) {
    showPaper(result.paper);
    const visual = window.openPointerGuides?.match(result.context);
    el('paper-visual-guide').hidden = !visual;
    report(!visual && paper.brief.filter(item => item.evidence).length < 3
      ? 'This selection yielded a few excerpts. Capture more views for a broader brief.' : '');
    updateControls();
  }
  api.onReadScreen(async result => {
    await openPapers();
    if (dialog.open) showScreenPaper(result);
  });
  el('close-papers').onclick = () => dialog.close();
  el('paper-open-screen').onclick = async () => {
    if (asking || importing) return;
    importing = true;
    updateControls();
    report('');
    try {
      const result = await api.openPaperScreen(el('display').value);
      if (result) showScreenPaper(result);
    } catch (error) { report(error.message, true); }
    finally { importing = false; updateControls(); }
  };
  el('paper-visual-guide').onclick = () => window.openPointerGuides?.open();
  el('paper-start-guide').onclick = () => startGuide();
  el('paper-guide-previous').onclick = () => startGuide(guideStep - 1);
  el('paper-guide-next').onclick = () => startGuide(guideStep + 1);
  el('paper-zoom').onclick = () => setZoom(el('paper-zoom').getAttribute('aria-pressed') !== 'true');
  el('paper-highlight').onclick = async () => {
    if (!screenSource) return;
    const control = el('paper-highlight');
    const status = el('paper-highlight-status');
    status.hidden = true;
    control.disabled = true;
    try { await api.highlightPaperExcerpt(paper.id, screenSource.id); }
    catch (error) {
      status.textContent = error.message;
      status.hidden = false;
    }
    finally { control.disabled = !screenSource?.box; }
  };
  el('paper-settings').onclick = () => {
    dialog.close();
    el('settings-button').click();
    document.querySelector('[name=paperKey]').focus();
  };
  el('paper-file').onchange = event => {
    const file = event.currentTarget.files[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      report('Choose a PDF under 25 MB.', true);
      event.currentTarget.value = '';
      return;
    }
    importPaper(async () => api.openPaperPdf(file.name, await file.arrayBuffer()));
    event.currentTarget.value = '';
  };
  el('paper-text-form').onsubmit = event => {
    event.preventDefault();
    importPaper(() => api.openPaperText(el('paper-title').value, el('paper-text').value));
  };
  el('paper-summarize').onclick = () => ask('Summarize the research question, contribution, evidence, and caveats.', 'brief');
  el('paper-critique').onclick = () => ask('Critique the methods, assumptions, results, and limitations.', 'critique');
  el('paper-question-form').onsubmit = event => {
    event.preventDefault();
    ask(prompt.value.trim(), 'question');
  };
  el('paper-stop').onclick = () => api.cancel('paper-ask').catch(error => report(error.message, true));
  el('close-paper-evidence').onclick = () => {
    evidenceRequest++;
    el('paper-evidence').hidden = true;
  };
  updateControls();
})();
