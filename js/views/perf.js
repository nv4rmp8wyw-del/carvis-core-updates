// PC-Center: echte Messwerte vom lokalen Desktop-Agenten (nur lesen). Vorschläge ändern nichts am System.
import { VERSION } from '../version.js';
import { esc } from '../util.js';
import { icon, toast, confirmDialog } from '../ui.js';
import { actions, store } from '../store.js';
import { agentClient, agentState } from '../agent-client.js';
import { t, tn, langInfo } from '../i18n.js';

const S = { p: null, net: null, err: '', busy: '', opt: null, optJob: null, before: null, jobs: null, jobsLoaded: false };
// Änderungsverlauf (v1.3): Abläufe des Agenten inkl. Rückgängig – überlebt dank Journal auch einen Neustart des Agenten
const loadJobs = async (ctx) => { try { S.jobs = (await agentClient.ultJobs()).jobs || []; } catch { S.jobs = null; } if (ctx) ctx.rerender(); };
const when = (ms) => (ms ? new Date(ms).toLocaleString(langInfo().speech || undefined) : '–');
const GB = (b) => (b / 1073741824).toFixed(1);
const NA = () => t('pf.na');
const stx = (x) => { const k = `au.st.${x}`; const v = t(k); return v === k ? x : v; };
export const NET_TARGETS = ['1.1.1.1:443', 'github.com:443', 'example.com:443'];

/** Regelbasierte Hinweise aus echten Messwerten. Keine Versprechen, keine Änderungen. */
export function findings(p, net) {
  const out = [];
  if (p) {
    const used = p.memory ? 1 - p.memory.available / p.memory.total : null;
    if (p.cpu != null && p.cpu > 85) out.push(['warn', t('pf.f.cpu', { n: Math.round(p.cpu) })]);
    if (used != null && used > 0.85) out.push(['warn', t('pf.f.ram', { n: Math.round(used * 100) })]);
    for (const d of p.disks || []) {
      const free = d.free / d.total;
      if (free < 0.1) out.push(['warn', t('pf.f.disk', { d: d.path, n: (free * 100).toFixed(0), gb: GB(d.free) })]);
    }
    if ((p.autostart || []).length > 10) out.push(['info', t('pf.f.autostart', { n: p.autostart.length })]);
    if (p.power && /spar|saver/i.test(p.power)) out.push(['info', t('pf.f.power', { p: p.power })]);
    for (const x of p.temps || []) if (x.c > 85) out.push(['warn', t('pf.f.temp', { s: x.name, c: x.c })]);
    if (p.gpu?.tempC > 85) out.push(['warn', `GPU ${p.gpu.tempC} °C.`]);
    if (p.wifi && p.wifi.signalPct < 40) out.push(['warn', t('pf.f.wifi', { n: p.wifi.signalPct })]);
  }
  for (const r of net || []) {
    if (r.loss >= 25) out.push(['warn', t('pf.f.loss', { h: r.host, n: r.loss })]);
    if (r.dnsMs > 200) out.push(['info', t('pf.f.dns', { h: r.host, n: r.dnsMs })]);
    if (r.jitterMs > 50) out.push(['info', t('pf.f.jitter', { h: r.host, n: r.jitterMs })]);
  }
  if (!out.length && (p || net)) out.push(['ok', t('pf.f.ok')]);
  return out;
}

function tile(label, value, note = '') { return `<div class="tile"><span class="muted small">${esc(label)}</span><b style="font-size:1.4rem;display:block">${value}</b><span class="muted small">${note}</span></div>`; }

