// Resizable columns (Jim W., 2026-12-06): drag the right edge of any heading in a data table (table.board with a
// <thead>) to make that column wider or narrower; double-click the edge to put the table back. Widths live in memory
// only: they survive a re-render of the same table (sorting, filtering) but are dropped when a tab is switched
// (any role="tab" button) or the page is reloaded, so the tables come back at their default widths.
import { headSig } from './tableSort.js';

const EDGE = 8;                 // px from a heading's right edge that grabs the column
const MIN = 32;                 // narrowest a column can be dragged
const saved = new Map();        // header signature -> [px widths]

const heads = (table) => { const tr = table.tHead && table.tHead.rows[table.tHead.rows.length - 1]; return tr ? [...tr.cells] : []; };
const sigOf = (table) => headSig(heads(table).map(th => th.textContent));

function apply(table, widths) {
  const ths = heads(table);
  if (!widths || widths.length !== ths.length) return;
  ths.forEach((th, i) => { th.style.width = widths[i] + 'px'; });
  table.style.width = widths.reduce((a, b) => a + b, 0) + 'px';
  table.classList.add('resized');
}
function clear(table) {
  heads(table).forEach(th => { th.style.width = ''; });
  table.style.width = '';
  table.classList.remove('resized');
}
let dragging = false, swallowUntil = 0;
// After a re-render: the same headings get the widths set for them; any other table goes back to its defaults.
function reapplyAll() {
  if (dragging) return;
  document.querySelectorAll('table.board').forEach(t => { const w = saved.get(sigOf(t)); if (w) apply(t, w); else if (t.classList.contains('resized')) clear(t); });
}

function onEdge(e) {
  const th = e.target && e.target.closest && e.target.closest('table.board > thead th');
  if (!th) return null;
  const r = th.getBoundingClientRect();
  return e.clientX >= r.right - EDGE && e.clientX <= r.right + 2 ? th : null;
}

function start(e) {
  const th = onEdge(e);
  if (!th || e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  const table = th.closest('table'), ths = heads(table), idx = ths.indexOf(th);
  const widths = ths.map(h => h.getBoundingClientRect().width);   // freeze every column at its width now
  apply(table, widths);
  const x0 = e.clientX, w0 = widths[idx], sig = sigOf(table);
  dragging = true; document.body.classList.add('colresizing');
  const move = (ev) => { widths[idx] = Math.max(MIN, Math.round(w0 + ev.clientX - x0)); apply(table, widths); };
  const end = () => {
    document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', end); document.removeEventListener('pointercancel', end);
    dragging = false; document.body.classList.remove('colresizing');
    saved.set(sig, widths.slice());
    swallowUntil = Date.now() + 400;            // the click that ends a drag must not sort the column
  };
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
}

if (typeof document !== 'undefined' && !window.__colResize) {
  window.__colResize = true;
  document.addEventListener('pointerdown', start, true);
  document.addEventListener('click', (c) => { if (Date.now() < swallowUntil) { swallowUntil = 0; c.stopPropagation(); c.preventDefault(); } }, true);
  document.addEventListener('mousemove', (e) => {
    const t = e.target && e.target.closest && e.target.closest('table.board > thead');
    if (t) t.style.cursor = onEdge(e) ? 'col-resize' : '';
  });
  document.addEventListener('dblclick', (e) => {
    const th = onEdge(e); if (!th) return;
    const table = th.closest('table'); saved.delete(sigOf(table)); clear(table);
  }, true);
  // Leaving a tab drops every width, so coming back shows the defaults.
  document.addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('[role="tab"]')) saved.clear(); }, true);
  // Same table re-rendered (sort, filter): keep the widths the user set.
  new MutationObserver(reapplyAll).observe(document.body, { childList: true, subtree: true });
}
