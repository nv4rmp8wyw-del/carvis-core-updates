import { esc, relTime } from '../util.js';
import { icon, confirmDialog, toast, modal } from '../ui.js';
import { agentClient, agentState } from '../agent-client.js';
import { suggestions, requestStop } from '../agents.js';
import { ring } from '../sysmon.js';
import { t } from '../i18n.js';

const S = { sys: null, net: null, files: null, log: null, busy: '', err: '' };
const fmtB = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

async function guarded(ctx, label, fn) {
  S.busy = label; S.err = ''; ctx.rerender();
  try { await fn(); } catch (e) { S.err = e.message; if (e.status === 423) agentState.stopped = true; }
  S.busy = ''; ctx.rerender();
}

const connectCard = () => `<section class="card glass span-2">
  <header class="card-head"><h2>${icon('plug')} ${esc(t('au.k.agent'))}</h2><span class="tag ${agentClient.connected ? 'tag-ok' : 'tag-warn'}">${esc(agentClient.connected ? t('pc.connected') : t('pc.notConnected'))}</span></header>
  ${agentClient.connected ? `<ul class="status-list">
      <li><span class="led led-ok"></span><span class="k">Agent</span><span class="v">${esc(agentState.info.platform)} · ${esc(t('pc.version', { v: agentState.info.version }))}</span></li>
      <li><span class="led led-${agentState.stopped ? 'danger' : 'ok'}"></span><span class="k">${esc(t('mo.status'))}</span><span class="v">${esc(agentState.stopped ? t('pc.stopActive') : t('pc.ready'))}</span></li>
      <li><span class="led led-ok"></span><span class="k">${esc(t('pc.folders'))}</span><span class="v">${esc((agentState.perms?.roots || []).join(', '))}</span></li>
      <li><span class="led led-ok"></span><span class="k">${esc(t('pc.cmd'))}</span><span class="v">${esc(t('pc.cmdNo'))}</span></li></ul>
    <div class="row-actions" style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
      ${agentState.stopped ? `<button class="btn btn-primary" data-act="agent-resume">${esc(t('au.resume'))}</button>` : `<button class="btn btn-danger" data-act="agent-stop">${esc(t('agv.stop'))}</button>`}
      <button class="btn" data-act="agent-disconnect">${esc(t('au.disconnect'))}</button></div>`
    : `<p class="muted small">${t('pc.about')}</p>
      <ol class="small muted" style="padding-left:18px"><li>${esc(t('pc.step1'))} <code>python3 tools/desktop-agent.py</code> (Windows: <code>py tools\\desktop-agent.py</code>)</li>
        <li>${esc(t('pc.step2'))}</li></ol>
      <form class="inline-form" data-form="agent-connect"><input name="url" value="${esc(agentState.url)}" aria-label="${esc(t('au.addr'))}"><input name="token" type="password" placeholder="${esc(t('au.tokenPh'))}" autocomplete="off" required aria-label="Token"><button class="btn btn-primary" type="submit">${esc(t('au.connect'))}</button></form>
      <p class="muted small">${esc(t('pc.browsers'))}</p>`}
  ${S.err ? `<div class="notice notice-warn" style="margin-top:10px">${esc(S.err)}</div>` : ''}
</section>`;