// ---------- Optimierungsprofile (4.0): jede Maßnahme mit Zustand, Wirkung, Nachteilen, Rechten, Rückweg; abwählbar ----------
// Nur Maßnahmen, die der Agent wirklich kann (power_plan, temp_quarantine, autostart_disable). Keine erfundenen FPS-Gewinne.
function measure(id, step) {
  const g = (f) => t(`pf.m.${id}.${f}`);
  return { step, get title() { return g('title'); }, get target() { return g('target'); }, get effect() { return g('effect'); }, get risk() { return g('risk'); }, get rights() { return g('rights'); }, get restart() { return g('restart'); }, get undo() { return g('undo'); } };
}
export const MEASURES = {
  power_high: measure('power_high', { op: 'power_plan', plan: 'high' }),
  power_balanced: measure('power_balanced', { op: 'power_plan', plan: 'balanced' }),
  temp: measure('temp', { op: 'temp_quarantine', days: 7 }),
};
export const OPT_PROFILES = [
  { id: 'balanced', get label() { return t('pf.pr.balanced'); }, items: ['power_balanced', 'temp'], get note() { return t('pf.pr.balancedN'); } },
  { id: 'performance', get label() { return t('pf.pr.performance'); }, items: ['power_high', 'temp'], get note() { return t('pf.pr.performanceN'); } },
  { id: 'gaming', get label() { return t('pf.pr.gaming'); }, items: ['power_high'], get note() { return t('pf.pr.gamingN'); } },
  { id: 'custom', get label() { return t('pf.pr.custom'); }, items: [], get note() { return t('pf.pr.customN'); } },
];
const currentOf = (key, p) => (key.startsWith('power') ? (p?.power || t('pf.measureFirst')) : key === 'temp' ? t('pf.tempUnchecked') : '–');

function profilePanel(st) {
  const pr = S.profile;
  if (!pr) return '';
  const all = [...Object.keys(MEASURES), ...((S.p?.autostart || []).slice(0, 12).map((n) => `auto:${n}`))];
  const meta = (k) => (k.startsWith('auto:') ? { title: t('pf.m.auto.title', { n: k.slice(5) }), target: t('pf.m.auto.target'), effect: t('pf.m.auto.effect'), risk: t('pf.m.auto.risk'), rights: t('pf.m.auto.rights'), restart: t('pf.m.auto.restart'), undo: t('pf.m.auto.undo') } : MEASURES[k]);
  return `<section class="card glass" data-opt-profile="${pr.id}" data-sec="${pr.id}"><header class="card-head"><h2>${icon('bolt')} ${esc(t('pf.profile', { n: OPT_PROFILES.find((x) => x.id === pr.id).label }))}</h2><button class="btn btn-sm btn-ghost" data-act="profile-close">${esc(t('common.close'))}</button></header>
    <p class="muted small">${esc(t('pf.uncheckHint'))}</p>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th></th>${['measure', 'current', 'recommended', 'effect', 'risk', 'rights', 'restart', 'undo'].map((k) => `<th>${esc(t(`pf.col.${k}`))}</th>`).join('')}</tr></thead><tbody>
      ${all.map((k) => { const m = meta(k); return `<tr data-measure="${esc(k)}"><td><input type="checkbox" data-measure-check="${esc(k)}" ${pr.items.includes(k) ? 'checked' : ''} aria-label="${esc(t('pf.select', { n: m.title }))}"></td><td><b>${esc(m.title)}</b></td><td>${esc(currentOf(k, S.p))}</td><td>${esc(m.target)}</td><td class="small">${esc(m.effect)}</td><td class="small">${esc(m.risk)}</td><td class="small">${esc(m.rights)}</td><td class="small">${esc(m.restart)}</td><td class="small">${esc(m.undo)}</td></tr>`; }).join('')}
    </tbody></table></div>
    ${pr.items.filter((k) => k.startsWith('power')).length > 1 ? `<div class="notice notice-warn">${esc(t('pf.onePower'))}</div>` : ''}
    <div class="row-actions" style="margin-top:12px"><button class="btn btn-primary" data-act="profile-prepare" ${!agentClient.connected || S.busy || !pr.items.length || pr.items.filter((k) => k.startsWith('power')).length > 1 ? 'disabled' : ''}>${esc(tn('pf.prepare', pr.items.length))}</button></div>
  </section>`;
}

