// CARVIS CORE – App-Steuerung: Routing, Moduswechsel, Chat-Pipeline, Sprache, Ereignisse.
import { detectLang, STOP_RE } from './langdetect.js';
import { VERSION, displayVersion } from './version.js';
import { t, tn, initLang, setLang, onLang, applyStatic, lang, LANGS, langInfo } from './i18n.js';
import { nextGreeting } from './greeting.js';
import { activity, AGENT_BY_TYPE } from './activity.js';
import { md, $, $$, esc, fmtTime, fmtDateLong, plainText, sleep, greetingByTime } from './util.js';
import { store, actions } from './store.js';
// Sprache vor dem ersten Zeichnen festlegen (Standard Englisch, gespeicherte Wahl hat Vorrang)
initLang(store.get().settings.uiLang);
// Ohne eigene Wahl (Erststart): Sprachein-/-ausgabe folgt der Standardsprache der App
if (!store.get().settings.uiLang && store.get().settings.lang !== langInfo().speech) actions.setSettings({ lang: langInfo().speech });
import { Orb } from './orb.js'; // 4.1: neuer CARVIS-Orb (core.js bleibt für ältere Tests/Vergleich im Repo)
import { applyTheme, applySpeed, onThemeApplied, hexToHsl } from './theme.js';
import { voice } from './voice.js';
import { respond } from './engine.js';
import { icon, toast, modal, confirmDialog, renderMessage, thinkingBubble, popover, closePopover } from './ui.js';
import { isSite, isLandingRoute, showLanding, hideLanding, refreshLanding } from './landing.js';
import { health, startHealth } from './health.js';
import dashboard, { healthState, systemChecks } from './views/dashboard.js';
import settings from './views/settings.js';
import brain from './views/brain.js';
// Seltener genutzte Ansichten werden erst bei Bedarf geladen (schnellerer Start) und im Leerlauf vorgeladen.
const lazyView = (id, title, icon, loader) => ({ id, title, icon, lazy: loader });
const agents = lazyView('agents', 'Agenten', 'bolt', () => import('./views/agents.js'));
const computer = lazyView('computer', 'Computer', 'dashboard', () => import('./views/computer.js'));
const finance = lazyView('finance', 'Finanzen', 'doc', () => import('./views/finance.js'));
const ucc = lazyView('ucc', 'Aktionen', 'bolt', () => import('./views/ucc.js'));
const update = lazyView('update', 'Updates', 'bolt', () => import('./views/update.js'));
const versions = lazyView('versions', 'Versionen', 'history', () => import('./views/versions.js'));
const perf = lazyView('perf', 'Optimierung', 'dashboard', () => import('./views/perf.js'));
const design = lazyView('design', 'Design', 'preview', () => import('./views/design.js'));
const business = lazyView('business', 'Business', 'project', () => import('./views/business.js'));
const healthView = lazyView('health', 'Systemzustand', 'bolt', () => import('./views/health.js'));
const connect = lazyView('connect', 'Verbindungen', 'plug', () => import('./views/connect.js'));
function loadView(v) {
  if (!v.lazy) return v._p || Promise.resolve();
  const loader = v.lazy;
  v.lazy = null;
  v._p = loader().then((m) => { Object.assign(v, m.default); }).catch((e) => { v.lazy = loader; v._p = null; throw e; });
  return v._p;
}
import { projects, tasks, previews, chips, blocksToText } from './views/workspace.js';
import more from './views/more.js';
import gaming from './views/gaming.js';
import talk from './views/talk.js';
import { answering } from './ai/busy.js';
import { initSearch, openSearch, searchOpen } from './search.js';
import { notes as brainNotes, createNote } from './brain.js';
import { anyBridge } from './bridge.js';

const VIEWS = [dashboard, talk, brain, more, gaming, agents, business, computer, finance, ucc, projects, tasks, previews, design, perf, update, versions, healthView, connect, settings];
// v1.6 (D-071): neue Navigation. Hauptbereiche CC · Gehirn · Chat · Heute (Strg+1 … 4), darunter aufklappbare Gruppen.
// Frühere Adressen #/documents und #/memory führen ins Gehirn (dort liegen Dokumente und Erinnerungen jetzt als Notizen).
const TABS = [
  { id: 'carvis', get title() { return t('nav.carvis'); }, icon: 'core', href: '#/carvis', key: '1' },
  { id: 'brain', get title() { return t('nav.brain'); }, icon: 'memory', href: '#/brain', key: '2' },
  { id: 'chat', get title() { return t('nav.chat'); }, icon: 'chat', href: '#/chat', key: '3' },
  { id: 'dashboard', get title() { return t('nav.dashboard'); }, icon: 'dashboard', href: '#/dashboard', key: '4' },
];
// Unterbereiche der Seitenleiste (Gruppen). „Alle Funktionen“ (#/more) bleibt als Übersicht, auf dem Handy als fünfter Reiter.
const MORE = [
  { secKey: 'nav.sec.work', id: 'work', items: ['projects', 'tasks', 'previews', 'finance', 'business'] },
  { secKey: 'nav.sec.system', id: 'system', items: ['perf', 'computer', 'ucc', 'agents', 'gaming', 'health'] },
  { secKey: 'nav.sec.connect', id: 'connect', items: ['connect', 'update', 'versions'] },
  { secKey: 'nav.sec.look', id: 'look', items: ['design'] },
];
const REDIRECT = { documents: 'brain', memory: 'brain', models: 'connect' };
const AREAS = {}; // 4.1: keine Unterleisten mehr
// Sichtbare Namen der Ansichten aus dem Sprachsystem (Rückfall: Titel der Ansicht)
const viewTitle = (id) => { const k = `view.${id}`; const v = t(k); return v === k ? (VIEWS.find((x) => x.id === id)?.title || id) : v; };
const SUBTITLE = { get dashboard() { return t('view.dashboard'); }, get chat() { return t('view.chat'); } };
const tabOf = () => (mode === 'carvis' ? 'carvis' : viewId === 'dashboard' ? 'dashboard' : viewId === 'talk' ? 'chat' : viewId === 'brain' ? 'brain' : viewId === 'settings' ? 'settings' : 'more');
// Kanonische Adresse einer Ansicht (kurz, ohne „gpt“); Chat heißt intern weiter „talk“
const viewHref = (id, sec) => `#/${id === 'talk' ? 'chat' : id}${sec ? `/${sec}` : ''}`;
// Statussatz unter dem Orb (zeigt nur echte Zustände)
const CORE_SENTENCE = new Proxy({}, { get: (_, k) => t(`state.${String(k)}`) });
const CORE_LABEL = new Proxy({}, { get: (_, k) => (typeof k === 'string' ? t(`chip.${k}`) : undefined) });
// Ehrlicher Ruhezustand: ohne Internet „Offline“, ohne verbundene KI „Bereit · ohne KI“ (Kern gedämpft)
// v1.6 (D-071): CC arbeitet ohne Sprachmodell (lokale Befehle + Gehirn). ChatGPT/Claude sind optional über die Gratis-Brücke.
function idleLabel() {
  if (!navigator.onLine) return t('chip.offline');
  return t('chip.idle');
}

const app = $('#app');
const viewEl = $('#view');
const status = { llm: 'unknown', sw: false, wake: false, online: navigator.onLine };

let mode = 'carvis';
let viewId = 'dashboard';
let viewSub = ''; // Unterbereich aus der Adresse (#/<ansicht>/<bereich>), z. B. Kategorie in „Mehr“
let busy = false;
let coreState = 'idle';
let railAgent = null; // v1.5: Desktop-Agent für die ORBIT-Übersicht (wird nach dem Start gesetzt)
const PRIO = { hoch: 0, mittel: 1, niedrig: 2 };
let pendingRender = false;
let uiOk = true; // letzte Ansicht ohne Fehler gezeichnet (Erfolgskontrolle der Selbstreparatur)
let answerCtrl = null; // Abbruch der laufenden Antwort (Stopp-Knopf)
let partial = ''; // gestreamter Antworttext
let stage = '';
let greetingPending = false;

const core = new Orb($('#core'));
let coreView = 'full';
onThemeApplied((pal, t, light) => {
  const calm = t.coreView === 'calm';
  core.setTheme({ glow: Math.min(1, t.glow) * (calm ? 0.5 : 1), speed: t.speed * (calm ? 0.5 : 1), light });
  coreView = t.coreView;
  core.setActive(mode === 'carvis' && (coreView === 'full' || coreView === 'calm')); // Canvas ruht, wenn er nicht sichtbar ist
});
window.__cccTheme = () => store.get().settings.theme;
applyTheme(store.get().settings.theme);

