// Tooltip: rest the mouse for 0.5 s, press and hold, or reach a data-tip element with the keyboard.
// Holding shows the tip without triggering the button. Uses popover to stay above open sheets.
'use strict';
(() => {
  const tip = document.createElement('div'); tip.id = 'tip'; tip.popover = 'manual'; tip.setAttribute('role', 'tooltip'); document.body.append(tip);
  let at = null, timer = 0, held = false, press = null, mouse = true;
  const of = (e) => (e.target instanceof Element ? e.target.closest('[data-tip]') : null);
  const text = (el) => window.tipText(el.dataset.tip, el);
  function hide() { clearTimeout(timer); timer = 0; at = null; tip.classList.remove('on'); if (tip.matches(':popover-open')) tip.hidePopover(); }
  function show(el) {
    const t = el.isConnected && text(el); if (!t) return;
    at = el; const b0 = document.createElement('b'); b0.textContent = el.dataset.name || ''; tip.replaceChildren(...(b0.textContent ? [b0] : []), t); // with a name: title above the text
    if (!tip.matches(':popover-open')) tip.showPopover();
    const r = el.getBoundingClientRect(), b = tip.getBoundingClientRect(), g = 30, below = r.bottom + 8 + b.height < innerHeight - g; // g: window shadow margin
    tip.style.left = Math.round(Math.max(g, Math.min(innerWidth - g - b.width, r.left + Math.min(r.width, 360) / 2 - b.width / 2))) + 'px';
    tip.style.top = Math.round(below ? r.bottom + 8 : Math.max(g, r.top - 8 - b.height)) + 'px';
    tip.classList.add('on');
  }
  document.addEventListener('pointermove', (e) => {
    if (e.buttons) return; const el = of(e); if (el === at && at) return;
    if (at) hide(); clearTimeout(timer); if (el) timer = setTimeout(() => show(el), 500); // counts only while the mouse rests
  });
  document.addEventListener('pointerdown', (e) => {
    mouse = true; hide(); held = false; press = of(e); if (!press || e.button) return; const el = press;
    timer = setTimeout(() => { if (press === el) { held = true; show(el); } }, 450);
  }, true);
  document.addEventListener('pointerup', () => { press = null; if (!held) clearTimeout(timer); else setTimeout(() => { held = false; }, 0); }, true);
  document.addEventListener('click', (e) => { if (held) { held = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  document.addEventListener('keydown', (e) => { mouse = false; if (e.key === 'Escape' && at) { hide(); e.preventDefault(); e.stopPropagation(); } else hide(); }, true);
  document.addEventListener('focusin', (e) => { const el = of(e); if (!mouse && el) { clearTimeout(timer); timer = setTimeout(() => show(el), 700); } });
  for (const n of ['wheel', 'blur']) addEventListener(n, hide, { passive: true, capture: n === 'wheel' });
  document.documentElement.addEventListener('pointerleave', hide);
  setInterval(() => { if (at && !at.isConnected) hide(); }, 400); // the UI was redrawn underneath
})();