function sysCards() {
  const y = S.sys;
  const memUsed = y?.memory ? Math.round(100 * (1 - y.memory.available / y.memory.total)) : null;
  const d0 = y?.disks?.[0];
  const dUsed = d0 ? Math.round(100 * (1 - d0.free / d0.total)) : null;
  return `<section class="card glass span-2"><header class="card-head"><h2>${icon('dashboard')} ${esc(t('pc.diag'))}</h2>
      <button class="btn" data-act="agent-sys" ${S.busy ? 'disabled' : ''}>${esc(S.busy === 'sys' ? t('pf.measuring') : t('pc.measure'))}</button></header>
    ${y ? `<div class="gauges">${ring(y.cpu?.percent ?? null, y.cpu?.percent != null ? `${y.cpu.percent}%` : '–', 'CPU', 'cyan')}${ring(memUsed, memUsed != null ? `${memUsed}%` : '–', t('pc.ramUsed'), 'blue')}${ring(dUsed, dUsed != null ? `${dUsed}%` : '–', t('pc.diskUsed'), 'violet')}</div>
      <p class="muted small">${esc(y.platform)} · ${esc(t('pf.cores', { n: y.cores }))} · ${esc(t('pc.cpuMethod', { m: y.cpu?.method || '–' }))}${y.memory ? ` · RAM ${esc(t('pf.ofGB', { a: fmtB(y.memory.total - y.memory.available), b: fmtB(y.memory.total) }).replace(/ GB$/, ''))}` : ''}</p>
      <h3 class="small">${esc(t('pc.procs'))}</h3>
      <ul class="mini-list">${(y.processes || []).map((p) => `<li><span>${esc(p.name)}</span><span class="muted">${fmtB(p.bytes)}</span></li>`).join('') || `<li class="muted">${esc(t('mo.notAvailable'))}</li>`}</ul>
      <h3 class="small">Autostart (${(y.autostart || []).length})</h3>
      <p class="muted small">${esc((y.autostart || []).join(', ') || t('pc.noAutostart'))}</p>`
      : `<p class="empty">${esc(t('pc.noMeasureTap'))}</p>`}</section>`;
}

function netCard() {
  const n = S.net;
  return `<section class="card glass"><header class="card-head"><h2>${icon('bolt')} ${esc(t('pf.network'))}</h2><button class="btn" data-act="agent-net" ${S.busy ? 'disabled' : ''}>${esc(S.busy === 'net' ? t('pf.measuring') : t('pc.measure'))}</button></header>
    ${n ? `<ul class="status-list">${n.results.map((r) => `<li><span class="led led-${r.loss ? 'warn' : r.medianMs != null && r.medianMs > 150 ? 'warn' : 'ok'}"></span><span class="k">${esc(r.host)}:${r.port}</span><span class="v">${r.medianMs ?? '–'} ms <small>${esc(t('pf.n.loss'))} ${r.loss} % · DNS ${r.dnsMs ?? '–'} ms</small></span></li>`).join('')}</ul>
      <p class="muted small">${esc(t('pc.netHint'))}</p>`
      : `<p class="empty">${esc(t('pc.noMeasure'))}</p>`}</section>`;
}

function tipsCard() {
  if (!S.sys && !S.net) return '';
  return `<section class="card glass"><header class="card-head"><h2>${icon('preview')} ${esc(t('pc.tips'))}</h2></header>
    <ul class="checks">${suggestions(S.sys, S.net).map((t) => `<li class="${t.tone === 'ok' ? 'ok' : 'sim'}">${esc(t.text)}</li>`).join('')}</ul>
    <p class="muted small">${esc(t('pc.tipsHint'))}</p></section>`;
}

function filesCard() {
  const f = S.files;
  return `<section class="card glass span-2"><header class="card-head"><h2>${icon('project')} ${esc(t('pc.workdir'))}</h2><button class="btn" data-act="agent-list" data-path="">${esc(t('ds.show'))}</button></header>
    ${f ? `<p class="muted small">${esc(f.path)}</p><ul class="mini-list">${f.entries.map((e) => `<li><span>${e.type === 'dir' ? '📁' : '📄'} ${esc(e.name)}</span>${e.type === 'dir' ? `<button class="link-btn" data-act="agent-list" data-path="${esc(f.path + '/' + e.name)}">${esc(t('agv.open'))}</button>` : `<button class="link-btn" data-act="agent-read" data-path="${esc(f.path + '/' + e.name)}">${esc(t('pc.read'))}</button>`}</li>`).join('') || `<li class="muted">${esc(t('pc.empty'))}</li>`}</ul>` : `<p class="empty">${esc(t('pc.notLoaded'))}</p>`}
    <form class="inline-form" data-form="agent-newfile"><input name="name" placeholder="${esc(t('pc.newFilePh'))}" maxlength="80" required aria-label="${esc(t('au.f.name'))}"><input name="content" placeholder="${esc(t('pc.content'))}" required maxlength="2000" aria-label="${esc(t('pc.content'))}"><button class="btn btn-primary" type="submit">${esc(t('pc.create'))}</button></form>
    <p class="muted small">${esc(t('pc.fileHint'))}</p></section>`;
}