const ctx = {
  status,
  rerender: () => renderView(),
  // Für Hintergrund-Ergebnisse (Status nachgeladen o. Ä.): nicht neu zeichnen, solange ein Textfeld bearbeitet oder geklickt wird
  softRerender: () => { if ((viewEl.contains(document.activeElement) && isTextField(document.activeElement)) || pointerDown) { pendingRender = true; return; } renderView(); },
  renderStatus: () => renderStatus(true),
  send: (text, opts) => send(text, opts),
  bridgeAsk: (id, q) => GLOBAL['bridge-ask']({ dataset: { payload: JSON.stringify({ id, q }) } }),
  paintFeeds: () => renderFeeds(),
  get sub() { return viewSub; }, // Unterbereich aus der Adresse (#/<ansicht>/<bereich>)
  applySettings,
  quickTask,
  speak,
};

// =============================================================
// Kern-Zustand
// =============================================================
function setCore(state) {
  const changed = coreState !== state;
  coreState = state;
  core.setState(state === 'idle' && !navigator.onLine ? 'offline' : state); // v1.5: echter Offline-Zustand im Kern
  if (changed) renderRail();
  const chip = $('#state-chip');
  chip.textContent = state === 'idle' ? idleLabel() : CORE_LABEL[state];
  chip.dataset.state = state;
  const sentence = $('#carvis-status');
  if (sentence) sentence.textContent = state === 'idle' ? (!navigator.onLine ? t('state.offline') : t('state.ready')) : CORE_SENTENCE[state] || '';
  document.body.dataset.core = state;
  const tc = $('#tk-core'); if (tc) tc.dataset.orb = state === 'idle' && !navigator.onLine ? 'offline' : state; // Mini-Kern im Chat
  document.body.dataset.bridge = anyBridge() ? 'on' : 'off';
  document.body.dataset.net = navigator.onLine ? 'on' : 'off';
}

function flashError(ms = 2600) {
  setCore('error');
  setTimeout(() => coreState === 'error' && setCore('idle'), ms);
}

// =============================================================
// Routing & Moduswechsel
// =============================================================
const currentView = () => VIEWS.find((v) => v.id === viewId) || dashboard;

function route() {
  // Öffentliche Website: ohne Ziel-Route die schlanke Startseite zeigen (nicht in der Windows-App, nicht auf localhost)
  if (isSite() && isLandingRoute()) { showLanding(); return; }
  hideLanding();
  const m = (location.hash || '#/carvis').match(/^#\/([\w-]+)(?:\/([\w-]+))?/);
  if (!m) return location.replace('#/carvis');
  // Alte Adressen (bis v1.2: #/gpt/<ansicht>) einmalig umleiten – ohne zusätzlichen Verlaufseintrag, ohne Schleife
  if (m[1] === 'gpt') {
    const alt = REDIRECT[m[2]] || m[2] || 'dashboard';
    const ziel = alt === 'chat' || alt === 'talk' ? 'chat' : VIEWS.some((v) => v.id === alt) ? alt : 'dashboard';
    return location.replace(`#/${ziel}`);
  }
  const leave = (next) => { const pv = currentView(); if (mode === 'gpt' && pv.id !== next) { try { pv.onLeave?.(); } catch { /* Ansicht räumt selbst auf */ } } };
  if (m[1] === 'carvis') { leave(''); setMode('carvis'); closeSheet(); closePopover(); return; }
  if (REDIRECT[m[1]]) return location.replace(`#/${REDIRECT[m[1]]}`);
  const id = m[1] === 'chat' ? 'talk' : m[1];
  if (!VIEWS.some((v) => v.id === id)) return location.replace('#/carvis');
  leave(id);
  setMode('gpt'); // interner Name des Ansichtsmodus (alles außer CARVIS); nicht sichtbar
  viewId = id;
  viewSub = m[2] || '';
  renderView();
  viewEl.scrollTop = 0;
  // Unterbereich (#/<ansicht>/<bereich>): passenden Abschnitt zeigen, falls die Ansicht ihn markiert (data-sec)
  if (viewSub) requestAnimationFrame(() => { const sec = viewEl.querySelector(`[data-sec="${CSS.escape(viewSub)}"]`); if (sec) { sec.scrollIntoView({ block: 'start' }); sec.classList.add('sec-focus'); setTimeout(() => sec.classList.remove('sec-focus'), 1600); } });
  closeSheet();
  closePopover();
}

function setMode(m) {
  mode = m;
  app.dataset.mode = m;
  core.setActive(m === 'carvis' && (coreView === 'full' || coreView === 'calm'));
  $('#mode-carvis').inert = m !== 'carvis';
  $('#mode-gpt').inert = m !== 'gpt';
  if (m === 'carvis') renderFeeds();
  updateNav();
}

// v1.6 (D-071): Seitenleiste mit Hauptbereichen, aufklappbaren Gruppen (Arbeit, System, Verbindungen, Aussehen) und Einstellungen.
// Auf- und Zuklappen merkt sich der Browser (nur Bedienkomfort). Eingeklappt (mini) zeigt sie nur Symbole.
let sbOpen = {};
try { sbOpen = JSON.parse(localStorage.getItem('ccc.sb.groups') || '{}') || {}; } catch { sbOpen = {}; }
function renderSidebar() {
  const nav = $('#sb-nav');
  if (!nav) return;
  const a = (x) => `<a href="${x.href}" data-area="${x.id}" title="${esc(x.title)}${x.key ? ` (Ctrl+${x.key})` : ''}">${icon(x.icon)}<span>${esc(x.title)}</span>${x.key ? `<kbd>${x.key}</kbd>` : ''}</a>`;
  const item = (id) => { const v = VIEWS.find((x) => x.id === id); return v ? `<a href="${viewHref(id)}" data-side="${id}" title="${esc(viewTitle(id))}">${icon(v.icon)}<span>${esc(viewTitle(id))}</span></a>` : ''; };
  const group = (g) => {
    const open = sbOpen[g.id] === true; // Standard: eingeklappt (ruhige Navigation)
    return `<div class="sb-sec${open ? ' open' : ''}" data-sec-id="${g.id}"><button type="button" class="sb-sec-head" data-act="sb-group" data-id="${g.id}" aria-expanded="${open}"><span>${esc(t(g.secKey))}</span>${icon('chevron')}</button>
      <div class="sb-sec-items">${g.items.map(item).join('')}</div></div>`;
  };
  nav.innerHTML = `<div class="sb-group sb-main">${TABS.map(a).join('')}</div>
    <div class="sb-groups">${MORE.map(group).join('')}</div>
    <div class="sb-bottom"><hr><a href="#/more" data-side="more" data-area="more" title="${esc(t('nav.all'))}">${icon('cube')}<span>${esc(t('nav.all'))}</span></a><a href="#/settings" data-side="settings" data-area="settings" title="${esc(t('nav.settings'))}">${icon('settings')}<span>${esc(t('nav.settings'))}</span></a>
    <button type="button" class="sb-toggle" data-act="sb-toggle" aria-label="${esc(t('nav.collapse'))}" title="${esc(t('nav.collapse'))}">${icon('sidebar')}</button></div>`;
}
function markSidebar() {
  $$('#sb-nav [data-side]').forEach((el) => {
    const on = mode === 'gpt' && el.dataset.side === viewId;
    el.classList.toggle('on', on);
    on ? el.setAttribute('aria-current', 'page') : el.removeAttribute('aria-current');
    // aktive Ansicht in einer eingeklappten Gruppe: Gruppe aufklappen (ohne die gespeicherte Wahl zu ändern)
    if (on) { const sec = el.closest('.sb-sec'); if (sec && !sec.classList.contains('open')) { sec.classList.add('open'); sec.querySelector('.sb-sec-head')?.setAttribute('aria-expanded', 'true'); } }
  });
  const lc = $('#lang-code'); if (lc) lc.textContent = lang().toUpperCase();
}
try { if (localStorage.getItem('ccc.sidebar') === 'mini') document.documentElement.dataset.sb = 'mini'; } catch { /* privat */ }

function renderNav() {
  renderSidebar();
  // Symbole für die Seitenleiste (Text bleibt als Beschriftung)
  $$('#tabs a[data-area]').forEach((el) => { const tab = TABS.find((x) => x.id === el.dataset.area) || (el.dataset.area === 'more' ? { icon: 'more', title: esc(t('mr.title')), key: '5' } : null); if (tab) { el.innerHTML = `${icon(tab.icon)}<span>${tab.title}</span>`; el.title = `${tab.title} (Ctrl+${tab.key})`; } });
  $('#bottom-nav').innerHTML = TABS.map((a) => `<a href="${a.href}" data-area="${a.id}">${icon(a.icon)}<span>${a.title}</span></a>`).join('') + `<a href="#/more" data-area="more">${icon('more')}<span>${esc(t('nav.menu'))}</span></a>`;
}

function updateNav() {
  const cur = tabOf();
  $$('[data-area]').forEach((a) => {
    const on = a.dataset.area === cur;
    a.classList.toggle('on', on);
    a.setAttribute('aria-selected', on);
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
  moveTabIndicator();
  markSidebar();
  const sub = $('#subnav');
  const area = sub ? AREAS[cur] : null;
  if (!sub) return;
  if (area) {
    sub.hidden = false;
    const title = (id) => viewTitle(id);
    const link = (id) => `<a href="${viewHref(id)}" data-view="${id}" class="${id === viewId ? 'on' : ''}" ${id === viewId ? 'aria-current="page"' : ''}>${title(id)}</a>`;
    const inMore = area.more.includes(viewId);
    const html = area.main.map(link).join('') + `<button type="button" class="sub-more ${inMore ? 'on' : ''}" data-act="sub-more" aria-haspopup="menu" aria-expanded="false">${inMore ? title(viewId) : t('common.more')}${icon('chevron')}</button>`;
    if (sub.dataset.k !== html) { sub.dataset.k = html; sub.innerHTML = html; }
  } else { sub.hidden = true; sub.innerHTML = ''; sub.dataset.k = ''; }
}

// Gleitende Markierung unter dem aktiven Hauptreiter (nur transform/width, GPU-schonend)
function moveTabIndicator() {
  const tabs = $('#tabs');
  const on = tabs?.querySelector('a.on');
  if (!tabs || !on || !on.offsetWidth) return;
  tabs.style.setProperty('--ix', `${on.offsetLeft}px`);
  tabs.style.setProperty('--iw', `${on.offsetWidth}px`);
  tabs.style.setProperty('--iy', `${on.offsetTop}px`); // senkrechte Seitenleiste (breite Bildschirme)
  tabs.style.setProperty('--ih', `${on.offsetHeight}px`);
  tabs.classList.add('has-ind');
}
window.addEventListener('resize', () => requestAnimationFrame(moveTabIndicator));
document.fonts?.ready.then(moveTabIndicator);

function moreMenu(el) {
  const items = [];
  MORE.forEach((g) => { items.push({ sec: t(g.secKey) }); g.items.forEach((id) => { const v = VIEWS.find((x) => x.id === id); if (v) items.push({ label: viewTitle(id), icon: v.icon, on: mode === 'gpt' && id === viewId, run: () => (location.hash = viewHref(id)) }); }); });
  const sv = VIEWS.find((x) => x.id === 'settings');
  if (sv) items.push({ sep: true }, { label: viewTitle('settings'), icon: sv.icon, on: mode === 'gpt' && viewId === 'settings', run: () => (location.hash = viewHref('settings')) });
  popover(el, items, { align: 'end', label: t('nav.more') });
}
function toggleTheme() {
  const t = store.get().settings.theme || {};
  const light = document.documentElement.dataset.theme === 'light';
  actions.setSettings({ theme: { ...t, mode: light ? 'dark' : 'light' } });
  applyTheme(store.get().settings.theme);
  paintThemeBtn();
}
document.addEventListener('cc-theme', () => paintThemeBtn(), true);
function changeLanguage(code) {
  if (code === lang()) return;
  actions.setSettings({ uiLang: code, lang: langInfo(code).speech });
  setLang(code);
}
// Sprachwechsel: alles neu beschriften, was gerade sichtbar ist (statisches HTML, Navigation, Ansicht, Verlauf, Begrüßung, Status)
onLang((code) => {
  paintThemeBtn();
  renderNav();
  updateNav();
  renderFeeds();
  renderStatus(true);
  setCore(coreState);
  // Begrüßung nur neu beschriften (nicht erneut sprechen)
  greetingText = nextGreeting({ name: store.get().settings.userName, formal: lang() === 'de' && store.get().settings.addressForm !== 'du', back: true });
  $('#carvis-greeting').textContent = greetingText;
  if (mode === 'gpt') route();
  toast(t('lang.changed', { name: langInfo(code).name }), 'info', 1600);
});
function paintThemeBtn() {
  const light = document.documentElement.dataset.theme === 'light';
  const b = $('#theme-btn');
  if (b) { b.innerHTML = icon(light ? 'moon' : 'sun'); b.title = light ? t('nav.themeToDark') : t('nav.themeToLight'); b.setAttribute('aria-label', b.title); }
}
function subMore(el) {
  const area = AREAS[tabOf()];
  if (!area) return;
  popover(el, area.more.map((id) => { const v = VIEWS.find((x) => x.id === id); return { label: viewTitle(id), icon: v.icon, on: id === viewId, run: () => (location.hash = viewHref(id)) }; }), { label: t('nav.more') });
}

let lastHtml = '';
function renderView() {
  pendingRender = false;
  const v = currentView();
  if (v.lazy || (v._p && !v.render)) {
    viewEl.innerHTML = `<div class="page"><p class="muted">${t('common.loading')}</p></div>`;
    lastHtml = '';
    viewEl.dataset.view = v.id;
    loadView(v).then(() => currentView() === v && renderView()).catch((e) => {
      health.report('view-load', { subject: v.id, cause: `Ansicht „${v.title}“ konnte nicht geladen werden (${e.message})` }); viewEl.innerHTML = `<div class="page"><div class="notice notice-warn">${t('view.loadFail')}</div></div>`; });
    return;
  }
  let html;
  try { html = v.render(store.get(), ctx); uiOk = true; }
  catch (e) {
    uiOk = false;
    health.uiError(`Ansicht ${v.id}`, e);
    viewEl.innerHTML = `<div class="page"><div class="notice notice-warn" data-ui-fallback><b>Diese Ansicht hatte einen Fehler.</b> Deine Daten sind gespeichert und unverändert. CC versucht, sie neu aufzubauen.
      <div class="row-actions" style="margin-top:10px"><button class="btn btn-sm" data-act="heal-rerender">Neu aufbauen</button><a class="btn btn-sm btn-ghost" href="#/health">Systemzustand</a></div></div></div>`;
    lastHtml = ''; viewEl.dataset.view = v.id;
    return;
  }
  // Gleiches Ergebnis wie beim letzten Zeichnen: DOM nicht ersetzen (verhindert Flackern und Endlosschleifen aus onMount -> rerender)
  if (html === lastHtml && viewEl.dataset.view === v.id && viewEl.firstChild) return;
  const same = viewEl.dataset.view === v.id;
  const scroll = same ? viewEl.scrollTop : 0, winY = same ? window.scrollY : 0;
  lastHtml = html;
  viewEl.innerHTML = html;
  if (scroll) viewEl.scrollTop = scroll;
  if (winY) window.scrollTo(0, winY);
  viewEl.dataset.view = v.id;
  if (v.id === 'talk') renderFeeds();
  try { v.onMount?.(viewEl, ctx); } catch (e) { uiOk = false; health.uiError(`Ansicht ${v.id} (Start)`, e); }
  applySpeed(store.get().settings.theme?.speed);
  updateNav();
  tickClock();
}

const isTextField = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|url|date|number|search|email|)$/.test(el.type)));

