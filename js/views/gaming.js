// Gaming-Center (v1.3 MASTER UPGRADE, D-066). Nur echte Werte: Messungen kommen vom Desktop-Agenten (Windows-App) bzw.
// aus dem Browser (Reaktionszeit). Nichts wird automatisch geändert: Das Gaming-Profil läuft über den bestehenden Ablauf
// im Leistungs-Center (Vorschau → Freigabe → Ausführung → Messung → Rückgängig). Keine FPS-Versprechen.
import { esc } from '../util.js';
import { icon } from '../ui.js';
import { t as tr } from '../i18n.js';
import { agentClient } from '../agent-client.js';
import { NET_TARGETS } from './perf.js';

const S = { p: null, games: null, net: null, busy: '', err: '', lag: null };
const GB = (b) => (b / 1073741824).toFixed(1);
const SECTIONS = ['overview', 'games', 'load', 'profile', 'background', 'network', 'graphics', 'fps'];

/** Reaktionszeit der Oberfläche im Browser messen (echte Messung: Verzögerung geplanter Zeitgeber, 40 Proben). */
async function measureLag() {
  const v = [];
  for (let i = 0; i < 40; i++) { const t0 = performance.now(); await new Promise((r) => setTimeout(r, 25)); v.push(Math.max(0, performance.now() - t0 - 25)); }
  v.sort((a, b) => a - b);
  return { median: +v[20].toFixed(1), p95: +v[37].toFixed(1) };
}

function tips() {
  const out = [];
  const p = S.p;
  if (p) {
    const usedPct = p.memory?.total ? Math.round(100 * (1 - p.memory.available / p.memory.total)) : null;
    if (usedPct !== null && usedPct > 80) out.push(tr('gm.tip.ram', { n: usedPct }));
    if (p.power && !/hoch|high|leistung|performance|ultimat/i.test(p.power)) out.push(tr('gm.tip.power', { p: p.power }));
    if (p.cpu?.percent > 70) out.push(tr('gm.tip.cpu', { n: Math.round(p.cpu.percent) }));
    if ((p.autostart || []).length > 15) out.push(tr('gm.tip.autostart', { n: p.autostart.length }));
  }
  if (S.net?.some((r) => (r.loss || 0) > 0 || (r.jitterMs || 0) > 15)) out.push(tr('gm.tip.net'));
  if (S.lag && S.lag.p95 > 50) out.push(tr('gm.tip.lag', { n: S.lag.p95 }));
  return out;
}

function sec(id, ic, body, head = '') {
  return `<section class="card glass${['games', 'background', 'network'].includes(id) ? ' span-2' : ''}" data-sec="${id}"><header class="card-head"><h2>${icon(ic)} ${esc(tr(`gm.s.${id}`))}</h2>${head}</header>${body}</section>`;
}

