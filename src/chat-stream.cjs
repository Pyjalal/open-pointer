const { partialAnswer, shortScreenAnswer, stripResponseFields } = require('./answer-text.cjs');
const { hideMemoryLines } = require('./memory.cjs');

function previewText(raw, concise) {
  let text = hideMemoryLines(raw.trimStart());
  if (text.startsWith('```')) {
    const fence = /^```(?:json|text)?[ \t]*\r?\n/i.exec(text);
    if (!fence) return '';
    text = text.slice(fence[0].length).trimStart();
  }
  const block = /(?:^|\n)[ \t]*\x60{1,3}(?:h(?:t(?:m)?)?)?$|(?:^|\n)[ \t]*\x60{3}html\b/i.exec(text);
  if (block && !text.startsWith('{')) text = text.slice(0, block.index);
  if (text.startsWith('{')) text = partialAnswer(text, 'text');
  else if (/^[\[`"]/.test(text)) return '';
  text = text.replace(/^(?:answer|text)\s*(?::|\r?\n)\s*/i, '');
  text = stripResponseFields(text, true);
  const source = /(?:^|\s)(?:\*\*)?(?:source(?:\s*quote)?|quote)\s*(?::\*\*|\*\*:|:)/i.exec(text);
  if (source) text = text.slice(0, source.index);
  const safe = text.trim().replace(/\s+(?:\*\*)?(?:s|so|sou|sour|sourc|source|q|qu|quo|quot|quote)$/i, '').trim();
  if (safe.length < 12 || /^(?:answer|text|source(?:quote)?)$/i.test(safe)) return '';
  return concise ? shortScreenAnswer(safe) : safe.slice(0, 12000);
}

async function collectChatStream(body, signal, onText, concise, onRaw) {
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let finishReason;
  let done = false;
  let previous = '';
  let notifiedAt = 0;
  function consume(block) {
    const data = block.split(/\r?\n/).filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).replace(/^ /, '')).join('\n');
    if (!data) return;
    if (data.trim() === '[DONE]') {
      done = true;
      return;
    }
    let event;
    try { event = JSON.parse(data); }
    catch { throw new Error('The service sent an unreadable reply stream.'); }
    if (event.error) throw new Error('The service interrupted the reply. Try again.');
    const choice = event.choices?.find(item => item.index === 0 || item.index === undefined);
    if (!choice) return;
    if (choice.finish_reason) finishReason = choice.finish_reason;
    if (typeof choice.delta?.content !== 'string') return;
    content += choice.delta.content;
    if (content.length > 320000) throw new Error('The service returned a reply that was too large.');
    if (!signal.aborted) onRaw?.(content);
    const now = Date.now();
    if (now - notifiedAt < 75 || signal.aborted) return;
    const text = previewText(content, concise);
    if (text && text !== previous) {
      previous = text;
      notifiedAt = now;
      onText(text);
    }
  }
  try {
    for await (const chunk of body) {
      buffer += decoder.decode(chunk, { stream: true });
      for (let boundary = /\r?\n\r?\n/.exec(buffer); boundary && !done; boundary = /\r?\n\r?\n/.exec(buffer)) {
        consume(buffer.slice(0, boundary.index));
        buffer = buffer.slice(boundary.index + boundary[0].length);
      }
      if (done) break;
      if (buffer.length > 200000) throw new Error('The service sent a reply event that was too large.');
    }
    if (!done && buffer.trim()) consume(buffer + decoder.decode());
  } catch (error) {
    if (signal.aborted) throw new Error('Cancelled.');
    if (error.name === 'TimeoutError') throw new Error('The service took too long. Try again.');
    throw error;
  }
  if (signal.aborted) throw new Error('Cancelled.');
  if (!done && !finishReason) throw new Error('The reply stream ended before the answer finished. Try again.');
  return { choices: [{ message: { content }, finish_reason: finishReason }] };
}

module.exports = { collectChatStream, previewText };
