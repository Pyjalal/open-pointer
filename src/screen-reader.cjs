const { createHash } = require('node:crypto');
const { evidenceTerms } = require('./answer-text.cjs');

const regionLimit = 12;

function screenSource(sources, display, displays) {
  const exact = sources.find(source => source.display_id === String(display.id));
  if (exact) return exact;
  if (!displays.some(item => item.id === display.id) || sources.length !== displays.length) return undefined;
  if (sources.length === 1) return sources[0];
  const otherDisplayIds = displays.filter(item => item.id !== display.id).map(item => String(item.id));
  if (!otherDisplayIds.every(id => sources.some(source => source.display_id === id))) return undefined;
  return sources.find(source => !otherDisplayIds.includes(source.display_id));
}

function cropRegion(image, region) {
  const { x, y, width, height } = region || {};
  if (![x, y, width, height].every(Number.isFinite) ||
      x < 0 || y < 0 || width < .025 || height < .025 || x + width > 1.00001 || y + height > 1.00001) {
    throw new Error('Drag around the text you want to read.');
  }
  const size = image.getSize();
  const left = Math.floor(x * size.width);
  const top = Math.floor(y * size.height);
  return image.crop({
    x: left, y: top,
    width: Math.min(size.width - left, Math.ceil((x + width) * size.width) - left),
    height: Math.min(size.height - top, Math.ceil((y + height) * size.height) - top),
  });
}

const fingerprint = png => createHash('sha256').update(png).digest('hex');

function readLines(result, splitColumns = false) {
  let groups = result.filter(line => Array.isArray(line) && line.length);
  if (splitColumns) {
    for (const gutter of [.5, .46, .54, .42, .58]) {
      const splits = groups.map(words => {
        const left = words.filter(word => word.right <= gutter);
        const right = words.filter(word => word.left >= gutter);
        return left.length >= 2 && right.length >= 2 && left.length + right.length === words.length &&
          Math.min(...right.map(word => word.left)) - Math.max(...left.map(word => word.right)) > .025
          ? [left, right] : [words];
      });
      if (splits.filter(split => split.length === 2).length < 5) continue;
      groups = splits.flat();
      break;
    }
  }
  return groups.map(words => ({
    text: words.map(word => word.text).join(' ').trim(),
    left: Math.min(...words.map(word => word.left)),
    top: Math.min(...words.map(word => word.top)),
    right: Math.max(...words.map(word => word.right)),
    bottom: Math.max(...words.map(word => word.bottom)),
  })).filter(line => line.text && [line.left, line.top, line.right, line.bottom].every(Number.isFinite));
}

function ocrImage(image) {
  const { width, height } = image.getSize();
  const factor = Math.max(1, Math.min(2.6, 1580 / width, 2500 / Math.max(width, height)));
  return factor > 1.06 ? image.resize({
    width: Math.round(width * factor), height: Math.round(height * factor), quality: 'best',
  }) : image;
}

function readingOrder(lines) {
  const byHeight = (a, b) => a.top - b.top || a.left - b.left;
  const ordered = [...lines].sort(byHeight);
  for (const gutter of [.5, .46, .54, .42, .58]) {
    const left = ordered.filter(line => line.right < gutter && line.left < gutter - .16);
    const right = ordered.filter(line => line.left >= gutter && line.right > gutter + .16);
    if (left.length < 4 || right.length < 4) continue;
    const top = Math.max(left[0].top, right[0].top);
    const bottom = Math.min(left.at(-1).bottom, right.at(-1).bottom);
    if (bottom - top < .18) continue;
    const across = ordered.filter(line => line.left < gutter - .05 && line.right > gutter + .05 && line.top >= top && line.bottom <= bottom);
    if (across.length > 1) continue;
    const reordered = [];
    let block = [];
    for (const line of ordered) {
      if (line.left < gutter - .05 && line.right > gutter + .05) {
        reordered.push(...block.filter(item => item.left < gutter), ...block.filter(item => item.left >= gutter), line);
        block = [];
      } else {
        block.push(line);
      }
    }
    return reordered.concat(block.filter(line => line.left < gutter), block.filter(line => line.left >= gutter));
  }
  return ordered;
}