export default {
  id: 'gaming',
  get title() { return tr('gm.title'); },
  icon: 'sparkle',
  render() {
    const p = S.p;
    const ag = agentClient.connected;
    const off = `<p class="muted small">${esc(tr('gm.needAgent'))}</p>`;
    const memPct = p?.memory?.total ? Math.round(100 * (1 - p.memory.available / p.memory.total)) : null;
    const tipList = tips();
    return `<div class="page gaming-page">
      <nav class="crumbs small"><a href="#/more">${esc(tr('mr.title'))}</a> › <span>${esc(tr('gm.title'))}</span></nav>
      <header class="page-head"><div><h1>${icon('sparkle')} ${esc(tr('gm.title'))}</h1><p class="muted">${esc(tr('gm.intro'))}</p></div>
        <button class="btn btn-primary" data-act="gm-measure" ${!ag || S.busy ? 'disabled' : ''}>${esc(S.busy === 'perf' ? tr('pf.measuring') : tr('gm.measure'))}</button></header>
      ${ag ? '' : `<div class="notice notice-warn" data-gm-noagent>${esc(tr('gm.noAgent'))}</div>`}
      ${S.err ? `<div class="notice notice-warn">${esc(S.err)}</div>` : ''}
      <div class="more-sub gm-index">${SECTIONS.map((id) => `<a class="more-subitem" href="#/gaming/${id}"><b>${esc(tr(`gm.s.${id}`))}</b>${icon('chevronR')}</a>`).join('')}</div>
      <div class="grid">
        ${sec('overview', 'dashboard', `<ul class="status-list">
          <li><span class="led led-${ag ? 'ok' : 'warn'}"></span><span class="k">${esc(tr('mr.s.agent'))}</span><span class="v">${esc(ag ? tr('mr.s.agentOn') : tr('mr.s.agentOff'))}</span></li>
          <li><span class="led led-idle"></span><span class="k">${esc(tr('gm.games'))}</span><span class="v">${S.games ? S.games.games.length : '–'}</span></li>
          <li><span class="led led-idle"></span><span class="k">${esc(tr('gm.power'))}</span><span class="v">${esc(p?.power || '–')}</span></li>
          <li><span class="led led-idle"></span><span class="k">${esc(tr('gm.lag'))}</span><span class="v">${S.lag ? `${S.lag.median} / ${S.lag.p95} ms` : '–'}</span></li></ul>
          <button class="btn btn-sm" data-act="gm-lag" ${S.busy ? 'disabled' : ''}>${esc(S.busy === 'lag' ? tr('pf.measuring') : tr('gm.lagBtn'))}</button>
          <p class="muted small">${esc(tr('gm.lagHint'))}</p>`)}
        ${sec('games', 'cube', S.games
          ? (S.games.games.length
            ? `<ul class="status-list gm-games">${S.games.games.slice(0, 60).map((g) => `<li><span class="led led-idle"></span><span class="k">${esc(g.name)}</span><span class="v">${esc(g.store)}${g.bytes ? ` · ${GB(g.bytes)} GB` : ''}</span></li>`).join('')}</ul>`
            : `<p class="muted small">${esc(tr('gm.noGames'))}</p>`) + `<p class="muted small">${esc(tr('gm.gamesNote'))}</p>`
          : (ag ? `<p class="muted small">${esc(tr('gm.gamesHint'))}</p>` : off),
          `<button class="btn" data-act="gm-games" ${!ag || S.busy ? 'disabled' : ''}>${esc(S.busy === 'games' ? tr('pf.measuring') : tr('gm.findGames'))}</button>`)}
        ${sec('load', 'chart', p ? `<ul class="status-list">
          <li><span class="led led-idle"></span><span class="k">CPU</span><span class="v">${p.cpu?.percent != null ? `${Math.round(p.cpu.percent)} %` : '–'}</span></li>
          <li><span class="led led-${memPct > 85 ? 'warn' : 'idle'}"></span><span class="k">RAM</span><span class="v">${memPct != null ? `${memPct} % · ${GB(p.memory.total - p.memory.available)} / ${GB(p.memory.total)} GB` : '–'}</span></li>
          <li><span class="led led-idle"></span><span class="k">GPU</span><span class="v">${p.gpu?.util != null ? `${Math.round(p.gpu.util)} %${p.gpu.memTotalMB ? ` · VRAM ${Math.round(p.gpu.memUsedMB)} / ${Math.round(p.gpu.memTotalMB)} MB` : ''}` : esc(tr('gm.gpuNoLoad'))}</span></li>
          <li><span class="led led-idle"></span><span class="k">${esc(tr('gm.temp'))}</span><span class="v">${p.gpu?.tempC != null ? `GPU ${Math.round(p.gpu.tempC)} °C` : (p.temps || []).length ? esc(p.temps.slice(0, 2).map((x) => `${x.name} ${x.c} °C`).join(' · ')) : esc(tr('gm.noTemp'))}</span></li></ul>` : off)}
        ${sec('profile', 'bolt', `<p class="small">${esc(tr('gm.profileText'))}</p><ol class="small gm-steps">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<li>${esc(tr(`gm.step${n}`))}</li>`).join('')}</ol>
          <a class="btn ${ag ? 'btn-primary' : ''}" href="#/perf/gaming" ${ag ? '' : 'aria-disabled="true"'}>${esc(tr('gm.openProfile'))}</a>`)}
        ${sec('background', 'layers', p ? `<p class="muted small">${esc(tr('gm.bgHint'))}</p><ul class="status-list">${(p.processes || []).map((x) => `<li><span class="led led-idle"></span><span class="k">${esc(x.name)}</span><span class="v">${(x.bytes / 1048576).toFixed(0)} MB</span></li>`).join('') || `<li class="muted">${esc(tr('pf.unreadable'))}</li>`}</ul>
          <p class="small">${esc(tr('gm.autostartN', { n: (p.autostart || []).length }))} · <a href="#/perf/autostart">${esc(tr('gm.toAutostart'))}</a></p>` : off)}
        ${sec('network', 'globe', S.net ? `<ul class="status-list">${S.net.map((r) => `<li><span class="led led-${(r.loss || 0) > 0 ? 'danger' : (r.jitterMs || 0) > 15 ? 'warn' : 'ok'}"></span><span class="k">${esc(r.host)}</span><span class="v">${r.medianMs ?? '–'} ms · Jitter ${r.jitterMs ?? '–'} ms · ${esc(tr('gm.loss'))} ${r.loss ?? '–'} %</span></li>`).join('')}</ul>` : (ag ? `<p class="muted small">${esc(tr('gm.netHint'))}</p>` : off),
          `<button class="btn" data-act="gm-net" ${!ag || S.busy ? 'disabled' : ''}>${esc(S.busy === 'net' ? tr('pf.measuring') : tr('pf.netTest'))}</button>`)}
        ${sec('graphics', 'monitor', p ? `<ul class="status-list"><li><span class="led led-idle"></span><span class="k">${esc(tr('gm.gpu'))}</span><span class="v">${esc(p.gpu?.name || tr('gm.gpuUnknown'))}</span></li></ul><p class="muted small">${esc(tr('gm.gfxHint'))}</p>` : off)}
        ${sec('fps', 'chart', `<p class="small">${esc(tr('gm.fpsText'))}</p>`)}
        <section class="card glass span-2" data-sec="tips"><header class="card-head"><h2>${icon('sparkle')} ${esc(tr('mr.tips'))}</h2></header>
          ${tipList.length ? `<ul class="plain">${tipList.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="muted small">${esc(p || S.net || S.lag ? tr('gm.noTips') : tr('gm.measureFirst'))}</p>`}</section>
      </div></div>`;
  },
  async onAct(act, el, ctx) {
    const run = async (kind, fn) => { S.busy = kind; S.err = ''; ctx.rerender(); try { await fn(); } catch (e) { S.err = e.message; } S.busy = ''; ctx.rerender(); };
    if (act === 'gm-measure') return run('perf', async () => { S.p = await agentClient.perf(); });
    if (act === 'gm-games') return run('games', async () => { S.games = await agentClient.games(); });
    if (act === 'gm-net') return run('net', async () => { const r = await agentClient.net(NET_TARGETS); S.net = Array.isArray(r) ? r : r.results; });
    if (act === 'gm-lag') return run('lag', async () => { S.lag = await measureLag(); });
  },
};