let pointerDown = false; // solange Finger/Maus gedrückt sind, wird die Ansicht nicht ersetzt (sonst geht der Klick verloren)
function safeRerender() {
  if (mode !== 'gpt') return;
  const v = currentView();
  if (v.selfManaged) return;
  if ((viewEl.contains(document.activeElement) && isTextField(document.activeElement)) || pointerDown) { pendingRender = true; return; }
  renderView();
}

// Aufgeschobenes Rendern erst nach dem Loslassen, sonst geht der Klick auf einen Button verloren (Feld verliert Fokus, Ansicht wird ersetzt)
const flushRender = () => { if (pendingRender && !pointerDown && !(viewEl.contains(document.activeElement) && isTextField(document.activeElement))) renderView(); };
document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
document.addEventListener('pointerup', () => { pointerDown = false; setTimeout(flushRender, 60); }, true);
document.addEventListener('pointercancel', () => { pointerDown = false; setTimeout(flushRender, 60); }, true);
viewEl.addEventListener('focusout', () => setTimeout(flushRender, 0));

function closeSheet() {
  const r = $('#sheet-root');
  if (!r.innerHTML) return;
  r.classList.remove('in');
  setTimeout(() => (r.innerHTML = ''), 220);
}

// =============================================================
// Chat-Verlauf (geteilt von beiden Modi)
// =============================================================
function renderFeeds() {
  const msgs = store.get().messages;
  const cf = $('#carvis-feed');
  cf.innerHTML = msgs.slice(-4).map((m) => renderMessage(m, { compact: true })).join('') + (busy ? thinkingBubble(stage, partial) : '');
  cf.scrollTop = cf.scrollHeight;
  app.classList.toggle('has-chat', msgs.length > 0 || busy);
  const tf = $('#talk-feed');
  if (tf) {
    tf.innerHTML = msgs.length || busy
      ? msgs.map((m) => renderMessage(m)).join('') + (busy ? thinkingBubble(stage, partial) : '')
      : `<div class="tk-empty-main"><div class="mini-orb" aria-hidden="true"></div><b>${t('chat.emptyTitle')}</b><span>${esc(t('chat.emptySubBrain'))}</span></div>`;
    tf.scrollTop = tf.scrollHeight;
  }
}

