// v1.6 (D-071): Ansicht „Gehirn“ – Notizen wie in Obsidian.
//   #/brain        Notizen: Liste/Suche/Schlagwörter | Editor mit [[Verknüpfung]]-Vorschlägen und Lesemodus | Rückverweise + lokaler Graph
//   #/brain/graph  Gesamter Wissensgraph
// Die Ansicht verwaltet sich selbst (selfManaged): Tippen ersetzt nie die Seite, gespeichert wird nach kurzer Pause.
import { esc, md, relTime, download } from '../util.js';
import { icon, toast, confirmDialog, modal, popover } from '../ui.js';
import { t, lang, langInfo } from '../i18n.js';
import { store } from '../store.js';
import * as B from '../brain.js';
import { mountGraph } from '../graph.js';
import { BRIDGES, bridgeOn, anyBridge, buildPrompt, openBridge, readClipboard, answerBlock } from '../bridge.js';

let cur = null; let q = ''; let tag = ''; let reading = false; let saveT = null; let graphInst = null; let miniInst = null; let ac = null;
try { cur = localStorage.getItem('ccc.brain.cur'); reading = localStorage.getItem('ccc.brain.read') === '1'; } catch { /* privat */ }
const remember = () => { try { localStorage.setItem('ccc.brain.cur', cur || ''); localStorage.setItem('ccc.brain.read', reading ? '1' : '0'); } catch { /* egal */ } };
const curNote = () => (cur && B.getNote(cur)) || null;

