const { randomUUID } = require('node:crypto');
const { evidenceTerms: terms } = require('./answer-text.cjs');

const lenses = [
  { title: 'Question and context', sections: ['Introduction', 'Abstract', 'Background'], cues: /\b(challenge|problem|question|gap|aim|goal)\b/i },
  { title: 'Main contribution', sections: ['Contributions', 'Abstract', 'Conclusion'], cues: /\b(propose|introduce|present|contribut|novel|develop|outline)\w*/i },
  { title: 'Methods', sections: ['Methods', 'Experiment'], cues: /\b(method|dataset|procedure|framework|experiment|architecture|sampling)\w*/i },
  { title: 'Evidence and results', sections: ['Results', 'Experiment', 'Figures and tables'], cues: /\b(we found|we observed|we measured|we report|outperform\w*|confidence interval|accuracy (?:was|reached)|\d+(?:[.,]\d+)?\s*(?:percent|%|BLEU|ROUGE|F1|dB))/i },
  { title: 'Limitations', sections: ['Limitations', 'Discussion'], cues: /\b(limitation|caveat|threats to validity|cannot generalize|small sample)\w*/i },
];

const headingRules = [
  ['Abstract', /^(abstract|summary)$/i],
  ['Introduction', /^introduc(?:tion|tory remarks)$/i],
  ['Background', /^(background|related work|literature review|prior work|preliminaries)$/i],
  ['Contributions', /^(contributions?|(?:our|main) contributions?)$/i],
  ['Methods', /^(methods?|methodology|materials and methods|implementation|approach|study design|data collection|model|algorithm|our approach)$/i],
  ['Experiment', /^(experiments?|experimental setup|evaluation|case study|evaluation setup)$/i],
  ['Results', /^(results?(?: and discussion)?|findings|performance|evaluation results)$/i],
  ['Discussion', /^discussion$/i],
  ['Limitations', /^(limitations?|threats to validity|future work|limitations and future work)$/i],
  ['Conclusion', /^(conclusions?|conclusions? and future work|concluding remarks)$/i],
  ['References', /^(references|bibliography|acknowledg(?:e)?ments)$/i],
  ['Appendix', /^(appendix|supplementary materials?)\b/i],
];
const countNames = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

function recognizeHeading(line) {
  if (/^\d+\.\s+[^:]{1,45}\s*:/.test(line)) return null;
  const clean = line.replace(/^\s*(?:(?:\d+(?:\.\d+)*)\.?|[IVX]+[.)])\s+/i, '').trim();
  const separator = /^([^:—–]{3,45})[:—–]\s*(\S.*)$/.exec(clean);
  const key = (separator?.[1] || clean).trim();
  const matched = headingRules.find(([, pattern]) => pattern.test(key));
  if (matched) return { name: matched[0], remaining: separator?.[2] || '' };
  if (!separator && clean.length <= 65 && /^[\p{L}][\p{L}\p{N} /&-]+$/u.test(clean) &&
      (/^\d+\.\d+\s/.test(line) || (/^\d+\.\s/.test(line) && clean === clean.toUpperCase()))) {
    return { name: clean, remaining: '' };
  }
  return null;
}

function makeChunks(pages) {
  const chunks = [];
  let section = 'Opening';
  for (const page of pages) {
    let pending = '';
    const save = text => {
      if (text.length < 26) return;
      const words = terms(text);
      chunks.push({ id: 'E' + (chunks.length + 1), section, page: page.number, text, words, vocabulary: new Set(words) });
    };
    const flush = () => {
      let rest = pending.trim();
      while (rest.length > 620) {
        const boundary = Math.max(rest.lastIndexOf('. ', 620) + 1, rest.lastIndexOf('; ', 620) + 1);
        const split = boundary > 330 ? boundary : Math.max(1, rest.lastIndexOf(' ', 620));
        const end = split > 100 ? split : 620;
        save(rest.slice(0, end).trim());
        rest = rest.slice(end).trim();
      }
      save(rest);
      pending = '';
    };
    for (const raw of page.text.split(/\r?\n/)) {
      const line = raw.trim().replace(/\s+/g, ' ');
      if (!line) { flush(); continue; }
      if (/^(?:page\s+)?\d+(?:\s*\/\s*\d+)?$/i.test(line)) continue;
      const heading = recognizeHeading(line);
      if (heading) {
        flush();
        section = heading.name;
        pending = heading.remaining;
        continue;
      }
      if (/^(?:Fig(?:ure)?\.?|Table|Algorithm)\s+\d+[.:\s]/i.test(line)) {
        flush();
        const previous = section;
        section = 'Figures and tables';
        pending = line;
        flush();
        section = previous;
        continue;
      }
      if (pending.endsWith('-') && /^\p{Ll}/u.test(line)) pending = pending.slice(0, -1) + line;
      else pending += (pending ? ' ' : '') + line;
      if (pending.length >= 620) flush();
    }
    flush();
  }
  return chunks.filter(item => item.section !== 'References');
}

