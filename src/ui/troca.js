// Redraw without flicker: compares with the current DOM and changes only the differences. Switches, bars and icons
// stay the same elements, so transitions run and focus and scroll are kept.
'use strict';
const ID = ['act', 'page', 'path', 'id', 'key', 'k', 'change', 'range', 'pick']; // pick: a file box is never reused for another file
const same = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && (a.nodeType !== 1 || (a.id === b.id && ID.every((k) => a.dataset[k] === b.dataset[k])));
function sync(a, b) {
  let x = a.firstChild;
  for (let y = b.firstChild; y;) {
    const next = y.nextSibling;
    if (x && same(x, y)) {
      if (x.nodeType !== 1) { if (x.data !== y.data) x.data = y.data; }
      else {
        for (const t of [...x.attributes]) if (!y.hasAttribute(t.name) && x.id !== 'mark') x.removeAttribute(t.name);
        for (const t of y.attributes) if (x.getAttribute(t.name) !== t.value) { x.setAttribute(t.name, t.value); if (t.name === 'value' && x !== document.activeElement) x.value = t.value; }
        if (x.nodeName === 'INPUT' && x.checked !== y.hasAttribute('checked')) x.checked = y.hasAttribute('checked'); // after a click the attribute alone no longer counts
        sync(x, y);
        if (x.nodeName === 'SELECT') { const o = [...x.options].find((q) => q.hasAttribute('selected')); if (o) x.value = o.value; }
      }
      x = x.nextSibling;
    } else if (x) { const old = x; x = x.nextSibling; old.replaceWith(y); } else a.append(y);
    y = next;
  }
  while (x) { const old = x; x = x.nextSibling; old.remove(); }
}
function patch(el, html) { const t = document.createElement('template'); t.innerHTML = html; sync(el, t.content); }

// Tab switch: the new tab is drawn in the frame of the click. Timings are the same in every 7ZONE app.
let entering = null;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function enter(el, down) {
  if (entering) entering.cancel();
  if (calm.matches) return;
  const v = getComputedStyle(document.documentElement);
  entering = el.animate([{ opacity: 0.35, transform: `translateY(${(down ? 1 : -1) * parseFloat(v.getPropertyValue('--tab-shift'))}px)` }, { opacity: 1, transform: 'none' }], { duration: parseFloat(v.getPropertyValue('--tab-time')), easing: v.getPropertyValue('--tab-ease').trim() });
}
// Tab marker: a single element moved with transform. A fast click redirects it from where it is.
function mark(still) {
  const m = document.querySelector('#mark'), t = document.querySelector('.tab.on'); if (!m || !t) return;
  if (still || !m.style.transform) { m.style.transition = 'none'; }
  m.style.transform = `translateY(${t.offsetTop}px)`; m.style.height = t.offsetHeight + 'px';
  if (m.style.transition) { m.getBoundingClientRect(); m.style.transition = ''; }
}
addEventListener('resize', () => mark(true));