const normalize = value => value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';

function sharedReadingLine(previous, lines) {
  const previousText = new Set(previous.map(line => normalize(line.text)));
  return lines.some(line => {
    const text = normalize(line.text);
    return text.length >= 28 && text.split(' ').length >= 5 && previousText.has(text);
  });
}

function appendView(views, view) {
  const text = normalize(view.lines.map(line => line.text).join(' '));
  if (views.some(item => item.hash === view.hash || normalize(item.lines.map(line => line.text).join(' ')) === text)) return false;
  const previous = views.at(-1)?.lines || [];
  const old = previous.slice(-18).map(line => normalize(line.text));
  const fresh = view.lines.slice(0, 18).map(line => normalize(line.text));
  let overlap = Math.min(old.length, fresh.length);
  while (overlap && (old.slice(-overlap).join(' ') !== fresh.slice(0, overlap).join(' ') ||
    fresh.slice(0, overlap).join(' ').length < 24)) overlap--;
  view.overlap = overlap;
  views.push(view);
  return true;
}

function viewText(view) {
  let previous;
  return view.lines.slice(view.overlap).map(line => {
    const gap = previous && line.top - previous.bottom;
    const continuedWord = previous?.text.endsWith('-') && /^\p{Ll}/u.test(line.text) && gap > -.025 && gap < .055;
    const paragraph = !continuedWord && previous && (gap > Math.max(.012, (previous.bottom - previous.top) * .85) || gap < -.025);
    previous = line;
    return (paragraph ? '\n' : '') + line.text;
  }).join('\n');
}

function screenTitle(view) {
  const first = view.lines[0]?.text.trim() || '';
  if (first.length < 8 || first.length > 115 || !/^\p{Lu}/u.test(first) ||
      /[.?!,:;-]$/.test(first) || /^(?:abstract|introduction|methods|results|conclusion|references)$/i.test(first) ||
      /^(?:we|in this|this paper|researchers|the results|the authors)\b/i.test(first)) return 'Screen reading';
  return first;
}

function excerptBox(view, text) {
  const excerpt = ' ' + normalize(text) + ' ';
  const matches = view.lines.filter(line => {
    const words = normalize(line.text);
    return words.length >= 12 && excerpt.includes(' ' + words + ' ');
  });
  if (!matches.length) return null;
  const first = matches[0];
  const lines = matches.filter(line => Math.abs(line.top - first.top) < .18 && Math.abs(line.left - first.left) < .16).slice(0, 5);
  return {
    x: Math.min(...lines.map(line => line.left)),
    y: Math.min(...lines.map(line => line.top)),
    width: Math.max(...lines.map(line => line.right)) - Math.min(...lines.map(line => line.left)),
    height: Math.max(...lines.map(line => line.bottom)) - Math.min(...lines.map(line => line.top)),
  };
}

function quoteLocation(ocr, quote, sentText) {
  const normalizedQuote = normalize(quote);
  const terms = normalizedQuote.split(' ');
  if (terms.length < 4 || terms.length > 24) return null;
  if (!(' ' + normalize(sentText) + ' ').includes(' ' + normalizedQuote + ' ')) return null;
  const words = ocr.filter(Array.isArray).flatMap((line, lineIndex) => line.flatMap(word => {
    const [left, right, top, bottom] = [word.left, word.right, word.top, word.bottom];
    if (![left, right, top, bottom].every(value => Number.isFinite(value) && value >= 0 && value <= 1) ||
        right <= left || bottom <= top) return [];
    return normalize(word.text).split(' ').filter(Boolean).map(term => ({ term, word, lineIndex }));
  }));
  let match;
  for (let start = 0; start <= words.length - terms.length; start++) {
    if (!terms.every((term, index) => words[start + index].term === term)) continue;
    if (match) return null;
    match = words.slice(start, start + terms.length);
  }
  if (!match || match.at(-1).lineIndex - match[0].lineIndex > 2) return null;
  const observed = [...new Set(match.map(item => item.word))];
  const x = Math.min(...observed.map(word => word.left));
  const y = Math.min(...observed.map(word => word.top));
  const width = Math.max(...observed.map(word => word.right)) - x;
  const height = Math.max(...observed.map(word => word.bottom)) - y;
  if (height > .35) return null;
  return { text: observed.map(word => word.text).join(' '), box: { x, y, width, height } };
}

