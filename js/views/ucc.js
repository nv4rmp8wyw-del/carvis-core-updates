// AUTOMATISIERUNGEN (v1.3, D-058): eine Oberfläche nach dem Muster Aufgabe → Fortschritt → Ergebnis.
// Ohne Agent gibt es nur Plan und Vorschau. Ausgeführt wird nur, wenn der Desktop-Agent verbunden ist und im
// Aktionsmodus (--aktionen, in der Windows-App automatisch) läuft – und nur nach deiner Freigabe. Nichts wird vorgetäuscht.
// KI-Modelle und Agenten werden NICHT mehr hier doppelt angezeigt (eigene Bereiche „KI-Modelle“ und „Agenten“).
import { esc, relTime } from '../util.js';
import { icon, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { agentClient, agentState } from '../agent-client.js';
import { requestStop } from '../agents.js';
import { t } from '../i18n.js';

const S = { plan: null, job: null, log: null, err: '', free: null, timer: null, f: {} };
const fv = (k, d = '') => esc(S.f[k] ?? d);

/** Feste Vorlagen: CC erzeugt Schritte nur aus diesen Vorlagen, nie aus frei erzeugten KI-Befehlen. `fields` = benötigte Eingaben. */
export const TEMPLATES = {
  doc: { fields: ['name', 'text'], build: (f) => ({ title: `Dokument ${f.name}`, steps: [{ op: 'write_file', path: f.name, content: f.text || 'Leeres Dokument\n' }] }) },
  app: { fields: ['app'], build: (f) => ({ title: `Programm ${f.app}`, steps: [{ op: 'open_app', app: f.app }] }) },
  browser: { fields: ['url'], build: (f) => ({ title: 'Browser-Test', steps: [{ op: 'browser_goto', url: f.url }, { op: 'browser_text', selector: 'body' }, { op: 'browser_screenshot', name: f.shot || 'browser-test.png' }] }) },
  pay: { fields: [], build: () => ({ title: 'Zahlungsanfrage (Test)', steps: [{ op: 'pay', amount: '10 EUR', recipient: 'Testempfänger' }] }) },
  diag: { fields: [], build: () => ({ title: 'Diagnose', steps: [{ op: 'sysinfo' }, { op: 'netdiag', targets: ['1.1.1.1:443', 'github.com:443'] }] }) },
};

const ready = () => agentClient.connected && !!agentState.perms?.ultimate;
const reason = () => !agentClient.connected ? t('au.r.noAgent') : !agentState.perms?.ultimate ? t('au.r.noAct') : '';
const STEP_LED = { fertig: 'ok', läuft: 'warn', wartet: 'idle', fehler: 'danger', gestoppt: 'danger' };
const stl = (s) => { const k = `au.st.${s}`; const v = t(k); return v === k ? s : v; };

function poll(ctx) {
  clearInterval(S.timer);
  S.timer = setInterval(async () => {
    if (!location.hash.includes('/ucc')) { clearInterval(S.timer); return; }
    try {
      S.job = (await agentClient.ultJob(S.job?.id)).job;
      ctx.rerender();
      if (!S.job || S.job.status !== 'läuft') { clearInterval(S.timer); S.log = (await agentClient.log()).log; ctx.rerender(); }
    } catch (e) { S.err = e.message; clearInterval(S.timer); ctx.rerender(); }
  }, 600);
}

// ---------- 1 Aufgabe
function taskCol() {
  const tpl = TEMPLATES[S.f.tpl] ? S.f.tpl : 'doc';
  const need = TEMPLATES[tpl].fields;
  const apps = agentState.perms?.apps || [];
  const doms = agentState.perms?.domains || [];
  const ok = ready();
  const field = {
    name: `<label class="field">${esc(t('au.f.name'))}<input name="name" value="${fv('name', t('au.defName'))}" maxlength="80"></label>`,
    text: `<label class="field">${esc(t('au.f.text'))}<input name="text" value="${fv('text', t('au.defText'))}" maxlength="2000"></label>`,
    app: `<label class="field">${esc(t('au.f.app'))}<select name="app">${apps.map((a) => `<option ${S.f.app === a ? 'selected' : ''}>${esc(a)}</option>`).join('') || `<option value="">${esc(t('au.f.noApp'))}</option>`}</select></label>`,
    url: `<label class="field">${esc(t('au.f.url'))}<input name="url" value="${fv('url', doms[0] ? `https://${doms[0]}/` : '')}" inputmode="url" spellcheck="false"></label>`,
  };
  return `<section class="card au-col" data-au-step="task"><header class="card-head"><h2><span class="au-num">1</span> ${esc(t('au.step1'))}</h2></header>
    <form class="au-form" data-form="ucc-task">
      <label class="field">${esc(t('au.f.tpl'))}<select name="tpl">${Object.keys(TEMPLATES).map((k) => `<option value="${k}" ${tpl === k ? 'selected' : ''}>${esc(t(`au.tpl.${k}`))}</option>`).join('')}</select></label>
      ${need.map((k) => field[k]).join('') || `<p class="muted small">${esc(t('au.f.none'))}</p>`}
      <div class="row-actions">
        <button class="btn btn-ghost" type="button" data-act="ucc-free">${esc(t('au.preview'))}</button>
        <button class="btn btn-primary" type="button" data-act="ucc-ultimate" ${ok ? '' : 'disabled'} title="${esc(ok ? '' : reason())}">${esc(t('au.run'))}</button>
      </div>
    </form>
    ${ok ? '' : `<p class="muted small">${esc(t('au.notReady', { r: reason() }))}</p>`}
  </section>`;
}

// ---------- 2 Fortschritt
function progressCol() {
  let body = '';
  if (S.free) {
    body = `<div class="notice"><b>${esc(t('au.previewHead'))}</b><ol>${S.free.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
      <p class="small">${esc(t('au.expected', { r: S.free.result }))}</p><p class="small muted">${esc(t('au.previewHint'))}</p></div>`;
  } else if (S.plan) {
    body = `<div class="notice"><b>${esc(t('au.planHead', { t: S.plan.title }))}</b> ${esc(t('au.notYet'))}<ol>${S.plan.steps.map((x) => `<li>${esc(x.preview)}</li>`).join('')}</ol>
      <div class="row-actions"><button class="btn btn-primary" data-act="ucc-approve">${esc(t('au.approve'))}</button><button class="btn btn-ghost" data-act="ucc-discard">${esc(t('au.discard'))}</button></div></div>`;
  } else if (S.job) {
    const j = S.job;
    const done = j.steps.filter((x) => x.status === 'fertig').length;
    const pct = Math.round(100 * done / Math.max(1, j.steps.length));
    body = `<p class="au-job"><b>${esc(j.title)}</b> <span class="tag ${j.status === 'fertig' ? 'tag-ok' : j.status === 'läuft' ? 'tag-warn' : 'tag-danger'}">${esc(stl(j.status).toUpperCase())}</span></p>
      <div class="au-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div style="width:${pct}%"></div></div>
      <p class="muted small">${esc(t('au.stepsN', { d: done, n: j.steps.length, p: pct }))}</p>
      <ul class="status-list">${j.steps.map((x) => `<li><span class="led led-${STEP_LED[x.status] || 'idle'}"></span><span class="k">${esc(x.preview)}</span><span class="v">${esc(stl(x.status))}${x.attempts > 1 ? ` · ${esc(t('au.attempt', { n: x.attempts }))}` : ''}</span></li>`).join('')}</ul>`;
  } else body = `<p class="empty">${esc(t('au.idle'))}</p>`;
  return `<section class="card au-col" data-au-step="progress"><header class="card-head"><h2><span class="au-num">2</span> ${esc(t('au.step2'))}</h2></header>${body}
    ${S.err ? `<div class="notice notice-warn">${esc(S.err)}</div>` : ''}</section>`;
}

// ---------- 3 Ergebnis
function resultCol() {
  const j = S.job;
  let body = `<p class="empty">${esc(t('au.noResult'))}</p>`;
  if (j && j.status !== 'läuft') {
    const done = j.steps.filter((x) => x.status === 'fertig').length;
    const errI = j.steps.findIndex((x) => x.status === 'fehler');
    const head = j.status === 'gestoppt' ? t('au.resStop') : errI >= 0 ? t('au.resErr', { i: errI + 1, e: j.steps[errI].error || '' }) : t('au.resOk', { d: done, n: j.steps.length });
    const out = j.steps.filter((x) => x.result).map((x) => `<li><span class="k">${esc(x.preview)}</span><span class="v">${esc(typeof x.result === 'string' ? x.result.slice(0, 200) : JSON.stringify(x.result).slice(0, 200))}</span></li>`).join('');
    body = `<p class="${j.status === 'fertig' ? '' : 'notice notice-warn'}" data-au-result>${esc(head)}</p>${out ? `<ul class="status-list au-out">${out}</ul>` : ''}
      <div class="row-actions"><button class="btn btn-ghost" data-act="ucc-undo">${esc(t('au.undo'))}</button></div>`;
  }
  return `<section class="card au-col" data-au-step="result"><header class="card-head"><h2><span class="au-num">3</span> ${esc(t('au.step3'))}</h2></header>${body}</section>`;
}

// ---------- Details (eingeklappt): Verbindung, Berechtigungen, Verlauf
function details() {
  const p = agentState.perms;
  const conn = agentClient.connected ? `<ul class="status-list">
      <li><span class="led led-ok"></span><span class="k">${esc(t('au.k.agent'))}</span><span class="v">${esc(agentState.info.platform)} · ${esc(agentState.info.version)}</span></li>
      <li><span class="led led-${p?.ultimate ? 'ok' : 'idle'}"></span><span class="k">${esc(t('au.k.actions'))}</span><span class="v">${esc(p?.ultimate ? t('au.on') : t('au.offHint'))}</span></li>
      <li><span class="led led-ok"></span><span class="k">${esc(t('au.k.folders'))}</span><span class="v">${esc((p?.roots || []).join(', '))}</span></li>
      <li><span class="led led-${p?.apps?.length ? 'ok' : 'idle'}"></span><span class="k">${esc(t('au.k.apps'))}</span><span class="v">${esc((p?.apps || []).join(', ') || t('au.noneApproved'))}</span></li>
      <li><span class="led led-${p?.domains?.length ? 'ok' : 'idle'}"></span><span class="k">${esc(t('au.k.domains'))}</span><span class="v">${esc((p?.domains || []).join(', ') || t('au.none'))} ${p?.browser ? '' : esc(t('au.noPw'))}</span></li>
      <li><span class="led led-danger"></span><span class="k">${esc(t('au.k.never'))}</span><span class="v">${esc(t('au.neverV'))}</span></li></ul>
      <div class="row-actions"><button class="btn btn-ghost" data-act="ucc-refresh">${esc(t('au.reload'))}</button><button class="btn btn-ghost" data-act="ucc-disconnect">${esc(t('au.disconnect'))}</button></div>`
    : `<form class="inline-form" data-form="ucc-connect"><input name="url" value="${esc(agentState.url)}" aria-label="${esc(t('au.addr'))}"><input name="token" type="password" placeholder="${esc(t('au.tokenPh'))}" autocomplete="off" required aria-label="Token"><button class="btn btn-primary" type="submit">${esc(t('au.connect'))}</button></form>
      <p class="muted small">${esc(t('au.agentHint'))} <code>py tools\\desktop-agent.py --aktionen --allow %USERPROFILE%\\CCC-Test --allow-app notepad=C:\\Windows\\notepad.exe</code>. ${esc(t('au.agentHint2'))}</p>`;
  const log = S.log ? `<ul class="activity">${[...S.log].reverse().slice(0, 20).map((e) => `<li><span class="led led-${e.ok ? 'ok' : 'danger'}"></span><span>${esc(e.action)}${e.detail ? ` – ${esc(e.detail)}` : ''}</span><time>${relTime(e.ts)}</time></li>`).join('')}</ul>` : `<p class="empty">${esc(t('au.notLoaded'))}</p>`;
  const open = !agentClient.connected || S.f.detailsOpen;
  return `<details class="card au-details" data-au-details ${open ? 'open' : ''}><summary data-act="au-details"><b>${esc(t('au.details'))}</b> <span class="tag ${ready() ? 'tag-ok' : 'tag-warn'}">${esc(ready() ? t('au.ready') : t('au.notReadyTag'))}</span></summary>
    <div class="au-detail-grid">
      <div><h3>${icon('plug')} ${esc(t('au.conn'))}</h3><p class="muted small">${esc(t('au.connNote'))}</p>${conn}</div>
      <div><h3>${icon('dot')} ${esc(t('au.history'))} <button class="link-btn" data-act="ucc-log" ${agentClient.connected ? '' : 'disabled'}>${esc(t('au.refresh'))}</button></h3>${log}</div>
    </div>
    <p class="muted small">${esc(t('au.elsewhere'))} <button class="link-btn" data-go="#/models">${esc(t('nav.models'))} ›</button> · <button class="link-btn" data-go="#/agents">${esc(t('nav.agents'))} ›</button></p>
  </details>`;
}

function freePreview(tpl, f) {
  const b = TEMPLATES[tpl].build(f);
  const steps = b.steps.map((x) => ({
    write_file: () => t('au.p.write', { p: x.path, n: (x.content || '').length }), open_app: () => t('au.p.open', { a: x.app }),
    browser_goto: () => t('au.p.goto', { u: x.url }), browser_text: () => t('au.p.text'), browser_screenshot: () => t('au.p.shot', { n: x.name }),
    sysinfo: () => t('au.p.sys'), pay: () => t('au.p.pay'), netdiag: () => t('au.p.net'),
  }[x.op] || (() => x.op))());
  return { steps, result: t(`au.x.${tpl}`, { n: f.name }) };
}

function capture(form) { if (form) Object.assign(S.f, Object.fromEntries(new FormData(form))); }

function runTask(form, ctx, mode) {
  capture(form);
  const f = { ...S.f, tpl: TEMPLATES[S.f.tpl] ? S.f.tpl : 'doc' };
  const fields = { ...f, name: f.name ?? t('au.defName'), text: String(f.text ?? t('au.defText')).replace(/\\n/g, '\n') };
  if (mode === 'ultimate' && ready()) {
    S.err = ''; S.free = null;
    const b = TEMPLATES[f.tpl].build(fields);
    agentClient.ultPlan(b.title, b.steps).then((p) => { S.plan = p; }).catch((e) => { S.plan = null; S.err = e.message; }).finally(() => ctx.rerender());
  } else {
    S.plan = null; S.err = ''; S.free = freePreview(f.tpl, fields); ctx.rerender();
  }
}

export default {
  id: 'ucc',
  get title() { return t('au.title'); },
  icon: 'ultimate',
  render() {
    return `<div class="page au">
      <header class="page-head"><div><h1>${esc(t('au.title'))}</h1><p class="muted">${esc(t('au.intro'))}</p></div>
        <button class="btn btn-danger" data-act="ucc-stop" ${agentState.stopped ? 'disabled' : ''}>${esc(t('au.stop'))}</button></header>
      ${agentState.stopped ? `<div class="notice notice-warn">${esc(t('au.stopped'))} <button class="btn btn-primary" data-act="ucc-resume">${esc(t('au.resume'))}</button></div>` : ''}
      <div class="au-flow">${taskCol()}${progressCol()}${resultCol()}</div>
      ${details()}
    </div>`;
  },
  onSubmit(form, ctx) {
    if (form.dataset.form === 'ucc-connect') {
      agentClient.connect(form.url.value, form.token.value).then(() => { S.err = ''; S.f.detailsOpen = true; toast(t('au.connected'), 'success'); }).catch((e) => { S.err = e.message; }).finally(() => ctx.rerender());
      return;
    }
    if (form.dataset.form === 'ucc-task') runTask(form, ctx, 'free');
  },
  onChange(el, ctx) {
    const form = el.closest?.('[data-form=ucc-task]');
    if (form && el.name) { capture(form); if (el.name === 'tpl') { S.free = null; ctx.rerender(); } }
  },
  async onAct(act, el, ctx) {
    const done = () => ctx.rerender();
    try {
      if (act === 'au-details') { S.f.detailsOpen = !el.parentElement.open; return; } // Zustand merken, natives Auf-/Zuklappen
      if (act === 'ucc-free' || act === 'ucc-ultimate') return runTask(el.closest('form'), ctx, act === 'ucc-free' ? 'free' : 'ultimate');
      if (act === 'ucc-stop') { requestStop(); agentState.stopped = true; toast(t('au.stopToast'), 'info'); done(); }
      if (act === 'ucc-resume') { await agentClient.resume(); done(); }
      if (act === 'ucc-refresh') { await agentClient.refreshPerms(); done(); }
      if (act === 'ucc-disconnect') { agentClient.disconnect(); S.plan = S.job = S.log = null; done(); }
      if (act === 'ucc-discard') { S.plan = null; done(); }
      if (act === 'ucc-log') { S.f.detailsOpen = true; S.log = (await agentClient.log()).log; done(); }
      if (act === 'ucc-approve') {
        const ok = await confirmDialog(`${t('au.confirmRun')}\n\n${S.plan.steps.map((x, i) => `${i + 1}. ${x.preview}`).join('\n')}`, { title: t('au.confirmTitle'), ok: t('au.exec'), danger: false });
        if (!ok) return;
        const r = await agentClient.ultApprove(S.plan.id);
        S.plan = null; S.free = null; S.job = (await agentClient.ultJob(r.jobId)).job; done(); poll(ctx);
      }
      if (act === 'ucc-undo' && S.job) { const r = await agentClient.ultUndo(S.job.id); toast(r.undone.length ? r.undone.join('\n') : t('au.nothingUndo'), 'info'); S.log = (await agentClient.log()).log; done(); }
    } catch (e) { S.err = e.message; if (e.status === 423) agentState.stopped = true; done(); }
  },
};