function logCard() {
  return `<section class="card glass span-2"><header class="card-head"><h2>${icon('dot')} ${esc(t('pc.log'))}</h2><button class="btn" data-act="agent-log">${esc(t('au.refresh'))}</button></header>
    ${S.log ? `<ul class="activity">${[...S.log].reverse().slice(0, 15).map((e) => `<li><span class="led led-${e.ok ? 'ok' : 'danger'}"></span><span>${esc(e.action)}${e.detail ? ` – ${esc(e.detail)}` : ''}</span><time>${relTime(e.ts)}</time></li>`).join('')}</ul>` : `<p class="empty">${esc(t('pc.notLoaded'))}</p>`}</section>`;
}

export default {
  id: 'computer',
  get title() { return t('pc.title'); },
  icon: 'dashboard',
  render() {
    return `<div class="page"><header class="page-head"><div><p class="eyebrow">${esc(t('pc.eyebrow'))}</p><h1>${esc(t('pc.h1'))}</h1>
      <p class="muted">${esc(t('pc.intro'))}</p></div></header>
      <div class="grid">${connectCard()}${agentClient.connected ? `${sysCards()}${netCard()}${tipsCard()}${filesCard()}${logCard()}` : ''}</div></div>`;
  },
  onSubmit(form, ctx) {
    const f = new FormData(form);
    if (form.dataset.form === 'agent-connect') {
      guarded(ctx, 'connect', async () => { await agentClient.connect(f.get('url'), f.get('token')); toast(t('pc.connectedToast'), 'success'); });
    }
    if (form.dataset.form === 'agent-newfile') {
      const name = String(f.get('name')).trim(), content = String(f.get('content'));
      guarded(ctx, 'file', async () => {
        const p = await agentClient.propose(name, content);
        const ok = await confirmDialog(t('pc.newAsk', { b: p.preview.bytes, p: p.preview.path, s: p.preview.start.slice(0, 120) }), { title: t('agv.confirmTitle'), ok: t('pc.createFile'), danger: false });
        if (!ok) { await agentClient.cancel(p.id); toast(t('pc.cancelled'), 'info'); return; }
        await agentClient.confirm(p.id);
        S.files = await agentClient.list('');
        toast(t('pc.created'), 'success');
      });
    }
  },
  async onAct(act, el, ctx) {
    if (act === 'agent-disconnect') { agentClient.disconnect(); Object.assign(S, { sys: null, net: null, files: null, log: null, err: '' }); ctx.rerender(); }
    if (act === 'agent-stop') { requestStop(); agentState.stopped = true; ctx.rerender(); toast(t('pc.stopToast'), 'info'); }
    if (act === 'agent-resume') guarded(ctx, 'resume', () => agentClient.resume());
    if (act === 'agent-sys') guarded(ctx, 'sys', async () => { S.sys = await agentClient.system(); });
    if (act === 'agent-net') guarded(ctx, 'net', async () => { S.net = await agentClient.net(['1.1.1.1:443', 'github.com:443']); });
    if (act === 'agent-list') guarded(ctx, 'list', async () => { S.files = await agentClient.list(el.dataset.path || ''); });
    if (act === 'agent-log') guarded(ctx, 'log', async () => { S.log = (await agentClient.log()).log; });
    if (act === 'agent-read') {
      try {
        const r = await agentClient.read(el.dataset.path);
        modal({ title: r.path.split(/[\\/]/).pop(), body: `<pre style="white-space:pre-wrap;max-height:50vh;overflow:auto">${esc(r.content)}</pre>`, actions: [{ label: t('common.close'), value: true, cls: 'btn-primary' }] });
      } catch (e) { toast(e.message, 'error'); }
    }
  },
};