function findTitle(pages, supplied) {
  const rawTitle = supplied?.trim();
  if (rawTitle && rawTitle.length <= 220 && !/^(?:untitled|document|unknown)$/i.test(rawTitle)) return rawTitle;
  return pages[0]?.text.split(/\r?\n/).map(line => line.trim()).find(line =>
    line.length >= 5 && line.length <= 180 && !/^(?:arxiv|doi|proceedings|journal of|copyright|https?:)/i.test(line) &&
    !recognizeHeading(line)) || 'Untitled paper';
}

function quickBrief(chunks) {
  const used = new Set();
  return lenses.map(({ title, sections, cues }) => {
    const ranked = chunks.map((chunk, index) => {
      const justHeading = chunk.text.length < 65 && chunk.text === chunk.text.toUpperCase() &&
        chunk.text !== chunk.text.toLowerCase();
      const section = sections.indexOf(chunk.section);
      const cue = cues.test(chunk.text);
      let relevance = (section >= 0 ? 10 - section * 2 : 0) + (cue ? 5 : 0);
      if (justHeading) relevance = 0;
      if (title === 'Limitations' && chunk.section !== 'Limitations' && !cue) relevance = 0;
      const questionOnly = /^[\s\S]{0,300}\?$/.test(chunk.text) && !/\.\s+\p{Lu}/u.test(chunk.text.replace(/^\d+\.\s+/, ''));
      const clippedLine = chunk.text.length < 130 && chunk.text.endsWith('-');
      return { chunk, relevance, score: relevance - (used.has(chunk.id) ? 4 : 0) - (questionOnly || clippedLine ? 8 : 0), index };
    }).filter(item => item.relevance > 0).sort((a, b) => b.score - a.score || a.index - b.index);
    const selected = ranked[0]?.chunk;
    if (selected) used.add(selected.id);
    return { title, evidence: selected ? excerpt(selected, 340) : null };
  });
}

function shorten(value, max) {
  if (value.length <= max) return value;
  const boundary = value.lastIndexOf(' ', max - 1);
  return value.slice(0, boundary > max / 2 ? boundary : max - 1).trimEnd() + '…';
}

function excerpt(chunk, limit = 620) {
  return { id: chunk.id, page: chunk.page, section: chunk.section, text: shorten(chunk.text, limit) };
}

function indexPaper(pages, { title, name = '', pageCount = null, screen = false } = {}) {
  const chunks = makeChunks(pages);
  if (!chunks.length) throw new Error('There is not enough readable text. Try pasting text from the paper.');
  let brief = quickBrief(chunks);
  const recognized = brief.filter(item => item.evidence);
  if (screen && recognized.length < 2) {
    const selected = chunks.find(chunk => chunk.text.length >= 80 && /[.!?]$/.test(chunk.text)) || chunks[0];
    brief = [{ title: 'Selected passage', evidence: excerpt(selected, 340) },
      ...recognized.filter(item => item.evidence.id !== selected.id)];
  }
  const frequency = new Map();
  for (const chunk of chunks) {
    for (const word of chunk.vocabulary) frequency.set(word, (frequency.get(word) || 0) + 1);
  }
  return {
    id: randomUUID(), title: findTitle(pages, title), name, pageCount, chunks, frequency, brief,
    sections: [...new Set(chunks.map(chunk => chunk.section))],
  };
}

function publicPaper(paper) {
  const { id, title, name, pageCount, brief, sections } = paper;
  return { id, title, name, pageCount, brief, sections };
}

function chooseEvidence(paper, question, mode = 'question', previous = '') {
  const queryWords = terms(question);
  const query = [...new Set(queryWords)];
  const pairs = new Set(queryWords.slice(1).map((word, index) => queryWords[index] + ' ' + word));
  const history = new Set(terms(previous));
  const page = /\bpage\s+(\d{1,3})\b/i.exec(question)?.[1];
  const focus = lenses.find(item => item.cues.test(question));
  const listQuestion = mode === 'question' && /\b(list|enumerate|all|how many|steps?)\b/i.test(question);
  const selected = [];
  const byId = new Map(paper.chunks.map(chunk => [chunk.id, chunk]));
  if (mode === 'brief') {
    for (const row of paper.brief) {
      const chunk = byId.get(row.evidence?.id);
      if (chunk) selected.push(chunk);
    }
  }
  const ranked = paper.chunks.map((chunk, index) => {
    let relevance = (Number(page) === chunk.page ? 19 : 0) + (focus?.sections.includes(chunk.section) ? 3 : 0);
    for (const word of query) {
      if (chunk.vocabulary.has(word)) {
        relevance += 1 + Math.log(1 + paper.chunks.length / (paper.frequency.get(word) || 1));
      }
    }
    const exact = new Set();
    for (let i = 1; i < chunk.words.length; i++) {
      const phrase = chunk.words[i - 1] + ' ' + chunk.words[i];
      if (pairs.has(phrase)) exact.add(phrase);
    }
    for (const phrase of exact) for (const word of phrase.split(' ')) {
      relevance += Math.log(1 + paper.chunks.length / (paper.frequency.get(word) || 1));
    }
    for (const word of history) if (chunk.vocabulary.has(word)) relevance += .12;
    if (chunk.section === 'Abstract') relevance += .7;
    return { chunk, relevance, index };
  }).sort((a, b) => b.relevance - a.relevance || a.index - b.index);

  const seen = new Set(selected.map(chunk => chunk.text.toLowerCase()));
  if (listQuestion && ranked[0]?.relevance > 1) {
    const lead = ranked[0];
    const neighbors = [lead.chunk, ...paper.chunks.slice(Math.max(0, lead.index - 1), lead.index + 2)]
      .filter(chunk => chunk.section === lead.chunk.section && chunk.page === lead.chunk.page);
    for (const chunk of neighbors) {
      if (seen.has(chunk.text.toLowerCase())) continue;
      seen.add(chunk.text.toLowerCase());
      selected.push(chunk);
    }
  }
  for (const { chunk, relevance } of ranked) {
    if (selected.length >= (mode === 'question' ? 4 : 6)) break;
    if (selected.length >= 2 && relevance < 1) break;
    if (mode === 'question' && !listQuestion && selected.length >= 2 && relevance < ranked[0].relevance * .42) break;
    if (seen.has(chunk.text.toLowerCase())) continue;
    seen.add(chunk.text.toLowerCase());
    selected.push(chunk);
  }
  return selected.slice(0, 6).map(chunk => excerpt(chunk));
}