// Markdown mit [[Verknüpfungen]] und #Schlagwörtern (Links bleiben klickbar, alles andere über md() sicher maskiert)
export function renderNote(body) {
  const links = [];
  const src = String(body || '').replace(/\[\[([^\[\]|#\n]{1,120})(?:#[^\[\]|\n]*)?(?:\|([^\[\]\n]{1,120}))?\]\]/g, (_, a, b) => { links.push([a.trim(), (b || a).trim()]); return `\u0001${links.length - 1}\u0001`; });
  let html = md(src);
  html = html.replace(/\u0001(\d+)\u0001/g, (_, i) => { const [title, label] = links[+i]; const ok = !!B.byTitle(title); return `<a href="#/brain" class="wl${ok ? '' : ' wl-missing'}" data-act="brain-link" data-title="${esc(title)}" title="${esc(ok ? title : t('brain.createLink', { t: title }))}">${esc(label)}</a>`; });
  html = html.replace(/(^|[\s>(])#([\p{L}\p{N}_/-]{1,40})(?=$|[\s<.,;:!?)])/gu, (m, pre, tg) => (/^\d+$/.test(tg) ? m : `${pre}<a href="#" class="tag-chip" data-act="brain-tag" data-tag="${esc(tg.toLowerCase())}">#${esc(tg)}</a>`));
  return html;
}

function listHtml() {
  const res = B.search(q, { tag, limit: 200 });
  if (!res.length) return `<li class="br-empty muted small">${esc(q || tag ? t('brain.noHits') : t('brain.empty'))}</li>`;
  return res.map(({ note: n, snippet }) => `<li><button class="br-item${n.id === cur ? ' on' : ''}" data-act="brain-open" data-id="${esc(n.id)}">
    <span class="br-it-title">${n.pinned ? icon('dot') : ''}${esc(n.title)}</span><span class="br-it-snip">${esc(snippet || t('brain.emptyNote'))}</span><time>${esc(relTime(n.updated))}</time></button></li>`).join('');
}
function tagsHtml() {
  const tags = B.allTags().slice(0, 30);
  if (!tags.length) return '';
  return `<div class="br-tags" role="group" aria-label="${esc(t('brain.tags'))}">${tag ? `<button class="tag-chip on" data-act="brain-tag" data-tag="">✕ #${esc(tag)}</button>` : ''}${tags.filter((x) => x.tag !== tag).map((x) => `<button class="tag-chip" data-act="brain-tag" data-tag="${esc(x.tag)}">#${esc(x.tag)} <small>${x.count}</small></button>`).join('')}</div>`;
}
function ctxHtml(n) {
  if (!n) return `<p class="muted small">${esc(t('brain.ctxNone'))}</p>`;
  const back = B.backlinks(n.id); const out = B.outgoing(n.id); const un = B.unlinkedMentions(n.id).slice(0, 8);
  const li = (x) => `<li><button class="link-btn" data-act="brain-open" data-id="${esc(x.id)}">${esc(x.title)}</button><span class="small muted">${esc(B.snippet(x.body, B.key(n.title).split(' ')[0], 80))}</span></li>`;
  return `<section><h3>${icon('layers')} ${esc(t('brain.backlinks'))} <small>${back.length}</small></h3>${back.length ? `<ul class="br-links">${back.map(li).join('')}</ul>` : `<p class="muted small">${esc(t('brain.noBacklinks'))}</p>`}</section>
    <section><h3>${icon('share')} ${esc(t('brain.outgoing'))} <small>${out.length}</small></h3>${out.length ? `<ul class="br-links">${out.map((o) => `<li><button class="link-btn${o.note ? '' : ' wl-missing'}" data-act="brain-link" data-title="${esc(o.title)}">${esc(o.title)}</button>${o.note ? '' : `<span class="small muted">${esc(t('brain.notYet'))}</span>`}</li>`).join('')}</ul>` : `<p class="muted small">${esc(t('brain.noOutgoing'))}</p>`}</section>
    ${un.length ? `<section><h3>${icon('search')} ${esc(t('brain.unlinked'))} <small>${un.length}</small></h3><ul class="br-links">${un.map((x) => `<li><button class="link-btn" data-act="brain-open" data-id="${esc(x.id)}">${esc(x.title)}</button><button class="btn btn-sm btn-ghost" data-act="brain-linkify" data-id="${esc(x.id)}">${esc(t('brain.linkIt'))}</button></li>`).join('')}</ul></section>` : ''}
    <section><h3>${icon('cube')} ${esc(t('brain.localGraph'))}</h3><canvas class="br-mini" data-brain-mini aria-label="${esc(t('brain.localGraph'))}"></canvas></section>`;
}
function editorHtml(n) {
  if (!n) {
    return `<div class="br-blank"><div class="br-blank-in">${icon('memory')}<h2>${esc(t('brain.blankTitle'))}</h2><p class="muted">${esc(t('brain.blankText'))}</p>
      <div class="row-actions"><button class="btn btn-primary" data-act="brain-new">${icon('plus')} ${esc(t('brain.new'))}</button><button class="btn" data-act="brain-daily">${icon('calendar')} ${esc(t('brain.daily'))}</button></div></div></div>`;
  }
  const bridges = Object.values(BRIDGES).filter((b) => bridgeOn(b.id));
  return `<header class="br-ed-head">
      <input class="br-title" data-brain-title value="${esc(n.title)}" maxlength="120" aria-label="${esc(t('brain.titleLabel'))}" spellcheck="false">
      <div class="br-ed-tools">
        <div class="seg" role="radiogroup" aria-label="${esc(t('brain.modeLabel'))}"><button type="button" role="radio" aria-checked="${!reading}" class="${reading ? '' : 'on'}" data-act="brain-mode" data-v="edit">${esc(t('brain.edit'))}</button><button type="button" role="radio" aria-checked="${reading}" class="${reading ? 'on' : ''}" data-act="brain-mode" data-v="read">${esc(t('brain.read'))}</button></div>
        ${bridges.length ? `<button class="btn btn-sm" data-act="brain-ask" aria-haspopup="menu">${icon('sparkle')} ${esc(t('brain.ask'))}</button>` : `<a class="btn btn-sm btn-ghost" href="#/connect" title="${esc(t('brain.askSetup'))}">${icon('plug')} ${esc(t('brain.ask'))}</a>`}
        <button class="icon-btn" data-act="brain-menu" aria-haspopup="menu" aria-label="${esc(t('common.more'))}" title="${esc(t('common.more'))}">${icon('more')}</button>
      </div></header>
    <p class="br-meta small muted">${esc(t('brain.meta', { c: new Date(n.created).toLocaleDateString(), u: relTime(n.updated) }))}${n.source && n.source !== 'user' ? ` · ${esc(t(`brain.src.${n.source}`))}` : ''} <span data-brain-saved></span></p>
    <div class="br-body">
      <textarea class="br-text" data-brain-text ${reading ? 'hidden' : ''} spellcheck="true" aria-label="${esc(t('brain.textLabel'))}" placeholder="${esc(t('brain.placeholder'))}">${esc(n.body)}</textarea>
      <article class="br-read md" data-brain-read ${reading ? '' : 'hidden'}>${renderNote(n.body) || `<p class="muted">${esc(t('brain.emptyNote'))}</p>`}</article>
      <div class="br-ac" data-brain-ac hidden role="listbox"></div>
    </div>`;
}

function paint(root = document) {
  const el = (s) => root.querySelector(s);
  const l = el('[data-brain-list]'); if (l) l.innerHTML = listHtml();
  const tg = el('[data-brain-tags]'); if (tg) tg.innerHTML = tagsHtml();
  const c = el('[data-brain-count]'); if (c) c.textContent = t('brain.count', { n: B.notes().length });
}
function paintCtx(root = document) {
  const box = root.querySelector('[data-brain-ctx]'); if (!box) return;
  box.innerHTML = ctxHtml(curNote());
  miniInst?.destroy(); miniInst = null;
  const cv = box.querySelector('[data-brain-mini]'); const n = curNote();
  if (cv && n) {
    const g = B.localGraph(n.id, 1);
    if (g.nodes.length > 1) miniInst = mountGraph(cv, g, { focus: n.id, compact: true, onOpen: (x) => open(x.id) });
    else cv.replaceWith(Object.assign(document.createElement('p'), { className: 'muted small', textContent: t('brain.graphAlone') }));
  }
}
// Zurück zur Liste (nur schmale Bildschirme sichtbar)
const backBtn = () => `<button class="btn btn-ghost btn-sm br-back" data-act="brain-back">← ${esc(t('brain.notes'))}</button>`;
function paintEditor(root = document) {
  const box = root.querySelector('[data-brain-ed]'); if (!box) return;
  box.innerHTML = backBtn() + editorHtml(curNote());
  bindEditor(box);
}
function open(id) {
  flush();
  cur = id; remember();
  if (location.hash.startsWith('#/brain/graph')) { location.hash = '#/brain'; return; }
  paint(); paintEditor(); paintCtx();
  document.querySelector('[data-brain]')?.classList.add('show-ed');
}
function flush() {
  if (!saveT) return;
  clearTimeout(saveT); saveT = null;
  const ta = document.querySelector('[data-brain-text]');
  if (ta && cur && B.getNote(cur) && B.getNote(cur).body !== ta.value) B.updateNote(cur, { body: ta.value });
}

// [[ – Vorschläge beim Tippen
function acState(ta) {
  const pre = ta.value.slice(0, ta.selectionStart); const m = pre.match(/\[\[([^\[\]\n|]{0,60})$/);
  return m ? { q: m[1], start: ta.selectionStart - m[1].length } : null;
}
function acPaint(box, ta) {
  const pop = box.querySelector('[data-brain-ac]'); const st = acState(ta);
  if (!st) { pop.hidden = true; ac = null; return; }
  const k = B.key(st.q);
  const list = B.notes().filter((n) => n.id !== cur && (!k || B.key(n.title).includes(k))).sort((a, b) => (B.key(a.title).startsWith(k) ? 0 : 1) - (B.key(b.title).startsWith(k) ? 0 : 1) || (b.updated - a.updated)).slice(0, 7).map((n) => n.title);
  if (st.q.trim() && !list.some((x) => B.key(x) === k)) list.push(st.q.trim());
  if (!list.length) { pop.hidden = true; ac = null; return; }
  ac = { ...st, list, i: Math.min(ac?.i || 0, list.length - 1) };
  pop.innerHTML = list.map((x, i) => `<button type="button" role="option" aria-selected="${i === ac.i}" class="${i === ac.i ? 'on' : ''}" data-ac-i="${i}">${B.byTitle(x) ? icon('doc') : icon('plus')} ${esc(x)}</button>`).join('');
  pop.hidden = false;
}
function acPick(box, ta, i) {
  if (!ac) return;
  const title = ac.list[i]; const after = ta.value.slice(ta.selectionStart).replace(/^[^\[\]\n]{0,60}\]\]/, '');
  ta.value = `${ta.value.slice(0, ac.start)}${title}]]${after}`;
  const pos = ac.start + title.length + 2; ta.setSelectionRange(pos, pos);
  box.querySelector('[data-brain-ac]').hidden = true; ac = null;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

function bindEditor(box) {
  const ta = box.querySelector('[data-brain-text]'); const ti = box.querySelector('[data-brain-title]');
  ti?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ta?.focus(); } });
  ti?.addEventListener('change', () => {
    const n = curNote(); if (!n || !ti.value.trim()) { if (n) ti.value = n.title; return; }
    const changed = B.updateNote(n.id, { title: ti.value }); ti.value = curNote().title;
    if (changed) toast(t('brain.renamedLinks', { n: changed }), 'ok');
    paint(); paintCtx();
  });
  if (!ta) return;
  ta.addEventListener('input', () => {
    const s = box.querySelector('[data-brain-saved]'); if (s) s.textContent = `· ${t('brain.saving')}`;
    clearTimeout(saveT);
    saveT = setTimeout(() => { saveT = null; if (cur) { B.updateNote(cur, { body: ta.value }); if (s) s.textContent = `· ${t('brain.saved')}`; paint(); paintCtx(); } }, 500);
    acPaint(box, ta);
  });
  ta.addEventListener('keydown', (e) => {
    if (ac && !box.querySelector('[data-brain-ac]').hidden) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); ac.i = (ac.i + (e.key === 'ArrowDown' ? 1 : -1) + ac.list.length) % ac.list.length; acPaint(box, ta); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); acPick(box, ta, ac.i); return; }
      if (e.key === 'Escape') { e.preventDefault(); box.querySelector('[data-brain-ac]').hidden = true; ac = null; return; }
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') { e.preventDefault(); setReading(true); }
  });
  ta.addEventListener('blur', () => setTimeout(() => { const p = box.querySelector('[data-brain-ac]'); if (p && !p.matches(':hover')) { p.hidden = true; ac = null; } flush(); }, 150));
  box.querySelector('[data-brain-ac]')?.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-ac-i]'); if (b) { e.preventDefault(); acPick(box, ta, +b.dataset.acI); } });
}
function setReading(on) {
  flush(); reading = on; remember(); paintEditor();
  if (!on) document.querySelector('[data-brain-text]')?.focus();
}

async function newNote(title = '') {
  flush();
  const n = B.createNote({ title: title || t('brain.untitled') });
  cur = n.id; reading = false; remember(); q = ''; tag = '';
  const s = document.querySelector('[data-brain-search]'); if (s) s.value = '';
  paint(); paintEditor(); paintCtx();
  document.querySelector('[data-brain]')?.classList.add('show-ed');
  const ti = document.querySelector('[data-brain-title]'); ti?.focus(); ti?.select();
}

async function askExternal(el) {
  const n = curNote(); if (!n) return;
  flush();
  const items = Object.values(BRIDGES).filter((b) => bridgeOn(b.id)).map((b) => ({ label: t('brain.askWith', { name: b.name }), icon: 'sparkle', run: () => bridgeDialog(b.id, n) }));
  popover(el, items, { align: 'end', label: t('brain.ask') });
}
async function bridgeDialog(id, n) {
  const b = BRIDGES[id];
  const v = await modal({
    title: t('brain.askWith', { name: b.name }),
    wide: true,
    body: `<label class="field">${esc(t('bridge.question'))}<textarea data-bq rows="3" placeholder="${esc(t('bridge.qPlaceholder'))}"></textarea></label>
      <label class="switch"><input type="checkbox" data-bctx checked><span></span> ${esc(t('bridge.withCtx'))}</label>
      <p class="small muted">${esc(t('bridge.how', { name: b.name }))}</p>`,
    actions: [{ label: t('common.cancel'), value: null }, { label: t('bridge.openBtn', { name: b.name }), cls: 'btn-primary', getValue: (w) => ({ q: w.querySelector('[data-bq]').value, ctx: w.querySelector('[data-bctx]').checked }) }],
    onMount: (w) => w.querySelector('[data-bq]')?.focus(),
  });
  if (!v) return;
  const prompt = buildPrompt(v.q, v.ctx ? B.contextFor(n.id) : '', langInfo(lang()).ai || '');
  let r; try { r = await openBridge(id, prompt); } catch (e) { toast(e.costBlocked ? t(e.message) : e.message, 'danger'); return; }
  toast(r.copied ? t('bridge.opened', { name: b.name }) : t('bridge.openedNoCopy', { name: b.name }), 'info', 6000);
  answerDialog(id, n.id);
}
/** Antwort zurückholen: aus der Zwischenablage oder von Hand einfügen. */
export async function answerDialog(id, noteId, question = '') {
  const b = BRIDGES[id];
  const v = await modal({
    title: t('bridge.backTitle', { name: b.name }),
    wide: true,
    body: `<p class="small muted">${esc(t('bridge.backHow', { name: b.name }))}</p>
      <div class="row-actions"><button type="button" class="btn btn-sm" data-bpaste>${icon('copy')} ${esc(t('bridge.paste'))}</button></div>
      <label class="field">${esc(t('bridge.answer'))}<textarea data-ba rows="8"></textarea></label>`,
    actions: [{ label: t('bridge.later'), value: null }, { label: t('bridge.save'), cls: 'btn-primary', getValue: (w) => w.querySelector('[data-ba]').value }],
    onMount: (w) => {
      w.querySelector('[data-bpaste]')?.addEventListener('click', async () => {
        const txt = await readClipboard();
        if (txt == null) toast(t('bridge.pasteDenied'), 'warn', 5000); else w.querySelector('[data-ba]').value = txt;
      });
    },
  });
  if (!v || !v.trim()) return;
  if (noteId && B.getNote(noteId)) { B.appendTo(noteId, answerBlock(id, v)); cur = noteId; }
  else { const n = B.createNote({ title: question ? question.replace(/\s+/g, ' ').slice(0, 80) : t('bridge.noteTitle', { name: b.name, d: new Date().toLocaleDateString() }), body: `${question ? `> ${question.replace(/\n/g, '\n> ')}\n\n` : ''}${answerBlock(id, v)}`, tags: [id] }); cur = n.id; }
  remember();
  toast(t('bridge.saved'), 'ok');
  if (document.querySelector('[data-brain]')) { paint(); paintEditor(); paintCtx(); } else location.hash = '#/brain';
}

function exportAll() {
  const list = B.notes(); if (!list.length) return;
  const sep = '\n\n<!-- ======================================== -->\n\n';
  download(`CC-Gehirn-${new Date().toISOString().slice(0, 10)}.md`, list.map((n) => `<!-- Datei: ${B.safeFile(n.title)}.md -->\n# ${n.title}\n\n${B.toMarkdown(n)}`).join(sep), 'text/markdown');
  download(`CC-Gehirn-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ format: 'carvis-core-brain', v: 1, notes: list }, null, 2), 'application/json');
  toast(t('brain.exported', { n: list.length }), 'ok');
}
function importPick() {
  const inp = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.md,.markdown,.txt,.json,text/markdown,text/plain,application/json' });
  inp.addEventListener('change', async () => {
    const files = [];
    for (const f of inp.files) {
      const text = await f.text();
      if (/\.json$/i.test(f.name)) { try { const j = JSON.parse(text); (j.notes || []).forEach((n) => files.push({ name: `${n.title}.md`, text: B.toMarkdown({ ...n, created: n.created || Date.now(), updated: n.updated || Date.now() }) })); } catch { toast(t('brain.importBad', { f: f.name }), 'warn'); } }
      else files.push({ name: f.name, text });
    }
    const n = B.importFiles(files);
    toast(t('brain.imported', { n }), 'ok'); paint(); paintCtx();
  });
  inp.click();
}

function graphPage() {
  const g = B.graph({ tag });
  return `<div class="page brain-graph" data-brain-graph>
    <header class="page-head"><div><p class="eyebrow">${esc(t('brain.eyebrow'))}</p><h1>${esc(t('brain.graph'))}</h1>
      <p class="muted small">${esc(t('brain.graphStats', { n: g.nodes.filter((x) => !x.missing).length, e: g.edges.length }))}</p></div>
      <div class="row-actions"><a class="btn btn-sm" href="#/brain">${icon('doc')} ${esc(t('brain.notes'))}</a><button class="icon-btn" data-act="brain-zoom" data-v="1.2" aria-label="${esc(t('brain.zoomIn'))}">+</button><button class="icon-btn" data-act="brain-zoom" data-v="0.83" aria-label="${esc(t('brain.zoomOut'))}">−</button><button class="icon-btn" data-act="brain-zoom" data-v="0" aria-label="${esc(t('brain.zoomReset'))}">${icon('reset')}</button></div></header>
    <div data-brain-tags>${tagsHtml()}</div>
    ${g.nodes.length ? `<canvas class="br-graph glass" data-brain-canvas aria-label="${esc(t('brain.graph'))}"></canvas><p class="small muted">${esc(t('brain.graphHelp'))}</p>` : `<p class="muted">${esc(t('brain.empty'))}</p>`}
  </div>`;
}

export default {
  id: 'brain',
  get title() { return t('nav.brain'); },
  icon: 'memory',
  selfManaged: true,
  render(st, ctx) {
    // Von außen gewählt (Chat, Heute, Suche): zuletzt gemerkte Notiz bzw. Schlagwort übernehmen
    try { const c = localStorage.getItem('ccc.brain.cur'); if (c) cur = c; const tg = localStorage.getItem('ccc.brain.tag'); if (tg != null) { tag = tg; localStorage.removeItem('ccc.brain.tag'); } } catch { /* privat */ }
    if (ctx?.sub === 'graph') return graphPage();
    if (!curNote()) cur = null;
    // Breite Fenster: ohne Auswahl die zuletzt bearbeitete Notiz zeigen (Handy: erst die Liste)
    if (!cur && !q && !tag && window.matchMedia?.('(min-width: 900px)').matches) cur = B.search('', { limit: 1 })[0]?.note.id || null;
    return `<div class="page brain${cur ? ' show-ed' : ''}" data-brain>
      <aside class="br-side" aria-label="${esc(t('brain.notes'))}">
        <div class="br-side-head"><h1>${esc(t('nav.brain'))}</h1><span class="small muted" data-brain-count>${esc(t('brain.count', { n: B.notes().length }))}</span></div>
        <div class="br-side-tools">
          <button class="btn btn-primary btn-sm" data-act="brain-new">${icon('plus')} ${esc(t('brain.new'))}</button>
          <button class="icon-btn" data-act="brain-daily" title="${esc(t('brain.daily'))}" aria-label="${esc(t('brain.daily'))}">${icon('calendar')}</button>
          <a class="icon-btn" href="#/brain/graph" title="${esc(t('brain.graph'))}" aria-label="${esc(t('brain.graph'))}">${icon('cube')}</a>
          <button class="icon-btn" data-act="brain-io" aria-haspopup="menu" title="${esc(t('brain.io'))}" aria-label="${esc(t('brain.io'))}">${icon('save')}</button>
        </div>
        <input type="search" class="br-search" data-brain-search data-slash placeholder="${esc(t('brain.search'))}" aria-label="${esc(t('brain.search'))}" value="${esc(q)}">
        <div data-brain-tags>${tagsHtml()}</div>
        <ul class="br-list" data-brain-list>${listHtml()}</ul>
      </aside>
      <section class="br-ed" data-brain-ed aria-label="${esc(t('brain.editor'))}">${backBtn()}${editorHtml(curNote())}</section>
      <aside class="br-ctx" data-brain-ctx aria-label="${esc(t('brain.links'))}">${ctxHtml(curNote())}</aside>
    </div>`;
  },
  onMount(root, ctx) {
    graphInst?.destroy(); graphInst = null; miniInst?.destroy(); miniInst = null;
    if (ctx?.sub === 'graph') {
      const cv = root.querySelector('[data-brain-canvas]');
      if (cv) graphInst = mountGraph(cv, B.graph({ tag }), { onOpen: (n) => { if (n.missing) { const x = B.openOrCreate(n.title); cur = x.id; } else cur = n.id; remember(); location.hash = '#/brain'; } });
      return;
    }
    root.querySelector('[data-brain-search]')?.addEventListener('input', (e) => { q = e.target.value; paint(root); });
    root.querySelector('[data-brain-search]')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const first = B.search(q, { tag, limit: 1 })[0]; if (first) open(first.note.id); else if (q.trim()) newNote(q.trim()); } });
    bindEditor(root.querySelector('[data-brain-ed]'));
    paintCtx(root);
  },
  refresh() { /* Änderungen von außen (z. B. Chat „merke dir“): Liste aktualisieren, Editor nicht anfassen */ if (document.querySelector('[data-brain-list]')) paint(); },
  onLeave() { flush(); graphInst?.destroy(); graphInst = null; miniInst?.destroy(); miniInst = null; },
  async onAct(act, el) {
    if (act === 'brain-open') { open(el.dataset.id); }
    if (act === 'brain-link') { const n = B.openOrCreate(el.dataset.title); open(n.id); }
    if (act === 'brain-tag') {
      tag = el.dataset.tag || '';
      if (document.querySelector('[data-brain-graph]')) { const c = document.querySelector('[data-brain-canvas]'); graphInst?.destroy(); document.querySelector('[data-brain-tags]').innerHTML = tagsHtml(); if (c) graphInst = mountGraph(c, B.graph({ tag }), { onOpen: (n) => { cur = n.missing ? B.openOrCreate(n.title).id : n.id; remember(); location.hash = '#/brain'; } }); }
      else { paint(); document.querySelector('[data-brain]')?.classList.remove('show-ed'); }
    }
    if (act === 'brain-new') newNote();
    if (act === 'brain-daily') { const n = B.dailyNote(); open(n.id); }
    if (act === 'brain-back') document.querySelector('[data-brain]')?.classList.remove('show-ed');
    if (act === 'brain-mode') setReading(el.dataset.v === 'read');
    if (act === 'brain-ask') askExternal(el);
    if (act === 'brain-zoom') { const f = +el.dataset.v; if (f) graphInst?.zoom(f); else graphInst?.reset(); }
    if (act === 'brain-linkify') {
      const n = curNote(); const o = B.getNote(el.dataset.id); if (!n || !o) return;
      const re = new RegExp(`(^|[^\\[\\p{L}])(${n.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\p{L}\\]])`, 'iu');
      B.updateNote(o.id, { body: o.body.replace(re, (m, p, w) => `${p}[[${n.title}${w === n.title ? '' : `|${w}`}]]`) });
      toast(t('brain.linked', { t: o.title }), 'ok'); paint(); paintCtx();
    }
    if (act === 'brain-io') {
      popover(el, [
        { label: t('brain.import'), icon: 'file', run: importPick },
        { label: t('brain.export'), icon: 'save', run: exportAll },
      ], { label: t('brain.io') });
    }
    if (act === 'brain-menu') {
      const n = curNote(); if (!n) return;
      popover(el, [
        { label: n.pinned ? t('brain.unpin') : t('brain.pin'), icon: 'dot', run: () => { B.updateNote(n.id, { pinned: !n.pinned }); paint(); } },
        { label: t('brain.exportOne'), icon: 'save', run: () => download(`${B.safeFile(n.title)}.md`, B.toMarkdown(n), 'text/markdown') },
        { label: t('brain.copyLink'), icon: 'copy', run: async () => { try { await navigator.clipboard.writeText(`[[${n.title}]]`); toast(t('brain.copied'), 'ok', 1500); } catch { toast(`[[${n.title}]]`, 'info'); } } },
        ...(anyBridge() ? Object.values(BRIDGES).filter((b) => bridgeOn(b.id)).map((b) => ({ label: t('bridge.backTitle', { name: b.name }), icon: 'copy', run: () => answerDialog(b.id, n.id) })) : []),
        { label: t('common.delete'), icon: 'trash', run: async () => {
          const back = B.backlinks(n.id).length;
          if (!(await confirmDialog(back ? t('brain.delAskLinked', { t: n.title, n: back }) : t('brain.delAsk', { t: n.title }), { ok: t('common.delete') }))) return;
          B.deleteNote(n.id); cur = null; remember(); paint(); paintEditor(); paintCtx(); toast(t('brain.deleted'), 'ok');
        } },
      ], { align: 'end', label: n.title });
    }
  },
};
