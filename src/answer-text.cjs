const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
const stop = new Set('a an and are as at be by can do does for from how in is it its me of on or paper please show that the their this to was were what when where which who why with would you'.split(' '));

function evidenceTerms(text) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .filter(word => (word.length > 1 || /^[2-8]$/.test(word)) && !stop.has(word))
    .map(word => word.length > 5 ? word.replace(/(?:ing|ed|s)$/, '') : word);
}

function conciseAnswer(text, truncated = false) {
  const parts = [...sentences.segment(text)];
  const seen = new Set();
  return parts.filter(({ segment }, index) => {
    const sentence = segment.trim().toLowerCase();
    if (seen.has(sentence)) return false;
    if (truncated && index === parts.length - 1 && sentence.length > 16 &&
        !/[.!?\]]$/.test(sentence) && [...seen].some(previous => previous.startsWith(sentence))) return false;
    seen.add(sentence);
    return true;
  }).map(({ segment }) => segment).join('').trim();
}

function partialAnswer(text, field) {
  const match = /^\{\s*"(text|answer)"\s*:\s*"((?:[^"\\]|\\.)*)/s.exec(text);
  if (match?.[1] !== field) return '';
  try { return JSON.parse('"' + match[2] + '"'); }
  catch { return ''; }
}

function shortScreenAnswer(text, preferComplete = false) {
  const parts = [...sentences.segment(text)].slice(0, 2);
  const preview = parts.map(item => item.segment).join('').trim();
  const words = [...preview.matchAll(/\S+/g)];
  if (words.length <= 45) return preview;
  const first = parts[0].segment.trim();
  if (preferComplete && parts.length > 1 && first.split(/\s+/).length <= 45) return first;
  return preview.slice(0, words[45].index).trimEnd() + '…';
}

function stripResponseFields(text, preview = false) {
  const field = /(?:^|\r?\n)[ \t]*(?:point(?:\.\w+)?|follow[ _-]?ups|sourceQuote|reasoning_content)\s*:|(?:^|\r?\n)[ \t]*steps\s*:\s*\r?\n[ \t]*-\s*point(?:[.:]|\s*$)/i.exec(text);
  if (field) return text.slice(0, field.index).trim();
  if (preview && /^steps\s*:\s*(?:-\s*[a-z]*)?$/i.test(text.trim())) return '';
  return text;
}

module.exports = { conciseAnswer, partialAnswer, evidenceTerms, shortScreenAnswer, stripResponseFields };