async function send(text, { viaVoice = false } = {}) {
  text = (text || '').trim();
  if (!text) return;
  if (busy) return toast(t('toast.busy'));
  voice.cancelSpeak();
  actions.addMessage({ role: 'user', text });
  busy = true;
  stage = '';
  partial = '';
  answerCtrl = new AbortController();
  const ctrl = answerCtrl;
  setCore('thinking');
  renderFeeds();
  const t0 = performance.now();
  let res;
  // v1.5 Live-Aktivität: echter Auftrag mit zuständigem Agenten (Aufgabentyp aus dem Router)
  const actId = activity.start(text);
  activity.setAgent(actId, AGENT_BY_TYPE.chat || 'cc');
  activity.step(actId, t('act.understood'));
  answering.begin();
  try {
    res = await respond(text, {
      mode,
      signal: ctrl.signal,
      // Streaming: Teilantwort sofort zeigen (nur die Textfläche, kein Neuaufbau des Verlaufs)
      onToken: (t) => {
        const first = !partial;
        partial = t;
        if (first) { renderFeeds(); return; }
        $$('.msg-thinking .stream').forEach((el) => { el.innerHTML = md(t); });
        const tf = $('#talk-feed'); if (tf) tf.scrollTop = tf.scrollHeight;
      },
      confirm: async (msg, o) => {
        // Berechtigung erforderlich: Kern und Aktivität zeigen ehrlich, dass CC auf dich wartet
        activity.waitPermission(actId, true); activity.step(actId, t('act.askPerm')); setCore('permission');
        const ok = await confirmDialog(msg, o);
        activity.waitPermission(actId, false); activity.step(actId, t(ok ? 'act.permOk' : 'act.permNo')); setCore('thinking');
        return ok;
      },
      onStage: (st) => {
        activity.step(actId, st);
        stage = st;
        const el = $$('.msg-thinking .stage');
        if (el.length) el.forEach((x) => (x.textContent = st));
        else renderFeeds();
      },
    });
  } catch (e) {
    res = { text: `Interner Fehler: ${e.message}`, source: 'system', error: true, blocks: [] };
  } finally { answering.end(); }
  if (ctrl.signal.aborted) {
    // Kein Ersatztext nach Abbruch: nur das, was das Modell bis dahin wirklich geschrieben hat
    res = { text: partial ? `${partial}\n\n*– abgebrochen –*` : 'Abgebrochen.', source: partial ? 'llm' : 'system', model: res?.model, blocks: [] };
  }
  activity.finish(actId, { ok: !res.error, result: res.error ? '' : res.text, error: res.error ? res.text : '', cancelled: ctrl.signal.aborted });
  answerCtrl = null;
  partial = '';
  const wait = 700 - (performance.now() - t0); // Verarbeitungszustand sichtbar halten
  if (wait > 0) await sleep(wait);
  if (res.executed) { setCore('executing'); await sleep(650); if (!res.error) { setCore('success'); await sleep(700); } } // 4.1: „Erfolg“ nur nach bestätigter Aktion
  busy = false;
  stage = '';
  actions.addMessage({ role: 'assistant', text: res.text, blocks: res.blocks || [], source: res.source, model: res.model, error: !!res.error });
  if (res.nav) setTimeout(() => (location.hash = res.nav), 500);
  const s = store.get().settings;
  if (res.error) flashError();
  else if (s.voiceOutput && voice.ttsSupported && (mode === 'carvis' || viaVoice)) speak(res.text, { converse: viaVoice });
  else setCore('idle');
}

function speak(text, { converse = false, onBlocked } = {}) {
  const s = store.get().settings;
  if (!voice.ttsSupported) return toast(t('toast.ttsNo'), 'danger');
  // v1.4 CARVIS Voice: Antwort in einer anderen der 8 Sprachen → passende Stimme (eigene Stimmwahl gilt für die eingestellte Sprache)
  const said = plainText(text);
  const dl = detectLang(said);
  const lang = dl && langInfo(dl).speech !== s.lang ? langInfo(dl).speech : s.lang;
  voice.speak(said, {
    onBlocked: () => { if (coreState === 'speaking') setCore('idle'); (onBlocked || showVoiceGate)(); },
    voiceName: lang === s.lang ? s.voiceName : undefined,
    lang,
    rate: s.rate,
    pitch: s.pitch,
    volume: s.volume ?? 1,
    onStart: () => { voice.pauseWake(); setCore('speaking'); },
    onBoundary: () => core.kick(0.75),
    onLevel: (v) => core.setLevel(v), // nur bei Piper: echter Ausgabepegel
    onEnd: () => {
      core.clearLevel();
      if (coreState === 'speaking') setCore('idle');
      voice.resumeWake();
      // Gesprächsmodus: nach der Antwort automatisch wieder zuhören
      if (converse && store.get().settings.conversationMode && mode === 'carvis' && !voice.listening) setTimeout(() => !busy && toggleMic(), 350);
    },
  });
  // „Spricht“ erst anzeigen, wenn die Ausgabe wirklich startet (onStart) – keine vorgetäuschte Aktivität
}

// =============================================================
// Spracheingabe
// =============================================================
function activeInput() {
  return mode === 'gpt' && viewId === 'talk' ? $('#talk-input') : $('#carvis-form input');
}

function setMicUI(on) {
  $$('[data-act="mic"]').forEach((b) => b.classList.toggle('live', on));
}

function showInterim(t) {
  const el = $('#interim');
  el.textContent = t;
  el.classList.toggle('on', !!t);
}

function toggleMic() {
  if (voice.listening) return voice.stop();
  if (busy) return toast(t('toast.busyShort'));
  voice.unlock();
  const s = store.get().settings;
  voice.listen({
    lang: s.lang,
    onStart: () => { setCore('listening'); setMicUI(true); showInterim(t('carvis.hearing')); },
    onInterim: (t) => { showInterim(t); const inp = activeInput(); if (inp && !s.autoSendVoice) inp.value = t; },
    onLevel: (v) => core.setLevel(v),
    onError: (msg, code) => {
      if (code === 'not-allowed' || code === 'service-not-allowed') health.report('mic-denied', { cause: msg, silent: true });
      toast(msg, code === 'no-speech' ? 'info' : 'danger');
      if (code !== 'no-speech') flashError(2200);
    },
    onEnd: (final) => {
      setMicUI(false);
      core.clearLevel();
      showInterim('');
      if (coreState === 'listening') setCore(final ? 'heard' : 'idle'); // 4.1: „Sprache erkannt“ nur bei echtem Erkennungsergebnis
      if (!final) return;
      if (s.conversationMode && STOP_RE.test(final.trim())) {
        actions.addMessage({ role: 'user', text: final });
        actions.addMessage({ role: 'assistant', text: t('carvis.stopListening'), source: 'local', blocks: [] });
        voice.speak(t('voice.okBye'), { lang: s.lang, voiceName: s.voiceName });
        return;
      }
      if (s.autoSendVoice) send(final, { viaVoice: true });
      else { const inp = activeInput(); if (inp) { inp.value = final; inp.focus(); } setTimeout(() => coreState === 'heard' && setCore('idle'), 900); }
    },
  });
}

function onWake(rest) {
  if (mode !== 'carvis') location.hash = '#/carvis';
  core.pulse(1);
  toast(t('toast.heyC'), 'ok', 1500);
  if (rest && rest.split(' ').length > 1) send(rest, { viaVoice: true });
  else setTimeout(toggleMic, 250);
}

// =============================================================
// Einstellungen anwenden & Status
// =============================================================
function applySettings() {
  const s = store.get().settings;
  applyTheme(s.theme);
  core.setReducedMotion(s.reduceMotion);
  document.body.classList.toggle('reduce-motion', !!s.reduceMotion);
  if (s.wakeWord && voice.wakeSupported) {
    voice.startWake(onWake, {
      lang: s.lang,
      onState: (on, err) => {
        status.wake = on;
        if (err) { toast(err, 'danger'); actions.setSettings({ wakeWord: false }); }
        renderStatus(false);
      },
    });
  } else if (voice.wakeOn) {
    voice.stopWake();
  } else {
    status.wake = false;
  }
  renderStatus(true);
}

function renderStatus(rerenderViews) {
  const s = store.get().settings;
  const pill = $('#engine-pill');
  const st = store.get();
  // v1.6: Statuspille zeigt das Gehirn (echte Anzahl Notizen) und ob eine Gratis-Brücke eingeschaltet ist
  const nn = brainNotes().length;
  pill.innerHTML = `<span class="led led-ok"></span>${esc(t('pill.brain', { n: nn }))}${anyBridge() ? ` <small>· ${esc(t('pill.bridge'))}</small>` : ''}`;
  pill.title = t('pill.title');
  pill.dataset.go = '#/brain';
  if (coreState === 'idle') setCore('idle'); // Ruhezustand (online/KI) aktuell halten
  const cb = $('#talk-btn');
  if (cb) {
    cb.hidden = !voice.sttSupported;
    cb.classList.toggle('on', !!s.conversationMode);
    cb.innerHTML = `<span class="led led-${s.conversationMode ? 'ok' : 'idle'}"></span>${t(s.conversationMode ? 'carvis.convOn' : 'carvis.convOff')}`;
    cb.title = t('carvis.convTitle');
  }
  const wb = $('#wake-btn');
  wb.hidden = !voice.wakeSupported;
  wb.classList.toggle('on', !!status.wake);
  wb.innerHTML = `<span class="led led-${status.wake ? 'ok' : 'idle'}"></span>${t(status.wake ? 'carvis.wakeOn' : 'carvis.wakeOff')}`;
  wb.title = t('carvis.wakeTitle');
  $$('[data-act="toggle-tts"]').forEach((b) => b.classList.toggle('muted-on', !s.voiceOutput));
  if (rerenderViews && ['dashboard', 'settings', 'connect'].includes(viewId)) safeRerender();
  renderRail();
}

