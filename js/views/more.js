// „Mehr“ (v1.3 MASTER UPGRADE, D-066): Werkzeug-Zentrale. Ein Klick auf eine Kategorie ÖFFNET ihre Detailansicht –
// er ändert nie etwas am System. Aktionen (Optimieren, Löschen, Beenden …) gibt es nur als eigene, beschriftete Knöpfe
// in den Fachansichten, immer mit Vorschau und Bestätigung.
// Detailansicht je Kategorie: Übersicht, aktueller Zustand (nur echte Werte), Unterbereiche (einzeln anklickbar),
// Empfehlungen, letzte Aktivitäten, Wiederherstellung (wo unterstützt).
import { store } from '../store.js';
import { esc } from '../util.js';
import { icon } from '../ui.js';
import { t as tr } from '../i18n.js';
import { agentClient } from '../agent-client.js';
import { health } from '../health.js';
import { displayVersion, VERSION } from '../version.js';

const verified = (st) => st.experts.filter((e) => e.enabled && e.status === 'ok').length;
const yes = (b) => tr(b ? 'mr.yes' : 'mr.no');
const agentLine = () => ({ k: tr('mr.s.agent'), v: agentClient.connected ? tr('mr.s.agentOn') : tr('mr.s.agentOff'), led: agentClient.connected ? 'ok' : 'warn' });

// Kategorien: Unterbereiche verweisen auf vorhandene Ansichten bzw. markierte Abschnitte (#/<ansicht>/<bereich>)
export const CATS = [
  { id: 'pc', icon: 'monitor', items: [['pc.computer', '#/computer'], ['pc.health', '#/health'], ['pc.update', '#/update'], ['pc.versions', '#/versions']],
    status: () => [agentLine(), { k: tr('mr.s.version'), v: displayVersion(VERSION) }, { k: tr('mr.s.platform'), v: navigator.userAgentData?.platform || navigator.platform || '–' }],
    tips: () => (agentClient.connected ? [] : [tr('mr.tip.agent')]), restore: 'mr.r.pc' },
  { id: 'perf', icon: 'chart', items: [['perf.overview', '#/perf'], ['perf.system', '#/perf/system'], ['perf.disk', '#/perf/disk'], ['perf.procs', '#/perf/procs'], ['perf.autostart', '#/perf/autostart'], ['perf.power', '#/perf/opt'], ['perf.net', '#/perf/net'], ['perf.findings', '#/perf/findings']],
    status: () => [agentLine(), { k: tr('mr.s.cores'), v: String(navigator.hardwareConcurrency || '–') }, { k: tr('mr.s.ram'), v: navigator.deviceMemory ? `≥ ${navigator.deviceMemory} GB` : '–' }],
    tips: () => (agentClient.connected ? [tr('mr.tip.measure')] : [tr('mr.tip.agent')]), restore: 'mr.r.perf' },
  { id: 'gaming', icon: 'sparkle', href: '#/gaming' },
  { id: 'net', icon: 'globe', items: [['net.test', '#/perf/net'], ['net.agent', '#/computer'], ['net.privacy', '#/settings/datenschutz']],
    status: () => [{ k: tr('mr.s.online'), v: yes(navigator.onLine), led: navigator.onLine ? 'ok' : 'danger' }, { k: tr('mr.s.conn'), v: navigator.connection?.effectiveType ? navigator.connection.effectiveType.toUpperCase() : '–' }, { k: tr('mr.s.baseline'), v: store.get().settings.netBaseline ? new Date(store.get().settings.netBaseline.ts).toLocaleDateString() : '–' }],
    tips: () => [tr('mr.tip.net')] },
  { id: 'projects', icon: 'project', items: [['files.projects', '#/projects'], ['files.previews', '#/previews'], ['files.memory', '#/memory'], ['ai.chat', '#/chat']],
    status: (st) => [{ k: tr('mr.s.projects'), v: String(st.projects.length) }, { k: tr('mr.s.memory'), v: String(st.memory.length) }],
    tips: () => [], restore: 'mr.r.backup' },
  { id: 'tasks', icon: 'task', items: [['files.tasks', '#/tasks'], ['agents.auto', '#/ucc']],
    status: (st) => [{ k: tr('mr.s.openTasks'), v: String(st.tasks.filter((x) => !x.done).length) }, { k: tr('mr.s.doneTasks'), v: String(st.tasks.filter((x) => x.done).length) }],
    tips: (st) => (st.tasks.some((x) => !x.done && x.priority === 'hoch') ? [tr('mr.tip.urgent')] : []), restore: 'mr.r.backup' },
  { id: 'files', icon: 'doc', items: [['files.docs', '#/documents'], ['files.agent', '#/computer'], ['files.memory', '#/memory']],
    status: (st) => [{ k: tr('mr.s.docs'), v: String((st.documents || []).length) }, agentLine()],
    tips: () => (agentClient.connected ? [] : [tr('mr.tip.agent')]), restore: 'mr.r.backup' },
  { id: 'ai', icon: 'core', items: [['ai.center', '#/models'], ['ai.chat', '#/chat'], ['ai.privacy', '#/settings/datenschutz'], ['ai.settings', '#/settings/ki']],
    status: (st) => [{ k: tr('mr.s.verified'), v: String(verified(st)), led: verified(st) ? 'ok' : 'warn' }, { k: tr('mr.s.setup'), v: String(st.experts.filter((e) => e.enabled).length) }, { k: tr('mr.s.mode'), v: tr(st.settings.modelChoice && st.settings.modelChoice !== 'auto' ? 'mr.s.fixed' : 'mr.s.auto') }],
    tips: (st) => (verified(st) ? [] : [tr('mr.tip.ai')]) },
  { id: 'agents', icon: 'layers', items: [['agents.list', '#/agents'], ['agents.computer', '#/computer']],
    status: () => [agentLine()], tips: () => [tr('mr.tip.consent')], restore: 'mr.r.undo' },
  { id: 'automation', icon: 'bolt', items: [['agents.auto', '#/ucc'], ['auto.history', '#/perf/history'], ['agents.list', '#/agents']],
    status: () => [agentLine()], tips: () => [tr('mr.tip.consent')], restore: 'mr.r.undo' },
  { id: 'security', icon: 'lock', items: [['sec.privacy', '#/settings/datenschutz'], ['sec.models', '#/models'], ['sec.agent', '#/computer'], ['sec.diag', '#/health']],
    status: (st) => [{ k: tr('mr.s.external'), v: String(Object.values(st.consents || {}).filter(Boolean).length) }, { k: tr('mr.s.paid'), v: yes(!!st.settings.allowPaid), led: st.settings.allowPaid ? 'warn' : 'ok' }, { k: tr('mr.s.shareMem'), v: yes(!!st.settings.shareMemoryExternal), led: st.settings.shareMemoryExternal ? 'warn' : 'ok' }],
    tips: (st) => (Object.values(st.consents || {}).some(Boolean) ? [tr('mr.tip.consents')] : []) },
  { id: 'voice', icon: 'speak', items: [['voice.settings', '#/settings/sprache'], ['voice.carvis', '#/carvis']],
    status: (st) => [{ k: tr('mr.s.tts'), v: yes('speechSynthesis' in window) }, { k: tr('mr.s.stt'), v: yes(!!(window.SpeechRecognition || window.webkitSpeechRecognition)) }, { k: tr('mr.s.voiceOut'), v: yes(!!st.settings.voiceOutput) }],
    tips: () => [tr('mr.tip.mic')] },
  { id: 'business', icon: 'columns', items: [['biz.business', '#/business'], ['files.projects', '#/projects']], status: () => [], tips: () => [tr('mr.tip.money')] },
  { id: 'finance', icon: 'chart', items: [['biz.finance', '#/finance']],
    status: (st) => [{ k: tr('mr.s.finItems'), v: String((st.finance?.items || []).length) }], tips: () => [tr('mr.tip.money')] },
  { id: 'diag', icon: 'review', items: [['diag.health', '#/health'], ['diag.update', '#/update'], ['diag.computer', '#/computer']],
    status: () => { const open = health.issues.filter((x) => ['detected', 'consent', 'manual', 'repairing'].includes(x.status)).length; return [{ k: tr('mr.s.issues'), v: String(open), led: open ? 'warn' : 'ok' }, agentLine()]; },
    tips: () => [tr('mr.tip.heal')], restore: 'mr.r.heal' },
  { id: 'tools', icon: 'cube', items: [['tools.design', '#/design'], ['tools.settings', '#/settings'], ['tools.update', '#/update'], ['tools.versions', '#/versions']], status: () => [], tips: () => [] },
];

