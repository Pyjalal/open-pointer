(() => {
  'use strict';
  const query = new URLSearchParams(location.search);
  const id = query.get('id') || '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const heading = document.querySelector('h1');
  const stage = document.querySelector('main');
  let frame;

  function label(title, drafting) {
    heading.textContent = title || 'Graphic';
    document.body.classList.toggle('drafting', Boolean(drafting));
    document.querySelector('.status').textContent = drafting ? 'Pip is drawing\u2026' : '';
  }

  function load(version, title) {
    const next = document.createElement('iframe');
    next.setAttribute('sandbox', 'allow-scripts');
    next.setAttribute('referrerpolicy', 'no-referrer');
    next.title = title || 'Graphic';
    next.className = 'pending';
    next.addEventListener('load', () => {
      for (const stale of stage.querySelectorAll('iframe')) if (stale !== next) stale.remove();
      next.className = '';
      frame = next;
    }, { once: true });
    next.src = 'pipdesk-graphic://view/' + id + '?v=' + version;
    stage.append(next);
  }

  document.body.className = query.get('mode') === 'overlay' ? 'overlay' : 'panel';
  label(query.get('title'), query.get('drafting'));
  load(0, query.get('title'));
  window.graphicWindow.onUpdate(state => {
    label(state.title, state.drafting);
    load(state.version, state.title);
  });
  addEventListener('message', event => {
    if (!frame || event.source !== frame.contentWindow) return;
    const question = event.data && event.data.pipdeskAsk;
    if (typeof question === 'string' && question.trim()) window.graphicWindow.ask(question.slice(0, 300));
  });
  const close = () => window.graphicWindow.close();
  document.querySelector('.close').addEventListener('click', close);
  addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
})();
