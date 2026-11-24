// Systemzustand (Feedback Center, 4.0): Status, erkannte/behobene/offene Probleme, Prüfungen, Reparaturhistorie,
// Empfehlungen, Not-Stopp, freiwilliges Feedback mit geschütztem Diagnosebericht.
import { esc, fmtTime } from '../util.js';
import { icon, toast, confirmDialog } from '../ui.js';
import { health, STATUS, STATUS_LED, REPAIRS, CLASSES, diagnosticReport } from '../health.js';
import { t, tn } from '../i18n.js';
import { REPO } from '../version.js';

const S = { kind: 'bug', text: '', withDiag: true, consent: false, preview: '', open: new Set() };
const ago = (x) => { if (!x) return t('hv.never'); const s = Math.round((Date.now() - x) / 1000); return s < 60 ? t('hv.justNow') : s < 3600 ? t('hv.minAgo', { n: Math.round(s / 60) }) : fmtTime(x); };
// Bereich, Betroffenes und Empfehlung live aus der Klasse (aktuelle Sprache); gespeicherte Werte nur als Rückfall
const area = (it) => CLASSES[it.code]?.area || it.area;
const affects = (it) => (CLASSES[it.code] ? CLASSES[it.code].affects : it.affects) || [];
const advice = (it) => CLASSES[it.code]?.advice || it.advice;

function issueCard(it) {
  const r = REPAIRS[it.code];
  const canRepair = r && !['repairing', 'fixed'].includes(it.status) && !health.stopped;
  const open = S.open.has(it.key);
  return `<article class="heal-issue" data-issue="${esc(it.key)}" data-status="${it.status}">
    <header><span class="led led-${STATUS_LED[it.status]}"></span><b>${esc(area(it))}</b><span class="chip chip-${STATUS_LED[it.status]}">${esc(STATUS[it.status])}</span>${it.count > 1 ? `<span class="muted small">${esc(t('hv.countLast', { n: it.count, a: ago(it.last) }))}</span>` : `<span class="muted small">${esc(ago(it.last))}</span>`}</header>
    <p>${esc(it.cause || it.code)}</p>
    ${affects(it).length ? `<p class="small muted">${esc(t('hv.affected', { a: affects(it).join(', ') }))}</p>` : ''}
    ${['fixed'].includes(it.status) ? '' : `<p class="small"><b>${esc(t('hv.advice'))}</b> ${esc(advice(it) || t('hv.recheckDot'))}</p>`}
    ${r && !['fixed'].includes(it.status) ? `<p class="small muted">${esc(t('hv.repairLine', { l: r.label, r: r.risk === 'safe' ? t('hv.safeAuto') : t('hv.onlyConsent'), m: r.maxAttempts, a: it.attempts }))}${r.reversible ? ` · ${esc(t('hv.reversible'))}` : ''}</p>` : ''}
    <div class="row-actions">
      ${canRepair ? `<button class="btn btn-sm ${it.status === 'consent' ? 'btn-primary' : ''}" data-act="heal-repair" data-key="${esc(it.key)}">${esc(it.status === 'consent' ? t('hv.approveRepair') : t('hv.repairNow'))}</button>` : ''}
      ${it.status !== 'repairing' ? `<button class="btn btn-sm btn-ghost" data-act="heal-recheck" data-key="${esc(it.key)}">${esc(t('mo.recheck'))}</button>` : `<span class="muted small">${esc(t('hv.repairing'))}</span>`}
      ${it.undo ? `<button class="btn btn-sm btn-ghost" data-act="heal-undo" data-key="${esc(it.key)}">${esc(it.undo.label)}</button>` : ''}
      <button class="btn btn-sm btn-ghost" data-act="heal-hist" data-key="${esc(it.key)}" aria-expanded="${open}">${esc(t('hv.history'))}</button>
      ${['fixed', 'manual', 'detected'].includes(it.status) ? `<button class="btn btn-sm btn-ghost" data-act="heal-dismiss" data-key="${esc(it.key)}">${esc(t('hv.hide'))}</button>` : ''}
    </div>
    ${open ? `<ol class="heal-hist small">${it.hist.slice().reverse().map((h) => `<li class="${h.ok === true ? 'ok' : h.ok === false ? 'bad' : ''}"><time>${esc(fmtTime(h.t))}</time> ${esc(h.text)}</li>`).join('')}</ol>` : ''}
  </article>`;
}