// Gruppen der Übersicht (Productivity Hybrid): klare Hierarchie statt einer langen Kachelwand
export const GROUPS = [['system', ['pc', 'perf', 'gaming', 'net', 'diag']], ['ai', ['ai', 'agents', 'automation', 'voice']], ['work', ['projects', 'tasks', 'files', 'business', 'finance']], ['safe', ['security', 'tools']]];
const SETTINGS = { ai: '#/settings/ki', voice: '#/settings/sprache', security: '#/settings/datenschutz', net: '#/settings/datenschutz', tools: '#/design' };
const catHref = (c) => c.href || `#/more/${c.id}`;
const title = (c) => tr(`mr.c.${c.id}`);

const card = (st, c) => {
  const s0 = c.status ? c.status(st)[0] : null;
  // Übersicht knapp halten: der Agent-Hinweis steht ausführlich in der Detailansicht
  if (s0 && s0.k === tr('mr.s.agent')) { s0.k = tr('mr.s.agentShort'); s0.v = tr(agentClient.connected ? 'mr.s.on' : 'mr.s.off'); }
  return `<a class="more-card" href="${catHref(c)}" data-cat="${c.id}" data-q="${esc(`${title(c)} ${tr(`mr.d.${c.id}`)} ${(c.items || []).map(([k]) => tr(`mr.i.${k}`)).join(' ')}`.toLowerCase())}">
    <span class="more-ico">${icon(c.icon)}</span><span class="more-txt"><b>${esc(title(c))}</b><span class="muted small more-desc">${esc(tr(`mr.d.${c.id}`))}</span>
    ${s0 ? `<span class="more-sum small"><span class="led led-${s0.led || 'idle'}"></span>${esc(`${s0.k}: ${s0.v}`)}</span>` : ''}</span></a>`;
};
function hub(st) {
  return `<div class="page more-page">
    <header class="page-head"><div><h1>${esc(tr('mr.title'))}</h1><p class="muted">${esc(tr('mr.intro'))}</p></div>
      <label class="more-search">${icon('search')}<input type="search" id="more-q" data-slash placeholder="${esc(tr('mr.search'))}" aria-label="${esc(tr('mr.search'))}" autocomplete="off"><kbd>/</kbd></label></header>
    ${GROUPS.map(([g, ids]) => `<section class="more-group" data-group="${g}"><h2 class="more-gh">${esc(tr(`mr.g.${g}`))}</h2>
      <div class="more-grid">${ids.map((id) => card(st, CATS.find((c) => c.id === id))).join('')}</div></section>`).join('')}
    <p class="muted more-none" hidden>${esc(tr('mr.noMatch'))}</p>
    <p class="muted small more-rule">${icon('lock')} ${esc(tr('mr.rule'))}</p>
  </div>`;
}
// Filter in der Übersicht: nur Anzeige, ändert nichts
function filter(q) {
  const v = q.trim().toLowerCase();
  let any = false;
  document.querySelectorAll('.more-group').forEach((g) => {
    let n = 0;
    g.querySelectorAll('.more-card').forEach((c) => { const hit = !v || c.dataset.q.includes(v); c.hidden = !hit; if (hit) n++; });
    g.hidden = !n; if (n) any = true;
  });
  const none = document.querySelector('.more-none'); if (none) none.hidden = any;
}