function findExcerpt(paper, id) {
  const chunk = paper.chunks.find(item => item.id === id);
  return chunk ? excerpt(chunk) : null;
}

function enumeratedAnswer(question, evidence) {
  if (!/\b(?:list|enumerate|name|what are)\b/i.test(question)) return null;
  const query = terms(question);
  const pair = query.findIndex((word, index) => (countNames.includes(word) || /^[2-8]$/.test(word)) && query[index + 1]);
  if (pair < 0) return null;
  const count = Number(query[pair]) || countNames.indexOf(query[pair]) + 2;
  const topics = [count, countNames[count - 2]].map(label => ' ' + label + ' ' + query[pair + 1] + ' ');
  for (const source of evidence) {
    const matches = [...source.text.matchAll(/\b(\d+)\.\s+([\p{L}][\p{L}\p{M}\p{N} /&-]{0,34})\s*:/gu)];
    const first = matches.findIndex(match => match[1] === '1');
    if (first < 0) continue;
    const prior = evidence.find(item => item.page === source.page && item.section === source.section &&
      Number(item.id.slice(1)) === Number(source.id.slice(1)) - 1);
    const beforeList = source.text.slice(0, matches[first].index);
    const preceding = (!beforeList.trim() && prior?.text.trimEnd().endsWith(':') ? prior.text : beforeList).slice(-160);
    const preamble = ' ' + terms(preceding).join(' ') + ' ';
    if (!topics.some(topic => preamble.includes(topic))) continue;
    const items = matches.slice(first, first + count);
    if (items.length !== count || items.some((item, index) => Number(item[1]) !== index + 1) ||
        Number(matches[first + count]?.[1]) === count + 1) continue;
    const labels = items.map(item => item[2].trim());
    if (new Set(labels.map(label => label.toLowerCase())).size !== count) continue;
    return { labels, source };
  }
  return null;
}

function relativeMetricAnswer(question, evidence) {
  const metric = /\b(throughput|latency|accuracy|runtime|speed|memory usage)\b/i.exec(question)?.[1];
  const baseline = /\b(?:compared (?:to|with)|versus)\s+([^?]+)\??$/i.exec(question)?.[1];
  if (!metric || !baseline) return null;
  const questionForm = new RegExp('^\\s*(?:(?:by )?how much\\b|what (?:(?:is|was) )?(?:the )?(?:reported )?' +
    metric + '(?: (?:improvement|difference|change|gain|reduction))? (?:does|did|is|was|compared|versus)\\b)', 'i');
  if (!questionForm.test(question)) return null;
  const baselineWords = terms(baseline).join(' ');
  if (!baselineWords) return null;
  const pattern = new RegExp(
    '(?<![\\w.,])\\d+(?:[.,]\\d+)?\\s*(?:[×x%]|times\\b|percent\\b)\\s+' +
    '(?:higher|lower|greater|less)\\s+' + metric + '\\s+than\\s+([\\p{L}\\p{N}][\\p{L}\\p{N} -]*)', 'giu');
  const candidates = new Map();
  const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
  for (const source of evidence) {
    for (const match of source.text.matchAll(pattern)) {
      if (terms(match[1]).join(' ') !== baselineWords) continue;
      // Keep the whole sentence so any conditions on the comparison stay with the figure.
      const sentence = [...sentences.segment(source.text)]
        .find(item => item.index <= match.index && item.index + item.segment.length >= match.index + match[0].length);
      if (!sentence) continue;
      const text = sentence.segment.trim();
      if (/\b(?:no|not|never|without)\b/i.test(text) || !/[.!?]$/.test(text)) continue;
      candidates.set(text, { text, source });
    }
  }
  return candidates.size === 1 ? candidates.values().next().value : null;
}

module.exports = { indexPaper, publicPaper, chooseEvidence, findExcerpt, enumeratedAnswer, relativeMetricAnswer };