export default {
  id: 'health',
  get title() { return t('nav.system'); },
  render() {
    const all = health.issues;
    const fixed = all.filter((i) => i.status === 'fixed');
    const open = all.filter((i) => i.status !== 'fixed');
    const ov = health.overall();
    const checks = health.checks;
    const affected = [...new Set(open.flatMap((i) => i.affects || []))];
    return `<div class="page heal">
      <section class="card glass heal-hero" data-heal-overall="${ov}">
        <div class="heal-state"><span class="led led-${STATUS_LED[ov]} led-lg"></span><div><p class="eyebrow">${esc(t('hv.title'))}</p><h1>${esc(STATUS[ov])}</h1>
          <p class="muted small">${open.length ? `${esc(tn('hv.open', open.length))}${affected.length ? ` · ${esc(t('hv.affectedLower', { a: affected.slice(0, 4).join(', ') }))}` : ''}` : esc(t('hv.noOpen'))} · ${esc(t('hv.lastCheck', { a: ago(health.lastRun) }))}</p></div></div>
        <div class="row-actions">
          <button class="btn btn-primary" data-act="heal-run" ${health.running ? 'disabled' : ''}>${esc(health.running ? t('hv.checking') : t('hv.checkNow'))}</button>
          <label class="switch"><input type="checkbox" data-heal-auto ${health.auto ? 'checked' : ''}><span></span> ${esc(t('hv.autoSafe'))}</label>
          <button class="btn ${health.stopped ? 'btn-primary' : 'btn-danger'}" data-act="heal-stop">${esc(health.stopped ? t('hv.resume') : t('hv.stop'))}</button>
        </div>
        ${health.stopped ? `<div class="notice notice-warn">${esc(t('hv.stopActive'))}</div>` : ''}
        ${health.queue.length ? `<p class="small muted">${esc(t('hv.waitNet', { q: health.queue.join(', ') }))}</p>` : ''}
      </section>

      <section class="card glass"><header class="card-head"><h2>${icon('bolt')} ${esc(t('hv.openTitle'))}</h2></header>
        ${open.length ? `<div class="heal-list">${open.map(issueCard).join('')}</div>` : `<p class="empty">${esc(t('hv.allReady'))}</p>`}
      </section>

      <section class="card glass"><header class="card-head"><h2>${icon('reset')} ${esc(t('hv.fixedTitle'))}</h2></header>
        ${fixed.length ? `<div class="heal-list">${fixed.slice(0, 12).map(issueCard).join('')}</div>` : `<p class="empty">${esc(t('hv.noneFixed'))}</p>`}
      </section>

      <section class="card glass"><header class="card-head"><h2>${icon('system')} ${esc(t('hv.checks'))}</h2></header>
        <div class="tbl-wrap"><table class="tbl" data-heal-checks><thead><tr><th>${esc(t('hv.area'))}</th><th>${esc(t('hv.last'))}</th><th>${esc(t('au.step3'))}</th><th>${esc(t('hv.interval'))}</th></tr></thead><tbody>
          ${checks.map((c) => `<tr><td>${esc(c.label)}</td><td>${esc(c.lastResult ? ago(c.lastResult.t) : (c.when() ? t('hv.pending') : t('hv.notNeeded')))}</td><td>${c.lastResult ? `<span class="led led-${c.lastResult.ok ? 'ok' : 'warn'}"></span> ${esc(c.lastResult.text)}` : '–'}</td><td class="small muted">${Math.round(c.interval / 1000)} s</td></tr>`).join('')}
          <tr><td>${esc(t('hv.eventAreas'))}</td><td colspan="3" class="small muted">${esc(t('hv.eventDriven'))}</td></tr>
        </tbody></table></div>
      </section>

      <section class="card glass"><header class="card-head"><h2>${icon('doc')} ${esc(t('hv.log'))}</h2></header>
        ${health.log.length ? `<ol class="heal-log small" data-heal-log>${health.log.slice(0, 40).map((l) => `<li class="${l.ok === true ? 'ok' : l.ok === false ? 'bad' : ''}"><time>${esc(fmtTime(l.t))}</time> ${esc(l.text)}</li>`).join('')}</ol>` : `<p class="empty">${esc(t('hv.noEntries'))}</p>`}
      </section>

      <section class="card glass" data-feedback><header class="card-head"><h2>${icon('chat')} ${esc(t('hv.feedback'))}</h2></header>
        <p class="muted small">${esc(t('hv.fbIntro'))}</p>
        <div class="inline-fields">
          <label class="field">${esc(t('hv.kind'))}<select data-fb-kind>${['bug', 'idea'].map((k) => `<option value="${k}" ${S.kind === k ? 'selected' : ''}>${esc(t(`hv.kind.${k}`))}</option>`).join('')}</select></label>
        </div>
        <label class="field">${esc(t('hv.desc'))}<textarea data-fb-text rows="3" placeholder="${esc(t('hv.descPh'))}">${esc(S.text)}</textarea></label>
        <label class="switch"><input type="checkbox" data-fb-diag ${S.withDiag ? 'checked' : ''}><span></span> ${esc(t('hv.attach'))}</label>
        <div class="row-actions" style="margin-top:10px">
          <button class="btn" data-act="fb-preview">${esc(t('hv.view'))}</button>
          <button class="btn" data-act="fb-download">${esc(t('hv.download'))}</button>
          <button class="btn" data-act="fb-copy">${esc(t('common.copy'))}</button>
        </div>
        <label class="switch" style="margin-top:10px"><input type="checkbox" data-fb-consent ${S.consent ? 'checked' : ''}><span></span> ${esc(t('hv.consent'))}</label>
        <div class="row-actions"><button class="btn btn-primary" data-act="fb-issue" ${S.consent ? '' : 'disabled'}>${esc(t('hv.issue'))}</button></div>
        ${S.preview ? `<pre class="heal-pre small" data-fb-preview>${esc(S.preview)}</pre>` : ''}
      </section>
    </div>`;
  },
  onMount(root) {
    root.querySelector('[data-fb-text]')?.addEventListener('input', (e) => { S.text = e.target.value; });
  },
  onChange(el, ctx) {
    if (el.matches('[data-heal-auto]')) { health.setAuto(el.checked); toast(el.checked ? t('hv.autoOnToast') : t('hv.autoOffToast'), 'info'); }
    if (el.matches('[data-fb-kind]')) S.kind = el.value;
    if (el.matches('[data-fb-diag]')) S.withDiag = el.checked;
    if (el.matches('[data-fb-consent]')) { S.consent = el.checked; ctx.rerender(); }
  },
  async onAct(act, el, ctx) {
    const key = el?.dataset.key;
    const text = () => {
      const head = `${t(`hv.kind.${S.kind}`)}: ${health.redact(S.text || t('hv.noDesc'))}`;
      return S.withDiag ? `${head}\n\n${t('hv.report')}:\n${JSON.stringify(diagnosticReport({ description: S.text, kind: S.kind === 'bug' ? 'Fehler' : 'Verbesserung' }), null, 2)}` : head;
    };
    if (act === 'heal-run') { const p = health.runChecks({ force: true }); ctx.rerender(); await p; }
    if (act === 'heal-stop') health.setStopped(!health.stopped);
    if (act === 'heal-recheck') await health.recheck(key);
    if (act === 'heal-dismiss') health.dismiss(key);
    if (act === 'heal-hist') { if (S.open.has(key)) S.open.delete(key); else S.open.add(key); }
    if (act === 'heal-undo') { const r = await health.undo(key); toast(r.ok ? t('pf.undone') : t('hv.notPossible', { x: r.text }), r.ok ? 'ok' : 'warn'); }
    if (act === 'heal-repair') {
      const it = health.issues.find((i) => i.key === key);
      const r = it && REPAIRS[it.code];
      if (r && r.risk !== 'safe' && !(await confirmDialog(`${r.label}.${r.reversible ? ` ${t('hv.canUndo')}` : ''} ${t('hv.thenRecheck')}`, { title: t('hv.approveTitle'), ok: t('hv.approve'), danger: false }))) return;
      const res = await health.repair(key, { approved: true });
      toast(res.ok ? t('hv.fixedToast') : t('hv.notFixed', { x: res.text }), res.ok ? 'ok' : 'warn');
    }
    if (act === 'fb-preview') S.preview = S.preview ? '' : text();
    if (act === 'fb-download') {
      const blob = new Blob([JSON.stringify({ ...diagnosticReport({ description: S.text, kind: S.kind === 'bug' ? 'Fehler' : 'Verbesserung' }) }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `carvis-diagnose-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast(t('hv.savedLocal'), 'ok');
    }
    if (act === 'fb-copy') { try { await navigator.clipboard.writeText(text()); toast(t('common.copied'), 'ok'); } catch { S.preview = text(); toast(t('hv.copyBlocked'), 'warn'); } }
    if (act === 'fb-issue') {
      if (!S.consent) return toast(t('hv.consentFirst'), 'warn');
      const body = text().slice(0, 6000);
      const url = `https://github.com/${REPO}/issues/new?labels=${encodeURIComponent(S.kind === 'bug' ? 'bug' : 'enhancement')}&title=${encodeURIComponent(`[${t(`hv.kind.${S.kind}`)}] ${(S.text || t('hv.feedbackTitle')).slice(0, 70)}`)}&body=${encodeURIComponent(body)}`;
      window.open(url, '_blank', 'noopener');
      toast(t('hv.githubOpened'), 'info');
      S.consent = false;
    }
    ctx.rerender();
  },
};
