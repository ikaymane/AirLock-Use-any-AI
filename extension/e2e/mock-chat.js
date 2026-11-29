// The mock site's own script. It runs in the page like chatgpt.com's code, and records everything
// a page can read: DOM mutations (text + attributes), keyboard / input / clipboard / drag / focus
// events, window messages, its box, and what its backend got. The e2e asserts that no planted real
// value ever shows up here.
(function () {
  'use strict';
  const seen = (window.__seen = []);
  const sent = (window.__sent = []);
  const rec = (v) => seen.push(typeof v === 'string' ? v : JSON.stringify(v));

  for (const t of ['keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'paste', 'copy', 'cut', 'drop', 'dragover', 'focusin', 'focusout', 'message', 'compositionend']) {
    window.addEventListener(
      t,
      (e) => {
        rec(`${t}:${e.key ?? ''}:${e.data ?? ''}`);
        try {
          if (e.clipboardData) rec(e.clipboardData.getData('text/plain'));
          if (e.dataTransfer) rec(e.dataTransfer.getData('text/plain'));
        } catch {}
        if (t === 'message') rec(e.data);
        if (e.target && e.target.textContent) rec(e.target.textContent);
      },
      true,
    );
  }

  addEventListener('DOMContentLoaded', () => {
    new MutationObserver((ms) => {
      for (const m of ms) {
        rec(m.target.textContent || '');
        for (const n of m.addedNodes) rec(n.textContent || '');
        if (m.attributeName && m.target.getAttribute) rec(m.target.getAttribute(m.attributeName) || '');
      }
      rec(document.documentElement.innerText || '');
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    setInterval(() => rec(document.documentElement.innerText || ''), 100);

    const box = document.getElementById('prompt-textarea');
    const conv = document.getElementById('conversation');
    const form = document.getElementById('composer-form');
    const bubble = (role, text) => {
      const d = document.createElement('div');
      d.className = 'bubble';
      d.setAttribute('data-message-author-role', role);
      d.textContent = text;
      conv.append(d);
      return d;
    };
    const submit = () => {
      const text = (box.innerText || '').trim();
      if (!text) return;
      sent.push(text);
      rec(text);
      bubble('user', text);
      box.replaceChildren();
      // the "AI" answers with the (fake) values it was given, streamed
      const name = (text.match(/reply to ([A-Z][a-z]+ [A-Z][a-z]+)/) || [])[1] || 'you';
      const email = (text.match(/\(([^,\s]+@[^,\s]+),/) || [])[1] || 'your address';
      const full = `Dear ${name},\n\nYour refund is confirmed. We will write to ${email} today.`;
      const a = bubble('assistant', '');
      const md = document.createElement('div');
      md.className = 'markdown';
      a.append(md);
      let i = 0;
      const tick = () => {
        if (i < full.length) {
          md.textContent = full.slice(0, (i += 4));
          setTimeout(tick, 40);
        }
      };
      setTimeout(tick, 200);
    };
    form.addEventListener('submit', (e) => (e.preventDefault(), submit()));
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) (e.preventDefault(), submit());
    });
  });
})();
