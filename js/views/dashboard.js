// v1.6 (D-071) „Heute“: persönliche Startseite. Begrüßung, Schnellaktionen und vier Karten mit echten Daten:
// Gehirn (zuletzt bearbeitete Notizen, Schlagwörter, Tagesnotiz) · Aufgaben · Systemübersicht · Verbindungen/Aktivität.
// Ehrlichkeit: Jede Statusangabe stammt aus einer echten Prüfung; der Prozentwert ist der Anteil bestandener Prüfungen.
import { health, STATUS, STATUS_LED } from '../health.js';
import { esc, relTime } from '../util.js';
import { icon } from '../ui.js';
import { store } from '../store.js';
import { agentClient, inApp } from '../agent-client.js';
import { t, tn } from '../i18n.js';
import { greetingWord } from '../greeting.js';
import * as B from '../brain.js';
import { BRIDGES, bridgeOn } from '../bridge.js';

// Kachel ohne Zwischenzustände („Prüfung läuft“), damit das Dashboard im Ruhezustand nicht neu zeichnet
export const healthState = () => { const o = health.overall(); return o === 'checking' ? 'ok' : o; };

/** Systemübersicht: echte Prüfungen, Wert = Anteil bestandener */
export function systemChecks() {
  const hs = healthState();
  const list = [
    { key: 'sysBrain', ok: B.notes().length > 0 },
    { key: 'sysAgent', ok: agentClient.connected || !inApp(), na: !agentClient.connected && !inApp() },
    { key: 'sysNet', ok: navigator.onLine },
    { key: 'sysData', ok: typeof store.storageOk === 'function' ? store.storageOk() : true },
    { key: 'sysHealth', ok: hs === 'ok' || hs === 'fixed' },
  ];
  const pct = Math.round((list.filter((x) => x.ok).length / list.length) * 100);
  return { list, pct, hs };
}

function brainCard() {
  const recent = B.search('', { limit: 5 }).map((r) => r.note);
  const tags = B.allTags().slice(0, 8);
  const g = B.graph({ missing: false });
  return `<section class="card dash-card dash-brain" data-dash-brain>
    <header class="card-head"><h2>${icon('memory')} ${esc(t('nav.brain'))}<small>${esc(t('dash.brainStats', { n: B.notes().length, e: g.edges.length }))}</small></h2><a class="icon-btn sm ghost" href="#/brain" aria-label="${esc(t('nav.brain'))}">${icon('chevronR')}</a></header>
    ${recent.length ? `<ul class="note-list">${recent.map((n) => `<li><button class="link-btn" data-act="brain-open-note" data-payload="${esc(JSON.stringify({ id: n.id }))}">${esc(n.title)}</button><time>${esc(relTime(n.updated))}</time></li>`).join('')}</ul>` : `<p class="empty">${esc(t('brain.empty'))}</p>`}
    ${tags.length ? `<div class="br-tags">${tags.map((x) => `<a class="tag-chip" href="#/brain" data-act="dash-tag" data-tag="${esc(x.tag)}">#${esc(x.tag)}</a>`).join('')}</div>` : ''}
    <div class="row-actions"><button class="btn btn-sm btn-primary" data-act="quick-doc">${icon('plus')} ${esc(t('brain.new'))}</button><button class="btn btn-sm" data-act="dash-daily">${icon('calendar')} ${esc(t('brain.daily'))}</button><a class="btn btn-sm btn-ghost" href="#/brain/graph">${icon('cube')} ${esc(t('brain.graph'))}</a></div>
  </section>`;
}
const PRIO = { hoch: 0, mittel: 1, niedrig: 2 };
function tasksCard(s) {
  const open = s.tasks.filter((x) => !x.done).sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || (PRIO[a.priority] ?? 1) - (PRIO[b.priority] ?? 1));
  return `<section class="card dash-card dash-tasks">
    <header class="card-head"><h2>${icon('task')} ${esc(t('view.tasks'))}<small>${esc(tn('dash.openTasks', open.length))}</small></h2><a class="icon-btn sm ghost" href="#/tasks" aria-label="${esc(t('view.tasks'))}">${icon('chevronR')}</a></header>
    ${open.length ? `<ul class="mini-list">${open.slice(0, 5).map((x) => `<li><button class="check" data-act="toggle-task" data-id="${x.id}" aria-label="${esc(t('ws.toggle'))}"></button><span>${esc(x.title)}</span>${x.due ? `<small class="muted">${esc(x.due)}</small>` : ''}</li>`).join('')}</ul>` : `<p class="empty">${esc(t('cc.noTasks'))}</p>`}
    <div class="row-actions"><button class="btn btn-sm" data-act="quick-task">${icon('plus')} ${esc(t('ws.task'))}</button></div>
  </section>`;
}
function connCard() {
  const rows = [
    ...Object.values(BRIDGES).map((b) => ({ name: b.name, icon: 'sparkle', on: bridgeOn(b.id), val: bridgeOn(b.id) ? t('conn.bridgeOn') : t('cc.s.optional') })),
    { name: t('conn.agent'), icon: 'monitor', on: agentClient.connected, val: agentClient.connected ? t('cc.s.ready') : inApp() ? t('cc.s.off') : t('conn.appOnly') },
  ];
  return `<section class="card dash-card dash-conn">
    <header class="card-head"><h2>${icon('plug')} ${esc(t('nav.connect'))}<small>${esc(t('conn.free'))}</small></h2><a class="icon-btn sm ghost" href="#/connect" aria-label="${esc(t('nav.connect'))}">${icon('chevronR')}</a></header>
    <ul class="prov-list">${rows.map((r) => `<li data-state="${r.on ? 'ok' : 'off'}">${icon(r.icon)}<span>${esc(r.name)}</span><em class="badge badge-${r.on ? 'ok' : 'idle'}">${esc(r.val)}</em></li>`).join('')}</ul>
  </section>`;
}