function detail(st, c) {
  const status = c.status ? c.status(st) : [];
  const tips = c.tips ? c.tips(st) : [];
  const acts = (st.activity || []).slice(0, 5);
  return `<div class="page more-detail" data-cat="${c.id}">
    <nav class="crumbs small"><a href="#/more">${esc(tr('mr.title'))}</a> › <span>${esc(title(c))}</span></nav>
    <header class="page-head"><div><h1>${icon(c.icon)} ${esc(title(c))}</h1><p class="muted">${esc(tr(`mr.d.${c.id}`))}</p></div></header>
    <div class="grid">
      <section class="card glass" data-sec="state"><header class="card-head"><h2>${esc(tr('mr.state'))}</h2></header>
        ${status.length ? `<ul class="status-list">${status.map((x) => `<li><span class="led led-${x.led || 'idle'}"></span><span class="k">${esc(x.k)}</span><span class="v">${esc(x.v)}</span></li>`).join('')}</ul>` : `<p class="muted small">${esc(tr('mr.noState'))}</p>`}
        <p class="muted small">${esc(tr('mr.realOnly'))}</p></section>
      <section class="card glass span-2" data-sec="areas"><header class="card-head"><h2>${esc(tr('mr.areas'))}</h2></header>
        <div class="more-sub">${(c.items || []).map(([k, href]) => `<a class="more-subitem" href="${href}"><b>${esc(tr(`mr.i.${k}`))}</b>${icon('chevronR')}</a>`).join('')}</div></section>
      <section class="card glass" data-sec="tips"><header class="card-head"><h2>${esc(tr('mr.tips'))}</h2></header>
        ${tips.length ? `<ul class="plain">${tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="muted small">${esc(tr('mr.noTips'))}</p>`}</section>
      <section class="card glass" data-sec="history"><header class="card-head"><h2>${esc(tr('mr.history'))}</h2></header>
        ${acts.length ? `<ul class="status-list">${acts.map((a) => `<li><span class="led led-idle"></span><span class="k">${esc(a.text)}</span><span class="v">${esc(new Date(a.ts).toLocaleString())}</span></li>`).join('')}</ul>` : `<p class="muted small">–</p>`}
        <p class="muted small">${esc(tr('mr.historyAll'))}</p></section>
      <section class="card glass" data-sec="settings"><header class="card-head"><h2>${esc(tr('mr.settings'))}</h2></header>
        <a class="more-subitem" href="${SETTINGS[c.id] || '#/settings'}"><b>${esc(tr('mr.openSettings'))}</b>${icon('chevronR')}</a></section>
      ${c.restore ? `<section class="card glass" data-sec="restore"><header class="card-head"><h2>${esc(tr('mr.restore'))}</h2></header><p class="small">${esc(tr(c.restore))}</p></section>` : ''}
    </div>
  </div>`;
}

export default {
  id: 'more',
  get title() { return tr('mr.title'); },
  icon: 'cube',
  render(st, ctx) {
    const c = CATS.find((x) => x.id === ctx?.sub && !x.href);
    return c ? detail(st, c) : hub(st);
  },
  onInput(el) { if (el.id === 'more-q') filter(el.value); },
};