// =============================================================
// Schnellaktionen
// =============================================================
async function quickTask(projectId = null) {
  const s = store.get();
  const r = await modal({
    title: t('task.new'),
    body: `<label class="field">${t('task.task')}<input id="qt-title" maxlength="140" autofocus placeholder="${esc(t('task.todo'))}"></label>
      <div class="two"><label class="field">${t('task.project')}<select id="qt-proj"><option value="">${t('task.noProject')}</option>${s.projects.map((p) => `<option value="${p.id}" ${p.id === projectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label class="field">${t('task.priority')}<select id="qt-prio"><option value="hoch">${t('task.high')}</option><option value="mittel" selected>${t('task.mid')}</option><option value="niedrig">${t('task.low')}</option></select></label></div>`,
    actions: [{ label: t('common.cancel'), value: null }, { label: t('common.create'), cls: 'btn-primary', getValue: (w) => ({ title: w.querySelector('#qt-title').value.trim(), projectId: w.querySelector('#qt-proj').value || null, priority: w.querySelector('#qt-prio').value }) }],
    onMount: (w, close) => w.querySelector('#qt-title').addEventListener('keydown', (e) => e.key === 'Enter' && w.querySelector('.modal-foot .btn-primary').click()),
  });
  if (r?.title) { actions.addTask(r); toast(t('toast.taskAdded'), 'ok'); }
}

async function quickText(title, label, placeholder) {
  return modal({
    title,
    body: `<label class="field">${label}<input id="qx" maxlength="120" autofocus placeholder="${esc(placeholder)}"></label>`,
    actions: [{ label: t('common.cancel'), value: null }, { label: t('common.ok'), cls: 'btn-primary', getValue: (w) => w.querySelector('#qx').value.trim() }],
    onMount: (w) => w.querySelector('#qx').addEventListener('keydown', (e) => e.key === 'Enter' && w.querySelector('.modal-foot .btn-primary').click()),
  });
}

// =============================================================
// Globale Aktionen (data-act)
// =============================================================
const GLOBAL = {
  mic: () => toggleMic(),
  'stop-answer': () => { answerCtrl?.abort(); },
  'act-toggle': () => { actOpen = !actOpen; renderActivity(); },
  'act-cancel': () => { answerCtrl?.abort(); toast(t('act.cancelling'), 'info', 1500); },
  'heal-rerender': () => { lastHtml = ''; renderView(); },
  'stop-speak': () => { voice.cancelSpeak(); if (coreState === 'speaking') setCore('idle'); },
  'voice-gate': () => { hideVoiceGate(); greet(true); },
  'voice-now': () => { location.hash = '#/carvis'; toggleMic(); },
  'toggle-tts': () => {
    const on = !store.get().settings.voiceOutput;
    actions.setSettings({ voiceOutput: on });
    if (!on) { voice.cancelSpeak(); if (coreState === 'speaking') setCore('idle'); }
    toast(on ? 'Sprachausgabe an' : 'Sprachausgabe aus', 'info', 1400);
  },
  // Ein Klick: Gesprächsmodus an und sofort zuhören
  'toggle-talk': () => {
    const on = !store.get().settings.conversationMode;
    actions.setSettings({ conversationMode: on });
    renderStatus();
    if (on) { toast(t('toast.convOn'), 'ok'); if (!voice.listening && !busy) toggleMic(); }
    else { if (voice.listening) voice.stop(); toast(t('toast.convOff')); }
  },
  'toggle-wake': () => {
    actions.setSettings({ wakeWord: !store.get().settings.wakeWord });
    applySettings();
    if (store.get().settings.wakeWord) toast(t('toast.wakeOn'), 'ok');
  },
  suggest: (el) => send(el.dataset.text),
  'sub-more': (el) => subMore(el),
  'more-menu': (el) => moreMenu(el),
  'search-open': () => openSearch(),
  'nav-back': () => navBack(),
  'nav-fwd': () => navFwd(),
  // Website-Download (D-056): Hauptklick = Portable EXE (Link im HTML), Menü = Installer, Hinweise. Keine früheren Versionen (kein Benutzer-Downgrade).
  'dl-menu': (el) => import('./downloads.js').then((d) => popover(el, [
    { label: t('dl.portable'), icon: 'update', run: () => { location.href = d.portableUrl(); } },
    { label: t('dl.installer'), icon: 'window', run: () => { location.href = d.installerUrl(); } },
    { label: t('dl.notes'), icon: 'doc', run: () => window.open(d.releaseNotesUrl(), '_blank', 'noopener') },
    { sep: true },
    { label: t('dl.unsigned'), icon: 'lock', disabled: true },
  ], { align: 'end', label: t('dl.windows') })),
  'sb-group': (el) => {
    const id = el.dataset.id; const sec = el.closest('.sb-sec'); const open = !sec.classList.contains('open');
    sec.classList.toggle('open', open); el.setAttribute('aria-expanded', open);
    sbOpen[id] = open; try { localStorage.setItem('ccc.sb.groups', JSON.stringify(sbOpen)); } catch { /* privat */ }
  },
  'sb-toggle': () => {
    const mini = document.documentElement.dataset.sb !== 'mini';
    if (mini) document.documentElement.dataset.sb = 'mini'; else delete document.documentElement.dataset.sb;
    try { localStorage.setItem('ccc.sidebar', mini ? 'mini' : 'full'); } catch { /* privat */ }
  },
  'carvis-menu': (el) => {
    const s = store.get().settings;
    popover(el, [
      { label: t('carvis.menuVoiceOut'), icon: 'speak', on: !!s.voiceOutput, run: () => GLOBAL['toggle-tts']() },
      { label: t('carvis.menuConversation'), icon: 'mic', on: !!s.conversationMode, run: () => { actions.setSettings({ conversationMode: !s.conversationMode }); toast(t(!s.conversationMode ? 'toast.convOn' : 'toast.convOff'), 'info', 1400); } },
      ...(voice.wakeSupported ? [{ label: t('carvis.menuWake'), icon: 'core', on: !!status.wake, run: () => GLOBAL['toggle-wake']?.() }] : []),
      { label: t('carvis.menuStopAnswer'), icon: 'close', run: () => { answerCtrl?.abort(); voice.cancelSpeak(); if (coreState === 'speaking') setCore('idle'); } },
      { sec: t('common.more') }, { label: t('carvis.menuVoiceSettings'), icon: 'settings', run: () => (location.hash = '#/settings') },
    ], { align: 'end', label: t('carvis.menuTitle') });
  },
  'toggle-theme': () => { toggleTheme(); refreshLanding(); },
  // Sprachmenü (Standard Englisch): Auswahl gilt sofort für App, KI-Antworten und Sprache – ohne Neustart
  'lang-menu': (el) => popover(el, [
    { sec: t('lang.title') },
    ...LANGS.map((l) => ({ label: l.name, icon: 'globe', on: l.code === lang(), run: () => changeLanguage(l.code) })),
  ], { align: 'end', label: t('nav.language') }),
  'code-copy': (el) => {
    const code = el.parentElement?.querySelector('code')?.innerText || '';
    navigator.clipboard?.writeText(code).then(() => { el.textContent = t('common.copied'); setTimeout(() => (el.textContent = t('common.copy')), 1400); }, () => toast(t('common.copyFail'), 'danger'));
  },
  // v1.6: Notiz aus einer Antwort öffnen; Frage über die Gratis-Brücke an ChatGPT/Claude geben (Antwort kommt ins Gehirn)
  'brain-open-note': (el) => { const { id } = JSON.parse(el.dataset.payload || '{}'); try { localStorage.setItem('ccc.brain.cur', id); } catch { /* privat */ } if (viewId === 'brain' && mode === 'gpt') { lastHtml = ''; renderView(); } else location.hash = '#/brain'; },
  'bridge-ask': async (el) => {
    const { id, q } = JSON.parse(el.dataset.payload || '{}');
    const [{ openBridge, buildPrompt, BRIDGES }, B, bv] = await Promise.all([import('./bridge.js'), import('./brain.js'), import('./views/brain.js')]);
    const ctxNotes = B.relevant(q, 3).map((h) => `# ${h.note.title}\n${h.note.body.slice(0, 1500)}`).join('\n\n---\n\n');
    try {
      const r = await openBridge(id, buildPrompt(q, ctxNotes, langInfo(lang()).ai || ''));
      toast(r.copied ? t('bridge.opened', { name: BRIDGES[id].name }) : t('bridge.openedNoCopy', { name: BRIDGES[id].name }), 'info', 6000);
      bv.answerDialog(id, null, q);
    } catch (e) { toast(e.costBlocked ? t(e.message) : e.message, 'danger'); }
  },
  'close-sheet': () => closeSheet(),
  go: (el) => (location.hash = JSON.parse(el.dataset.payload)),
  'toggle-task': (el) => actions.toggleTask(el.dataset.id),
  'clear-chat': async () => {
    if (await confirmDialog(t('chat.clearAsk'), { ok: t('chat.clearOk') })) {
      actions.clearChat();
      toast(t('toast.histCleared'));
    }
  },
  'speak-msg': (el) => { const m = store.get().messages.find((x) => x.id === el.dataset.id); if (m) speak(m.text); },
  'copy-msg': async (el) => {
    const m = store.get().messages.find((x) => x.id === el.dataset.id);
    try { await navigator.clipboard.writeText(`${m.text}\n\n${blocksToText(m.blocks)}`.trim()); toast(t('common.copied'), 'ok', 1400); }
    catch { toast(t('common.copyFail'), 'danger'); }
  },
  // v1.5: eigene Nachricht bearbeiten → ab hier neu antworten (vorher klar angekündigt, Abbrechen ändert nichts)
  'edit-msg': async (el) => {
    const m = store.get().messages.find((x) => x.id === el.dataset.id && x.role === 'user');
    if (!m || busy) return busy && toast(t('toast.busy'));
    const after = store.get().messages.length - store.get().messages.indexOf(m) - 1;
    const v = await modal({ title: t('msg.edit'), body: `<label class="field">${esc(t('msg.editLabel'))}<textarea id="msg-edit" rows="4" autofocus>${esc(m.text)}</textarea></label>${after ? `<p class="muted small">${esc(t('msg.editNote', { n: after }))}</p>` : ''}`,
      actions: [{ label: t('common.cancel'), value: null }, { label: t('msg.editSend'), cls: 'btn-primary', getValue: (w) => w.querySelector('#msg-edit').value }] });
    if (v == null || !v.trim()) return;
    actions.truncateFrom(m.id);
    send(v.trim());
  },
  'msg-to-doc': (el) => {
    const m = store.get().messages.find((x) => x.id === el.dataset.id);
    if (!m) return;
    const title = m.text.replace(/[*#`„“"]/g, '').split('\n')[0].slice(0, 60) || 'Antwort von CC';
    const n = createNote({ title, body: `${m.text}\n\n${blocksToText(m.blocks)}`.trim(), tags: ['chat'] });
    try { localStorage.setItem('ccc.brain.cur', n.id); } catch { /* privat */ }
    toast(t('toast.noteSaved'), 'ok', 4000);
  },
  'plan-to-project': (el) => {
    const { name, steps } = JSON.parse(el.dataset.payload);
    const p = actions.addProject({ name: name.charAt(0).toUpperCase() + name.slice(1), description: 'Aus einem Plan von CC erstellt.' });
    [...steps].reverse().forEach((t) => actions.addTask({ title: t, projectId: p.id }));
    toast(`Projekt mit ${steps.length} Aufgaben angelegt`, 'ok');
    el.disabled = true;
  },
  'plan-to-tasks': (el) => {
    const { steps } = JSON.parse(el.dataset.payload);
    [...steps].reverse().forEach((t) => actions.addTask({ title: t }));
    toast(`${steps.length} Aufgaben angelegt`, 'ok');
    el.disabled = true;
  },
  'quick-task': () => quickTask(),
  'quick-project': async () => {
    const name = await quickText(t('project.new'), t('project.name'), t('project.example'));
    if (name) { actions.addProject({ name }); toast(t('project.added'), 'ok'); }
  },
  'quick-doc': () => { const n = createNote({ title: t('doc.new') }); GLOBAL['brain-open-note']({ dataset: { payload: JSON.stringify({ id: n.id }) } }); },
  'quick-plan': async () => {
    const goal = await quickText(t('plan.title'), t('plan.ask'), t('plan.example'));
    if (goal) { location.hash = '#/chat'; send(t('plan.prompt', { goal })); }
  },
};

document.addEventListener('click', (e) => {
  voice.unlock();
  const go = e.target.closest('[data-go]');
  if (go && !go.disabled) { e.preventDefault(); location.hash = go.dataset.go; return; }
  const a = e.target.closest('[data-act]');
  if (!a || a.disabled) return;
  const act = a.dataset.act;
  if (GLOBAL[act]) { e.preventDefault(); GLOBAL[act](a, e); return; }
  const v = currentView();
  if (mode === 'gpt' && viewEl.contains(a) && v.onAct) v.onAct(act, a, ctx);
});

document.addEventListener('keydown', (e) => {
  const t = e.target;
  if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !t.matches?.('input, textarea, [contenteditable="true"]')) { e.preventDefault(); (e.key === 'ArrowLeft' ? navBack : navFwd)(); }
  if ((e.key === 'Enter' || e.key === ' ') && t.matches?.('[role="button"][data-act]')) { e.preventDefault(); t.click(); }
  if (t.matches?.('#gpt-form textarea') && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); t.form.requestSubmit(); }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && t.closest?.('[data-form="doc-save"]')) { e.preventDefault(); t.closest('form').requestSubmit(); }
  if (e.key === 'Escape' && mode === 'carvis') { if (voice.listening) voice.abort(); voice.cancelSpeak(); }
  // „/“ springt in das Suchfeld der aktuellen Ansicht (z. B. Mehr-Zentrale), wenn gerade nicht getippt wird
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !t.matches?.('input, textarea, select, [contenteditable="true"]')) { const q = viewEl.querySelector('[data-slash]'); if (q) { e.preventDefault(); q.focus(); } }
  // 4.1 Tastaturkürzel: Strg/⌘+1…4 Bereiche · Strg/⌘+Umschalt+L Hell/Dunkel · Strg/⌘+Umschalt+O neue Unterhaltung
  if ((e.metaKey || e.ctrlKey) && !e.altKey) {
    const tab = TABS.find((x) => x.key === e.key);
    if (tab && !e.shiftKey) { e.preventDefault(); location.hash = tab.href; }
    if (e.key === '5' && !e.shiftKey) { e.preventDefault(); location.hash = '#/more'; }
    if (e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); toggleTheme(); }
    if (!e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!searchOpen()) openSearch(); }
    if (e.key === '[') { e.preventDefault(); navBack(); }
    if (e.key === ']') { e.preventDefault(); navFwd(); }
    if (e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); actions.newChat(); location.hash = '#/chat'; }
  }
});