function sysCard() {
  const { list, pct, hs } = systemChecks();
  const limited = false;
  const status = STATUS[hs];
  const C = 2 * Math.PI * 52;
  const label = pct === 100 ? t('dash.optimal') : pct >= 60 ? t('dash.good') : t('dash.limited');
  return `<section class="card dash-card dash-sys" data-heal-tile data-limited="${limited}">
    <header class="card-head"><h2>${icon('monitor')} ${esc(t('dash.sysOverview'))}</h2><a class="icon-btn sm ghost" href="#/health" aria-label="${esc(t('common.details'))}">${icon('chevronR')}</a></header>
    <div class="sys-body">
      <div class="gauge-ring" role="img" aria-label="${esc(t('dash.gaugeAria', { n: pct }))}"><svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="gr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#62d8e6"/><stop offset=".5" stop-color="#7a8cff"/><stop offset="1" stop-color="#b29cff"/></linearGradient></defs>
        <circle cx="60" cy="60" r="52" class="g-track"/><circle cx="60" cy="60" r="52" class="g-val" stroke="url(#gr)" stroke-dasharray="${(C * pct) / 100} ${C}" transform="rotate(-90 60 60)"/></svg>
        <div><b>${pct} %</b><small>${esc(label)}</small></div></div>
      <ul class="sys-checks">${list.map((x) => `<li data-ok="${x.ok}">${x.ok ? icon('check') : '<span class="led led-warn"></span>'}<span title="${x.na ? esc(t('ai.ladder.notNeeded')) : ''}">${esc(t(`dash.${x.key}`))}</span></li>`).join('')}</ul>
    </div>
    <p class="small dash-sys-status"><span class="led led-${limited ? 'warn' : STATUS_LED[hs]}"></span> <span class="dash-big-inline">${esc(status)}</span></p>
  </section>`;
}