function relatedPassage(lines, sentText, question, answer) {
  const keywords = text => evidenceTerms(text)
    .filter(word => word.length >= 3).map(word => word.length > 7 ? word.replace(/ly$/, '') : word);
  const pairs = words => new Set(words.slice(1).map((word, index) => words[index] + ' ' + word));
  const clues = keywords(answer);
  const answerWords = new Set(clues);
  const questionWords = new Set(keywords(question));
  const answerPairs = pairs(clues);
  const sentLines = new Set(sentText.split('\n'));
  const ranked = [];
  for (const [index, first] of lines.entries()) {
    if (!sentLines.has(first.text)) continue;
    const next = lines[index + 1];
    const neighboring = next && sentLines.has(next.text) && Math.abs(next.left - first.left) < .24 &&
      next.top >= first.top && next.bottom - first.top < .23;
    for (const selected of neighboring ? [[first], [first, next]] : [[first]]) {
      const text = selected.map(line => line.text).join(' ');
      if (text.length < 28 || text.length > 270) continue;
      const words = keywords(text);
      const vocabulary = [...new Set(words)];
      const answerHits = vocabulary.filter(word => answerWords.has(word)).length;
      const questionHits = vocabulary.filter(word => questionWords.has(word)).length;
      const adjacentHits = [...pairs(words)].filter(pair => answerPairs.has(pair)).length;
      if (answerHits < 2 || (!adjacentHits && (answerHits < 3 || !questionHits))) continue;
      const score = 3 * answerHits + questionHits + 4 * adjacentHits - (selected.length - 1);
      ranked.push({ selected, text, score });
    }
  }
  ranked.sort((a, b) => b.score - a.score || a.selected.length - b.selected.length);
  const best = ranked[0];
  if (!best) return null;
  const overlap = candidate => candidate.selected.some(line => best.selected.includes(line));
  if (ranked.some(candidate => !overlap(candidate) && candidate.score >= best.score - 2)) return null;
  const x = Math.min(...best.selected.map(line => line.left));
  const y = Math.min(...best.selected.map(line => line.top));
  return {
    text: best.text, related: true,
    box: {
      x, y, width: Math.max(...best.selected.map(line => line.right)) - x,
      height: Math.max(...best.selected.map(line => line.bottom)) - y,
    },
  };
}

function citationPassages(view, excerpts, question, answer) {
  if (!excerpts.length) return [];
  const lineSets = excerpts.map(excerpt => {
    const normalized = ' ' + normalize(excerpt.text) + ' ';
    return view.lines.filter(line => {
      const text = normalize(line.text);
      return text.length >= 12 && normalized.includes(' ' + text + ' ');
    });
  });
  const passage = lines => relatedPassage(view.lines, lines.map(line => line.text).join('\n'), question, answer);
  const citations = excerpts.map(({ text, section }, index) => {
    const focused = text.length > 270 && passage(lineSets[index]);
    if (focused) return { text: focused.text, box: focused.box, section };
    const excerpt = text.length <= 270 ? text : text.slice(0, 271).replace(/\s+\S*$/, '').trimEnd() + '…';
    return { text: excerpt, box: excerptBox(view, excerpt.replace(/…$/, '')), section };
  });
  const alreadyCited = new Set(lineSets.flat());
  const related = passage(view.lines.filter(line => !alreadyCited.has(line)));
  return related ? [...citations, related] : citations;
}

module.exports = { regionLimit, screenSource, cropRegion, fingerprint, readLines, readingOrder, ocrImage, appendView, viewText, screenTitle, excerptBox, quoteLocation, relatedPassage, citationPassages, sharedReadingLine };