export default {
  id: 'perf',
  onChange(el, ctx) {
    const k = el.dataset.measureCheck;
    if (k && S.profile) {
      const set = new Set(S.profile.items);
      if (el.checked) set.add(k); else set.delete(k);
      S.profile.items = [...set];
      if (S.profile.id !== 'custom' && JSON.stringify([...set].sort()) !== JSON.stringify([...(OPT_PROFILES.find((q) => q.id === S.profile.id).items)].sort())) S.profile.changed = true;
      ctx.rerender();
    }
  },
  get title() { return t('nav.analysis'); },
  icon: 'dashboard',
  render(st, ctx) {
    // Aufruf aus dem Gaming-Center (#/perf/gaming): Gaming-Profil vorauswählen – ändert noch nichts (Vorschau + Freigabe folgen)
    if (ctx?.sub === 'gaming' && !S.profile && agentClient.connected) { const x = OPT_PROFILES.find((q) => q.id === 'gaming'); S.profile = { id: x.id, items: [...x.items] }; }
    const p = S.p;
    const base = st.settings.netBaseline;
    const netTable = (rows) => `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(t('pf.n.target'))}</th><th>DNS</th><th>${esc(t('pf.n.median'))}</th><th>${esc(t('pf.n.jitter'))}</th><th>${esc(t('pf.n.loss'))}</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.host)}</td><td>${r.dnsMs ?? '–'} ms</td><td>${r.medianMs ?? '–'} ms</td><td>${r.jitterMs ?? '–'} ms</td><td>${r.loss} %</td></tr>`).join('')}</tbody></table></div>`;
    const fl = findings(p, S.net);
    if (agentClient.connected && !S.jobsLoaded) { S.jobsLoaded = true; loadJobs(ctx); }
    const hist = (S.jobs || []).slice().reverse();
    return `<div class="page"><header class="page-head"><div><h1>${esc(t('pf.title'))}</h1>
      <p class="muted">${esc(t('pf.intro'))}</p></div>
      <button class="btn btn-primary" data-act="perf-run" ${!agentClient.connected || S.busy ? 'disabled' : ''}>${esc(S.busy === 'perf' ? t('pf.measuring') : t('pf.measure'))}</button></header>
      ${agentClient.connected ? '' : `<div class="notice notice-warn">${esc(t('pf.noAgent'))}</div>`}
      <section class="card glass opt-hero" data-opt-hero>
        <div><h2>${esc(t('pf.pickProfile'))}</h2><p class="muted small">${esc(t('pf.pickHint'))}</p></div>
        <div class="opt-hero-actions">${OPT_PROFILES.map((x) => `<button class="btn ${S.profile?.id === x.id ? 'btn-primary' : ''}" data-act="profile-pick" data-id="${x.id}" title="${esc(x.note)}" ${!agentClient.connected || S.busy ? 'disabled' : ''}>${esc(x.label)}</button>`).join('')}</div>
      </section>
      ${profilePanel(st)}
      ${S.err ? `<div class="notice notice-warn" data-perf-error>${esc(S.err)}</div>` : ''}
      <div class="grid">
        <section class="card glass span-2" data-sec="system"><header class="card-head"><h2>${icon('core')} ${esc(t('pf.system'))}</h2>${p ? `<span class="tag">${esc(p.platform)}</span>` : ''}</header>
          ${p ? `<div class="chips" style="gap:12px;flex-wrap:wrap" data-perf-tiles>
            ${tile('CPU', p.cpu != null ? Math.round(p.cpu) + ' %' : NA(), t('pf.cores', { n: p.cores }))}
            ${tile('RAM', p.memory ? Math.round((1 - p.memory.available / p.memory.total) * 100) + ' %' : NA(), p.memory ? t('pf.ofGB', { a: GB(p.memory.total - p.memory.available), b: GB(p.memory.total) }) : '')}
            ${tile('GPU', p.gpu ? (p.gpu.util != null ? p.gpu.util + ' %' : esc(p.gpu.name)) : NA(), p.gpu ? esc(p.gpu.name) : esc(t('mo.noNvidia')))}
            ${tile(t('pf.power'), p.power ? esc(p.power) : NA(), '')}
            ${tile(t('pf.temp'), p.temps?.length ? Math.max(...p.temps.map((x) => x.c)) + ' °C' : NA(), esc(p.temps?.length ? t('pf.hottest') : t('pf.noSensors')))}</div>` : `<p class="empty">${esc(t('pf.notMeasured'))}</p>`}
          <p class="muted small">${esc(t('pf.naHint', { na: NA() }))}</p></section>
        <section class="card glass" data-sec="disk"><header class="card-head"><h2>${icon('dashboard')} ${esc(t('mo.disk'))}</h2></header>
          ${p ? `<ul class="status-list">${(p.disks || []).map((d) => `<li><span class="led led-${d.free / d.total < 0.1 ? 'danger' : 'ok'}"></span><span class="k">${esc(d.path)}</span><span class="v">${esc(t('pf.diskFree', { a: GB(d.free), b: GB(d.total) }))}</span></li>`).join('')}</ul>` : '<p class="empty">–</p>'}</section>
        <section class="card glass" data-sec="procs"><header class="card-head"><h2>${icon('bolt')} ${esc(t('pf.procs'))}</h2></header>
          ${p ? `<ul class="status-list">${(p.processes || []).map((x) => `<li><span class="led led-idle"></span><span class="k">${esc(x.name)}</span><span class="v">${(x.bytes / 1048576).toFixed(0)} MB</span></li>`).join('') || `<li class="muted">${esc(t('pf.unreadable'))}</li>`}</ul>` : '<p class="empty">–</p>'}</section>
        <section class="card glass" data-sec="autostart"><header class="card-head"><h2>${icon('plug')} Autostart</h2></header>
          ${p ? `<p class="small">${esc(t('pf.entries', { n: (p.autostart || []).length }))}</p><p class="muted small">${esc((p.autostart || []).slice(0, 25).join(', ') || t('pf.noneFound'))}</p>` : '<p class="empty">–</p>'}</section>
        <section class="card glass span-2" data-sec="net"><header class="card-head"><h2>${icon('plug')} ${esc(t('pf.network'))}</h2><button class="btn" data-act="net-run" ${!agentClient.connected || S.busy ? 'disabled' : ''}>${esc(S.busy === 'net' ? t('mo.testing') : t('pf.netTest'))}</button></header>
          ${p?.wifi ? `<p class="small">${esc(t('pf.wifi', { n: p.wifi.signalPct }))}${p.wifi.ssid ? ' · ' + esc(p.wifi.ssid) : ''}</p>` : ''}
          ${p?.adapters?.length ? `<p class="muted small">${esc(t('pf.adapters', { a: p.adapters.join(', ') }))}</p>` : ''}
          ${S.net ? netTable(S.net) : `<p class="empty">${esc(t('pf.notTested'))}</p>`}
          ${base ? `<h3 class="small">${esc(t('pf.compare', { d: new Date(base.ts).toLocaleString(langInfo().speech) }))}</h3>${netTable(base.rows)}${S.net ? `<p class="small" data-net-compare>${S.net.map((r) => { const b = base.rows.find((x) => x.host === r.host); if (!b || r.medianMs == null || b.medianMs == null) return ''; const d = r.medianMs - b.medianMs; return `${esc(r.host)}: ${d > 0 ? '+' : ''}${d.toFixed(1)} ms`; }).filter(Boolean).join(' · ')}</p>` : ''}` : ''}
          <div style="display:flex;gap:8px;margin-top:10px"><button class="btn" data-act="net-save" ${S.net ? '' : 'disabled'}>${esc(t('pf.saveBase'))}</button></div>
          <p class="muted small">${esc(t('pf.netHint'))}</p></section>
        <section class="card glass span-2" data-opt-card data-sec="opt"><header class="card-head"><h2>${icon('bolt')} ${esc(t('pf.single'))}</h2></header>
          <p class="muted small">${esc(t('pf.singleHint'))}</p>
          <div class="chips" style="gap:8px;flex-wrap:wrap">
            <button class="btn" data-act="opt-temp" ${!agentClient.connected || S.busy ? 'disabled' : ''}>${esc(t('pf.m.temp.title'))}</button>
                        <button class="btn" data-act="opt-balanced" ${!agentClient.connected || S.busy ? 'disabled' : ''}>${esc(t('pf.m.power_balanced.title'))}</button>
          </div>
          ${(p?.autostart || []).length ? `<p class="small" style="margin-top:10px">${esc(t('pf.autoOff'))}</p><div class="chips" style="gap:6px;flex-wrap:wrap">${p.autostart.slice(0, 25).map((n) => `<button class="btn btn-sm" data-act="opt-auto" data-name="${esc(n)}" ${!agentClient.connected || S.busy ? 'disabled' : ''}>${esc(n)}</button>`).join('')}</div>` : ''}
          ${S.opt ? `<div class="notice" data-opt-preview><b>${esc(t('pf.preview'))}</b><ul>${S.opt.preview.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
            <button class="btn btn-primary" data-act="opt-go">${esc(t('pf.go'))}</button> <button class="btn" data-act="opt-cancel">${esc(t('common.cancel'))}</button></div>` : ''}
          ${S.optJob ? `<div class="notice" data-opt-result><b>${esc(t('pf.result', { s: stx(S.optJob.status) }))}</b><ul>${S.optJob.steps.map((x) => `<li>${esc(x.preview)} → ${esc(stx(x.status))}${x.result ? ': ' + esc(x.result) : ''}${x.error ? ' – ' + esc(x.error) : ''}</li>`).join('')}</ul>
            ${S.before ? `<p class="small muted">${esc(t('pf.before', { cpu: S.before.cpu != null ? Math.round(S.before.cpu) + ' %' : NA(), ram: S.before.memory ? Math.round((1 - S.before.memory.available / S.before.memory.total) * 100) + ' %' : NA(), p: S.before.power || NA() }))}</p>` : ''}
            <button class="btn" data-act="opt-undo" ${S.optJob.undone ? 'disabled' : ''}>${esc(S.optJob.undone ? t('pf.undone') : t('pf.undo'))}</button></div>` : ''}
        </section>
        <section class="card glass span-2" data-sec="history" data-hist><header class="card-head"><h2>${icon('history')} ${esc(t('pf.hist.title'))}</h2>
            <button class="btn btn-sm btn-ghost" data-act="hist-load" ${!agentClient.connected ? 'disabled' : ''}>${esc(t('pf.hist.reload'))}</button></header>
          <p class="muted small">${esc(t('pf.hist.hint'))}</p>
          ${!agentClient.connected ? `<p class="empty">${esc(t('mr.tip.agent'))}</p>` : hist.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(t('pf.hist.when'))}</th><th>${esc(t('pf.hist.what'))}</th><th>${esc(t('pf.hist.status'))}</th><th></th></tr></thead><tbody>
            ${hist.map((j) => `<tr data-job="${esc(j.id)}"><td class="small">${esc(when(j.finished || j.created))}</td><td>${esc(j.title)}${j.restored ? ` <span class="tag">${esc(t('pf.hist.restored'))}</span>` : ''}</td><td class="small">${esc(j.undone ? t('pf.undone') : stx(j.status))}</td>
              <td>${j.undoable ? `<button class="btn btn-sm" data-act="hist-undo" data-id="${esc(j.id)}">${esc(t('pf.undo'))}</button>` : `<span class="muted small">${esc(j.undone ? '' : t('pf.hist.noUndo'))}</span>`}</td></tr>`).join('')}
          </tbody></table></div>` : `<p class="empty">${esc(t('pf.hist.empty'))}</p>`}
        </section>
        <section class="card glass span-2" data-sec="findings"><header class="card-head"><h2>${icon('task')} ${esc(t('pf.findings'))}</h2></header>
          ${fl.length ? `<ul class="status-list" data-findings>${fl.map(([t, x]) => `<li><span class="led led-${t === 'warn' ? 'warn' : t === 'ok' ? 'ok' : 'idle'}"></span><span class="k" style="white-space:normal">${esc(x)}</span></li>`).join('')}</ul>` : `<p class="empty">${esc(t('pf.measureFirstCap'))}</p>`}
          <p class="muted small">${esc(t('pf.notImpl'))}</p></section>
      </div></div>`;
  },
  async onAct(act, el, ctx) {
    try {
      if (act === 'perf-run') { S.busy = 'perf'; S.err = ''; ctx.rerender(); S.p = await agentClient.perf(); }
      if (act === 'net-run') { S.busy = 'net'; S.err = ''; ctx.rerender(); const r = await agentClient.net(NET_TARGETS); S.net = Array.isArray(r) ? r : r.results; }
      if (act === 'profile-pick') { const x = OPT_PROFILES.find((q) => q.id === el.dataset.id); S.profile = { id: x.id, items: [...x.items] }; if (!S.p && agentClient.connected) { S.busy = 'perf'; ctx.rerender(); S.p = await agentClient.perf(); } }
      if (act === 'profile-close') S.profile = null;
      if (act === 'profile-prepare' && S.profile) {
        S.busy = 'opt'; S.err = ''; S.optJob = null; ctx.rerender();
        const steps = S.profile.items.map((k) => (k.startsWith('auto:') ? { op: 'autostart_disable', name: k.slice(5) } : MEASURES[k].step));
        const r = await agentClient.ultPlan(`Profil ${S.profile.id}`, steps);
        S.opt = { id: r.id, preview: (r.steps || []).map((x) => x.preview) };
      }
      if (act.startsWith('opt-') && !['opt-go', 'opt-cancel', 'opt-undo'].includes(act)) {
        S.busy = 'opt'; S.err = ''; S.optJob = null; ctx.rerender();
        const steps = act === 'opt-pc' ? [{ op: 'temp_quarantine', days: 7 }, { op: 'power_plan', plan: 'balanced' }]
          : act === 'opt-temp' ? [{ op: 'temp_quarantine', days: 7 }]
          : act === 'opt-gaming' ? [{ op: 'power_plan', plan: 'high' }]
          : act === 'opt-balanced' ? [{ op: 'power_plan', plan: 'balanced' }]
          : [{ op: 'autostart_disable', name: el.dataset.name }];
        const r = await agentClient.ultPlan('Optimierung', steps);
        S.opt = { id: r.id, preview: (r.steps || []).map((x) => x.preview) };
      }
      if (act === 'opt-cancel') S.opt = null;
      if (act === 'opt-go' && S.opt) {
        S.busy = 'opt'; ctx.rerender(); S.before = S.p;
        const id = S.opt.id; await agentClient.ultApprove(id); S.opt = null;
        for (let i = 0; i < 120; i++) {
          const j = (await agentClient.ultJob(id)).job; S.optJob = { ...j, planId: id };
          if (j.status !== 'läuft') break;
          await new Promise((r) => setTimeout(r, 500));
        }
      }
      if (act === 'opt-undo' && S.optJob) { await agentClient.ultUndo(S.optJob.planId); S.optJob = { ...S.optJob, undone: true }; toast(t('pf.undoneToast'), 'info'); await loadJobs(); }
      if (act === 'hist-load') await loadJobs();
      if (act === 'hist-undo') {
        const j = (S.jobs || []).find((x) => x.id === el.dataset.id);
        if (j && await confirmDialog(t('pf.hist.confirm', { n: j.title, d: when(j.finished || j.created) }), { ok: t('pf.undo'), danger: false })) {
          const r = await agentClient.ultUndo(j.id);
          toast(r.undone?.length ? r.undone.join('\n') : t('au.nothingUndo'), 'info', 6000);
          if (S.optJob?.planId === j.id) S.optJob = { ...S.optJob, undone: true };
          await loadJobs();
        }
      }
      if (act === 'net-save' && S.net) { actions.setSettings({ netBaseline: { ts: Date.now(), rows: S.net } }); toast(t('pf.saved'), 'info'); }
    } catch (e) { S.err = e.message; }
    S.busy = ''; ctx.rerender();
  },
};