document.addEventListener('input', (e) => {
  if (e.target.matches('#gpt-form textarea')) autoGrow(e.target);
  const v = currentView();
  if (mode === 'gpt' && viewEl.contains(e.target) && v.onInput) v.onInput(e.target, ctx);
});
const autoGrow = (ta) => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 180)}px`; };

document.addEventListener('submit', (e) => {
  const f = e.target;
  e.preventDefault();
  if (f.id === 'carvis-form') {
    const inp = f.elements.q;
    const text = inp.value;
    inp.value = '';
    send(text);
    return;
  }
  const v = currentView();
  if (f.dataset.form && v.onSubmit) {
    const key = f.dataset.form;
    v.onSubmit(f, ctx);
    renderView();
    viewEl.querySelector(`[data-form="${key}"] input[name]:not([type=date])`)?.focus();
  }
});

document.addEventListener('change', (e) => {
  const v = currentView();
  if (mode === 'gpt' && viewEl.contains(e.target) && v.onChange) v.onChange(e.target, ctx);
});

// Fokus in Eingabefeldern darf die Modus-Container nicht seitlich verschieben (ältere Browser ohne overflow: clip)
[$('#modes'), ...$$('.mode')].forEach((el) => el.addEventListener('scroll', () => { el.scrollLeft = 0; el.scrollTop = 0; }));

// =============================================================
// Uhr, Online-Status, Service Worker
// =============================================================
function tickClock() {
  if (document.hidden) return;
  const now = new Date();
  $$('[data-clock]').forEach((el) => (el.textContent = fmtTime(now, el.dataset.clock === 'sec')));
  $$('[data-date]').forEach((el) => (el.textContent = fmtDateLong(now)));
}
setInterval(tickClock, 1000);
document.addEventListener('visibilitychange', tickClock);

window.addEventListener('online', () => { status.online = true; renderStatus(true); if (coreState === 'idle') setCore('idle'); });
window.addEventListener('offline', () => { status.online = false; renderStatus(true); if (coreState === 'idle') setCore('idle'); toast(t('toast.offline'), 'info'); });

if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // Neue Version automatisch anzeigen: übernimmt ein neuer Service Worker, einmal neu laden (nicht beim allerersten Besuch).
  if (navigator.serviceWorker.controller) {
    let neuGeladen = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!neuGeladen) { neuGeladen = true; location.reload(); } });
  }
  navigator.serviceWorker.ready.then(() => { status.sw = true; renderStatus(true); });
}

if (voice.ttsSupported) speechSynthesis.addEventListener?.('voiceschanged', () => viewId === 'settings' && safeRerender());

// =============================================================
// Start
// =============================================================
store.subscribe(() => {
  renderFeeds();
  if (mode === 'gpt') currentView().refresh?.();
  renderStatus(false);
  safeRerender();
});

// v1.5 ORBIT (D-070): Übersicht rechts in der CC-Ansicht – ausschließlich echte Zustände, keine Beispieldaten
function renderRail() {
  const el = $('#cc-rail');
  if (!el || mode !== 'carvis') return;
  const st = store.get();
  const vs = coreState === 'listening' ? 'listening' : coreState === 'speaking' ? 'speaking' : voice.sttSupported ? 'ready' : 'none';
  const open = st.tasks.filter((x) => !x.done).sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || (PRIO[a.priority] ?? 1) - (PRIO[b.priority] ?? 1)).slice(0, 3);
  const { pct } = systemChecks();
  const C = 2 * Math.PI * 30;
  const row = (ok, label, val) => `<li><span class="led led-${ok ? 'ok' : 'warn'}"></span><span>${esc(label)}</span><b>${esc(val)}</b></li>`;
  const qa = (href, ic, label) => `<a class="cc-qa" href="${href}">${icon(ic)}<span>${esc(label)}</span></a>`;
  el.innerHTML = `
    <section class="cc-card" data-rail="voice"><header><span class="cc-ring-ico" aria-hidden="true"></span><div><b>CC</b><small>${esc(t('cc.voiceFirst'))}</small></div>
      <span class="cc-pill cc-pill-${vs === 'none' ? 'off' : 'on'}"><i></i>${esc(t(`cc.v.${vs}`))}</span></header>
      <div class="cc-wave${vs === 'listening' || vs === 'speaking' ? ' live' : ''}" aria-hidden="true">${'<i></i>'.repeat(27)}</div></section>
    <section class="cc-card" data-rail="today"><header>${icon('calendar')}<b>${esc(t('cc.today'))}</b><small>${esc(new Date().toLocaleDateString(langInfo().speech, { weekday: 'short', day: 'numeric', month: 'short' }))}</small></header>
      ${open.length ? `<ul class="cc-list">${open.map((x) => `<li><span class="dot dot-${x.priority === 'hoch' ? 'hi' : 'n'}"></span><span>${esc(x.title)}</span><small>${esc(x.due || t(`task.${x.priority === 'hoch' ? 'high' : x.priority === 'niedrig' ? 'low' : 'mid'}`))}</small></li>`).join('')}</ul>` : `<p class="muted small">${esc(t('cc.noTasks'))}</p>`}
      <a class="cc-more" href="#/tasks">${esc(t('cc.allTasks'))}</a></section>
    <section class="cc-card" data-rail="actions"><header>${icon('layers')}<b>${esc(t('cc.quick'))}</b></header>
      <div class="cc-qas">${qa('#/brain', 'memory', t('cc.qa.note'))}${qa('#/perf', 'chart', t('cc.qa.analyze'))}${qa('#/chat', 'sparkle', t('cc.qa.generate'))}</div></section>
    <section class="cc-card" data-rail="system"><header>${icon('bolt')}<b>${esc(t('cc.system'))}</b></header>
      <div class="cc-sys"><div class="cc-gauge" role="img" aria-label="${esc(t('dash.gaugeAria', { n: pct }))}"><svg viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="30" class="g-track"/><circle cx="36" cy="36" r="30" class="g-val" stroke-dasharray="${(C * pct) / 100} ${C}" transform="rotate(-90 36 36)"/></svg><b>${pct} %</b></div>
      <ul class="cc-checks">${row(voice.sttSupported || voice.ttsSupported, t('cc.s.voice'), voice.sttSupported ? t('cc.s.online') : voice.ttsSupported ? t('cc.s.outOnly') : t('cc.s.none'))}${row(true, t('cc.s.brain'), String(brainNotes().length))}${row(anyBridge(), t('cc.s.bridge'), anyBridge() ? t('cc.s.on') : t('cc.s.optional'))}${row(!!railAgent?.connected, t('cc.s.agent'), railAgent?.connected ? t('cc.s.ready') : t('cc.s.off'))}</ul></div></section>`;
}

// v1.5 Live-Aktivitätsfenster (einklappbar): nur echte Aufträge und Schritte aus activity.js
let actOpen = false;
const ACT_LED = { running: 'idle led-pulse', permission: 'warn led-pulse', done: 'ok', error: 'danger', cancelled: 'idle' };
function renderActivity() {
  const btn = $('#act-btn'), panel = $('#act-panel');
  if (!btn || !panel) return;
  const cur = activity.active;
  btn.innerHTML = `${icon('layers')}<span>${esc(t('act.title'))}</span>${cur ? `<span class="led led-${ACT_LED[cur.status]}"></span>` : ''}`;
  btn.setAttribute('aria-expanded', String(actOpen));
  btn.classList.toggle('busy', !!cur);
  panel.hidden = !actOpen;
  if (!actOpen) return;
  const items = activity.list.slice(0, 5);
  panel.innerHTML = `<header><b>${esc(t('act.title'))}</b><button class="icon-btn sm ghost" data-act="act-toggle" aria-label="${esc(t('common.close'))}">✕</button></header>
    ${items.length ? items.map((a) => `<article class="act-item" data-act-status="${a.status}">
      <div class="act-head"><span class="led led-${ACT_LED[a.status]}"></span><b title="${esc(a.title)}">${esc(a.title)}</b>
        <span class="tag">${esc(t(`act.agent.${a.agent}`))}</span><small>${esc(t(`act.st.${a.status}`))}</small></div>
      ${a.steps.length ? `<ol class="act-steps">${a.steps.map((s) => `<li>${esc(s.text)}</li>`).join('')}</ol>` : ''}
      ${a.error ? `<p class="act-err small">${esc(a.error)}</p>` : a.result ? `<p class="muted small">${esc(a.result)}</p>` : ''}
      ${a === cur ? `<button class="btn btn-sm" data-act="act-cancel">${esc(t('act.cancel'))}</button>` : ''}</article>`).join('') : `<p class="muted small">${esc(t('act.empty'))}</p>`}`;
}
activity.on(renderActivity);
onLang(() => renderActivity());
renderActivity();

const carvisChips = () => { const el = $('#carvis-chips'); if (el) { el.innerHTML = chips(t('lc.carvisChips')); el.hidden = !el.innerHTML; } };
carvisChips();
onLang(carvisChips);
onLang(() => renderRail());
// Sichtbare Version nur über displayVersion() (D-051), dazu der Designname
const sbVer = () => { const v = $('#sb-ver'); if (v) v.textContent = `${displayVersion().replace(/^CARVIS CORE\s*/, '')} · NEXUS`; };
sbVer(); onLang(sbVer);
renderNav();
// Website: „Download for Windows“ nur im Browser (nicht in der Windows-App selbst). Ziel ist immer die öffentliche STABLE.
if (!(window.__TAURI__ && window.__TAURI__.core)) import('./downloads.js').then((d) => { const a = $('#dl-main'); if (a) { a.href = d.portableUrl(); a.setAttribute('download', ''); $('#dl-split').hidden = false; } }).catch(() => {});
// Globale Suche: Bereiche, Befehle und Agenten aus vorhandenen Ansichten (keine Platzhalter)
let agentList = [];
import('./agents.js').then((m) => { agentList = m.AGENTS || []; }).catch(() => {});
initSearch({
  views: () => [
    ...TABS.map((x) => ({ title: x.title, icon: x.icon, href: x.href })),
    ...[...MORE.flatMap((g) => g.items), 'more', 'settings'].filter((id) => VIEWS.some((v) => v.id === id)).map((id) => ({ title: viewTitle(id), icon: VIEWS.find((v) => v.id === id).icon, href: viewHref(id) })),
  ].filter((x, i, arr) => arr.findIndex((y) => y.href === x.href) === i),
  toggleTheme: () => toggleTheme(),
  agents: () => agentList,
});
// v1.3 (D-057): Zurück/Vorwärts über einen eigenen Verlauf der Ansichten. Gleiches Verhalten im Browser und in der
// Windows-App, keine Schleifen (gleiche Ansicht wird nicht doppelt eingetragen), höchstens 50 Einträge.
// Eingaben bleiben erhalten, weil die Ansichten ihren Zustand selbst halten (Chat-Entwurf, GPT-Fenster, Store).
const NAV = { list: [location.hash || '#/carvis'], i: 0, moving: false };
function navUpdate() {
  const b = $('#nav-back'), f = $('#nav-fwd');
  if (b) b.disabled = NAV.i <= 0;
  if (f) f.disabled = NAV.i >= NAV.list.length - 1;
}
function navGo(i) { if (i < 0 || i >= NAV.list.length) return; NAV.i = i; NAV.moving = true; location.hash = NAV.list[i]; navUpdate(); }
function navBack() { navGo(NAV.i - 1); }
function navFwd() { navGo(NAV.i + 1); }
window.addEventListener('hashchange', () => {
  const h = location.hash || '#/carvis';
  if (NAV.moving) NAV.moving = false;
  else if (h !== NAV.list[NAV.i]) { NAV.list = NAV.list.slice(0, NAV.i + 1).concat(h).slice(-50); NAV.i = NAV.list.length - 1; }
  navUpdate();
});
document.addEventListener('mouseup', (e) => { if (e.button === 3) { e.preventDefault(); navBack(); } if (e.button === 4) { e.preventDefault(); navFwd(); } });
window.addEventListener('hashchange', route);
onLang(refreshLanding);
applyStatic();
route();
renderFeeds();
setCore('idle');
// Windows-Fenstertitel mit der einheitlichen Versionsangabe (D-051): „CARVIS CORE v1.0“ / „CARVIS CORE v1.1 TEST“.
// Der Browser-Tab bleibt „CARVIS CORE“ (Namensregel); die Version steht dort in Einstellungen und Update-Center.
try { window.__TAURI__?.window?.getCurrentWindow?.().setTitle(displayVersion()).catch(() => {}); } catch { /* Browser */ }
// Startbildschirm nur kurz zeigen; er blockiert nie Eingaben (pointer-events: none)
setTimeout(() => { const sp = $('#splash'); if (sp) { sp.classList.add('out'); setTimeout(() => sp.remove(), 450); } }, 350);
applySettings();
paintThemeBtn();
tickClock();
setTimeout(() => greet(false), 0); // nach vollständiger Initialisierung des Moduls
setTimeout(autoConnect, 0);
window.__ccAppReady = true; // Diagnose (js/boot-errors.js): Hauptmodul vollständig ausgeführt
// Self-Healing Engine (4.0): Überwachung, sichere Selbstreparatur, Erfolgskontrolle, Protokoll
import('./agent-client.js').then((ac) => {
  railAgent = ac.agentClient; renderRail();
  startHealth({
    toast, voice,
    agentClient: ac.agentClient, agentState: ac.agentState, inApp: ac.inApp, autoConnectApp: ac.autoConnectApp,
    rerender: () => { lastHtml = ''; renderView(); },
    uiHealthy: () => uiOk,
    reloadView: async (id) => { const v = VIEWS.find((x) => x.id === id); if (v) { await loadView(v); if (currentView() === v) renderView(); } },
    viewLoaded: (id) => { const v = VIEWS.find((x) => x.id === id); return !!(v && !v.lazy && v.render); },
    firstDelay: Number(new URLSearchParams(location.search).get('healDelay')) || 6000,
  });
  // Systemzustand: bei jeder Änderung neu zeichnen; Dashboard nur, wenn sich die Kachel wirklich ändert (kein Flackern)
  const tile = () => `${healthState()}|${health.issues.filter((i) => i.status === 'fixed').length}`;
  let tileSig = tile();
  health.subscribe(() => {
    if (viewId === 'health') return safeRerender();
    if (viewId !== 'dashboard') return;
    const sig = tile();
    if (sig !== tileSig) { tileSig = sig; safeRerender(); }
  });
}).catch((e) => console.warn('Selbstreparatur nicht gestartet', e));
(window.requestIdleCallback || ((f) => setTimeout(f, 2500)))(() => VIEWS.forEach((v) => v.lazy && loadView(v).catch(() => {})));

// =============================================================
// Automatische Einrichtung: integrierten Agenten der Windows-App verbinden (v1.6: keine lokalen Modelle mehr)
// =============================================================
async function autoConnect() {
  // Windows-App: erst den integrierten Agenten verbinden (er leitet auch Ollama durch)
  const m = await import('./agent-client.js').catch(() => null);
  const app = m ? await m.autoConnectApp().catch((e) => ({ app: true, ok: false, error: String(e) })) : { app: false };
  if (app.app && app.ok) { toast(t('toast.agentOn'), 'ok'); await afterAgent(m); }
  else if (app.app) {
    toast(t('toast.agentOff', { e: app.error }), 'warn');
    window.__ccDiagTitle?.(`Agent: ${app.error}`);
    // weiter im Hintergrund versuchen (alle 10 s, höchstens 5 Minuten), damit ein verspäteter Agent noch angemeldet wird
    if (!/Token falsch|konnte nicht gestartet|beendet, bevor/.test(app.error || '')) {
      let n = 0, running = false;
      const iv = setInterval(async () => {
        if (running) return;
        if (m.agentState.connected || ++n > 30) return clearInterval(iv);
        running = true;
        const r = await m.autoConnectApp(5000).catch(() => ({}));
        running = false;
        if (r.ok) { clearInterval(iv); toast(t('toast.agentOn'), 'ok'); await afterAgent(m); }
      }, 10000);
    }
  }
  renderStatus(true);
}

// Nach erfolgreicher Anmeldung beim integrierten Agenten: Spracherkennung über den Agenten, Gehirn-Ordner abgleichen
async function afterAgent(m) {
  // WebView2 kann keine Web-Spracherkennung → lokale Erkennung über den Agenten (Windows System.Speech)
  try {
    const st = await m.agentClient.speechStatus();
    voice.useAgent((wav, lang) => m.agentClient.speechRecognize(wav, lang), st);
    // 4.1: Piper (lokal, hochwertig) als Sprachausgabe, wenn im Agenten installiert – sonst Systemstimme
    if (st.tts === 'piper' && store.get().settings.ttsEngine !== 'system') voice.useAgentTts((text) => m.agentClient.speechTts(plainText(text)));
    status.stt = st;
  } catch (e) { voice.useAgent(null, { available: false, reason: `Spracherkennung nicht prüfbar: ${e.message}` }); }
  $$('[data-act="mic"]').forEach((b) => (b.title = voice.sttSupported ? 'Spracheingabe starten/stoppen' : voice.sttReason));
  import('./vault.js').then((v) => v.startVaultSync(m.agentClient)).catch(() => {});
  renderStatus(true);
}

if (!voice.sttSupported) $$('[data-act="mic"]').forEach((b) => (b.title = t('carvis.noStt')));

// =============================================================
// Begrüßung beim Öffnen
// =============================================================
let greetingText = '';

function greet(fromClick) {
  const st = store.get();
  const s = st.settings;
  if (!fromClick) {
    const back = st.lastVisit && Date.now() - st.lastVisit > 60 * 1000;
    // Laut nur einmal pro Sitzung begrüßen – nicht bei jedem Neuladen/Seitenwechsel
    let greeted = false;
    try { greeted = sessionStorage.getItem('cc.greeted') === '1'; sessionStorage.setItem('cc.greeted', '1'); } catch { /* privat */ }
    greetingText = nextGreeting({ name: s.userName, formal: lang() === 'de' && s.addressForm !== 'du', back: !!back });
    $('#carvis-greeting').textContent = greetingText;
    store.update((x) => (x.lastVisit = Date.now()));
    if (greeted || !s.greetOnOpen || !s.voiceOutput || !voice.ttsSupported || mode !== 'carvis') return;
  }
  greetingPending = false;
  speak(greetingText, { onBlocked: showVoiceGate });
}

function showVoiceGate() {
  $('#voice-gate').hidden = false;
  greetingPending = true;
}
function hideVoiceGate() { $('#voice-gate').hidden = true; }

// Erste Interaktion irgendwo: blockierte Begrüßung nachholen
document.addEventListener('pointerdown', (e) => {
  if (greetingPending && !e.target.closest('#voice-gate')) {
    voice.unlock();
    hideVoiceGate();
    greetingPending = false;
    setTimeout(() => greet(true), 60);
  }
}, { capture: true });

// Klick auf den Kern unterbricht die Sprachausgabe
$('#core').addEventListener('click', () => { if (coreState === 'speaking') { voice.cancelSpeak(); setCore('idle'); } });

// Automatische Updateprüfung (nur wenn eingeschaltet, höchstens einmal pro Tag, nur Hinweis – installiert wird nie automatisch)
setTimeout(async () => {
  const s = store.get().settings;
  if (!s.autoUpdateCheck || Date.now() - (s.lastUpdateCheck || 0) < 86400000 || !navigator.onLine) return;
  try {
    const { checkUpdate } = await import('./update.js');
    const r = await checkUpdate();
    actions.setSettings({ lastUpdateCheck: Date.now() });
    if (r.state === 'available') toast(t('toast.updateAvail', { v: displayVersion(r.latest) }), 'info');
  } catch (e) { health.report('update-error', { cause: `Automatische Updateprüfung fehlgeschlagen: ${e.message}`, silent: true }); }
}, 4000);