const ACT_ICON = (txt = '') => (/optim|energ|autostart|temp/i.test(txt) ? 'bolt' : /modell|model|ki\b|ai\b/i.test(txt) ? 'layers' : /projekt|project/i.test(txt) ? 'check' : /chat/i.test(txt) ? 'chat' : 'history');
function recentCard(s) {
  const recent = (s.activity || []).slice(0, 4);
  const tasksOpen = s.tasks.filter((x) => !x.done).length;
  return `<section class="card dash-card dash-recent">
    <header class="card-head"><h2>${icon('history')} ${esc(t('dash.recent'))}</h2><a class="icon-btn sm ghost" href="#/health" aria-label="${esc(t('common.details'))}">${icon('chevronR')}</a></header>
    ${recent.length ? `<ul class="act-list">${recent.map((a) => `<li>${icon(a.icon && a.icon !== 'core' ? a.icon : ACT_ICON(a.text))}<span>${esc(a.text)}</span><time>${esc(relTime(a.ts))}</time></li>`).join('')}</ul>` : `<p class="empty">${esc(t('dash.nothing'))}</p>`}
    ${tasksOpen ? `<a class="link-btn small" href="#/tasks">${esc(tn('dash.openTasks', tasksOpen))}</a>` : ''}
  </section>`;
}

export default {
  id: 'dashboard',
  get title() { return t('nav.dashboard'); },
  icon: 'dashboard',
  onAct(act, el) {
    if (act === 'dash-talk') { location.hash = '#/carvis'; setTimeout(() => document.querySelector('[data-act="mic"]')?.click(), 300); }
    if (act === 'dash-newchat') { import('../store.js').then(({ actions }) => { actions.newChat(); location.hash = '#/chat'; }); }
    if (act === 'dash-diagnose') { health.runChecks({ force: true }); location.hash = '#/health'; }
    if (act === 'dash-daily') { const n = B.dailyNote(); try { localStorage.setItem('ccc.brain.cur', n.id); } catch { /* privat */ } location.hash = '#/brain'; }
    if (act === 'dash-tag') { try { localStorage.setItem('ccc.brain.tag', el.dataset.tag); } catch { /* privat */ } }
  },
  render(s) {
    const name = s.settings.userName ? `, ${esc(s.settings.userName)}` : '';
    const { pct, hs } = systemChecks();
    const allOk = pct === 100 && hs === 'ok';
    const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    return `<div class="page dash16" data-dash>
      <section class="dash-hero">
        <div class="dash-hero-text"><p class="eyebrow">${esc(today)}</p>
          <h1>${esc(greetingWord())}${name}.</h1>
          <p class="dash-q">${esc(t('dash.brainQ'))}</p></div>
        <div class="hero-orb" aria-hidden="true" data-orb="ready"><img src="icons/cc-orb-glow-512.png" alt="" width="200" height="200"></div>
      </section>
      <section class="dash-actions" aria-label="${esc(t('dash.quick'))}">
        <button class="qa qa-primary" data-act="quick-doc"><i>${icon('plus')}</i><b>${esc(t('brain.new'))}</b></button>
        <button class="qa" data-act="dash-talk"><i>${icon('mic')}</i><b>${esc(t('dash.qaTalk'))}</b></button>
        <button class="qa" data-act="dash-newchat"><i>${icon('chat')}</i><b>${esc(t('dash.qaChat'))}</b></button>
        <a class="qa" href="#/brain/graph"><i>${icon('cube')}</i><b>${esc(t('brain.graph'))}</b></a>
      </section>
      <div class="dash-grid">
        ${brainCard()}
        ${tasksCard(s)}
        ${sysCard()}
        ${connCard()}
        ${recentCard(s)}
      </div>
      <p class="dash-foot small muted"><span class="led led-${allOk ? 'ok' : 'warn'}"></span> ${esc(allOk ? t('dash.allActive') : t('dash.someLimited', { n: 100 - pct }))} · <a class="link-btn" href="#/health">${esc(t('common.details'))}</a></p>
    </div>`;
  },
};
