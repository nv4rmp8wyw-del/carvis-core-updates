// KI-Zentrale (v1.3, D-060): Status und aktives Modell oben, Modelle darunter, alles Technische unter „Erweitert“.
import { esc, fmtTime, relTime } from '../util.js';
import { icon, toast, confirmDialog, modal } from '../ui.js';
import { actions, store } from '../store.js';
import { CATALOG, COST_LABEL, makeExpert, discoverOllama, discoverProxy, callExpert } from '../ai/providers.js';

import { health } from '../health.js';
import { t, tn, lang } from '../i18n.js';
import { ai, PHASE } from '../ai/autoconnect.js';
import { snapshot, lastSnapshot, modelRows, recommend, STARTER, TASK_LABEL, STATUS_LABEL, STATUS_LED, pullModel, setLoaded, deleteModel, connectInstalled } from '../ai/modelmanager.js';
import { BROWSER_MODELS, webgpuStatus, onProgress, progress, load as loadBrowserModel, removeModel } from '../ai/webllm.js';

export function browserExpert(m) {
  const ex = makeExpert({ provider: 'webllm', vendorKey: 'webllm', model: m.id, label: `${m.name} · ${t('mo.inBrowser')}`, cost: 'free', local: true });
  ex.strengths = { ...m.strengths };
  return ex;
}

// ---- Übersetzungshilfe: Schlüssel mit Rückfall auf den Originaltext (Eigennamen, Lizenzen bleiben unverändert) ----
const tf = (k, fb, p) => { const v = t(k, p); return v === k ? fb : v; };
const stLabel = (s) => tf(`mo.st.${s}`, STATUS_LABEL[s] || s);
const taskLabel = (x) => tf(`mo.task.${x}`, TASK_LABEL[x] || x);
const costLabel = (c) => tf(`mo.cost.${c}`, COST_LABEL[c] || c);
const catName = (c) => tf(`mo.cat.${c.key}`, c.name);
const catNote = (c) => tf(`mo.costNote.${c.key}`, c.costNote);
const num = (x) => (lang() === 'en' ? String(x) : String(x).replace('.', ','));

// ---- Modellmanager (4.0): Hardware, Ollama-Zustand, Status je Modell, Ein-Klick-Grundausstattung ----
const fmtGB = (b) => (b ? `${num((b / 1024 ** 3).toFixed(1))} GB` : '–');
let mm = { loading: false, pulling: null, pct: null, phase: '', err: '' };
function managerCard(st) {
  const snap = lastSnapshot();
  const { hw, ollama } = snap;
  if (!hw) return `<section class="card glass mm" style="margin-bottom:16px"><header class="card-head"><h2>${icon('plug')} ${esc(t('mo.manager'))}</h2></header><p class="muted">${esc(t('mo.checkingHw'))}</p></section>`;
  const rec = recommend(hw.ramGB);
  const rows = modelRows(snap);
  const anyConnected = st.experts.some((e) => e.enabled && e.local);
  const remoteSite = !['localhost', '127.0.0.1'].includes(location.hostname) && !hw.source?.startsWith('agent');
  const ollamaLine = ollama?.running
    ? `<span class="led led-ok"></span>${esc(t('mo.ollamaRunning', { v: ollama.version || '', i: ollama.installed.length, l: ollama.loaded.length }))}`
    : hw.ollama?.installed ? `<span class="led led-warn"></span>${esc(t('mo.ollamaStopped'))}`
    : remoteSite ? `<span class="led led-idle"></span>${esc(t('mo.remoteSite'))}`
    : `<span class="led led-idle"></span>${esc(t('mo.ollamaMissing'))}`;
  const pulling = mm.pulling ? `<div class="mm-progress"><b>${esc(mm.pulling)}</b> · ${esc(mm.phase)}${mm.pct != null ? ` · ${mm.pct} %` : ''}<div class="progress"><span style="--w:${mm.pct || 3}%"></span></div><button class="btn btn-sm btn-ghost" data-act="mm-cancel">${esc(t('common.cancel'))}</button></div>` : '';
  return `<section class="card glass mm" style="margin-bottom:16px" data-mm>
    <header class="card-head"><h2>${icon('plug')} ${esc(t('mo.manager'))}</h2><button class="btn btn-sm" data-act="mm-refresh" ${mm.loading ? 'disabled' : ''}>${icon('reset')} ${esc(t('mo.recheck'))}</button></header>
    <ul class="status-list mm-hw">
      <li><span class="led led-${hw.ramGB ? 'ok' : 'idle'}"></span><span class="k">${esc(t('mo.ram'))}</span><span class="v">${hw.ramGB ? `${hw.ramGB} GB${hw.memory?.approx ? ` ${esc(t('mo.browserEstimate'))}` : ''}` : esc(t('mo.unknown'))}${hw.memory?.available ? `<small>${esc(t('mo.free', { v: fmtGB(hw.memory.available) }))}</small>` : ''}</span></li>
      <li><span class="led led-${hw.gpu ? 'ok' : 'idle'}"></span><span class="k">${esc(t('mo.gpu'))}</span><span class="v">${hw.gpu ? `${esc(hw.gpu.name)}<small>${Math.round(hw.gpu.memTotalMB / 1024)} GB VRAM</small>` : esc(hw.source === 'agent' ? t('mo.noNvidia') : t('mo.gpuHidden'))}</span></li>
      <li><span class="led led-${hw.webgpuAdapter ? 'ok' : 'idle'}"></span><span class="k">${esc(t('mo.webgpu'))}</span><span class="v">${esc(hw.webgpuAdapter ? t('mo.available') : t('mo.notAvailable'))}</span></li>
      ${hw.diskFree != null ? `<li><span class="led led-${hw.diskFree > 10 * 1024 ** 3 ? 'ok' : 'warn'}"></span><span class="k">${esc(t('mo.disk'))}</span><span class="v">${fmtGB(hw.diskFree)}</span></li>` : ''}
      <li class="mm-ollama"><span class="k" style="grid-column:1/-1">${ollamaLine}</span></li>
    </ul>
    ${!anyConnected ? `<div class="notice notice-info mm-start"><b>${esc(t('mo.starterTitle'))}</b> ${rec ? t('mo.starterRec', { dev: esc(hw.ramGB ? `${hw.ramGB} GB RAM` : t('mo.thisDevice')), label: `<b>${esc(rec.label)}</b>`, gb: num(rec.sizeGB), lic: esc(rec.license) }) : esc(t('mo.tooLittleRam'))}
      ${ollama?.running && rec ? ` <button class="btn btn-primary btn-sm" data-act="mm-pull" data-name="${rec.name}">${esc(t('mo.setup'))}</button>` : ''}
      ${!ollama?.running && !remoteSite ? ` ${t('mo.needOllama')} <a href="https://ollama.com/download" target="_blank" rel="noopener">ollama.com/download</a>. ${esc(t('mo.orBrowser'))}` : ''}
      <br><small class="muted">${esc(t('mo.notBundled'))}</small></div>` : ''}
    ${pulling}
    <div class="tbl-wrap"><table class="tbl mm-table"><thead><tr><th>${esc(t('mo.model'))}</th><th>${esc(t('mo.status'))}</th><th>${esc(t('mo.size'))}</th><th>${esc(t('mo.license'))}</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr data-model="${esc(r.name)}"><td><b>${esc(r.label)}</b>${r.cat ? `<br><small class="muted">${esc(tf(`mo.note.${r.name}`, r.cat.note))}${r.cat.minRamGB ? ` · ${esc(t('mo.fromRam', { n: r.cat.minRamGB }))}` : ''}${r.cat.tasks?.length ? ` · ${r.cat.tasks.map((x) => esc(taskLabel(x))).join(', ')}` : ''}</small>` : ''}</td>
        <td><span class="led led-${STATUS_LED[r.status]}"></span> <span data-status>${esc(stLabel(r.status))}</span>${r.loaded ? `<br><small class="muted">${esc(t('mo.inMemory', { v: fmtGB(r.loaded.size) }))}${r.loaded.vram ? esc(t('mo.ofVram', { v: fmtGB(r.loaded.vram) })) : ''}</small>` : ''}</td>
        <td>${fmtGB(r.size)}${r.installed ? '' : ` <small class="muted">${esc(t('mo.download'))}</small>`}</td>
        <td>${r.cat ? esc(r.cat.license) : `<small class="muted">${esc(t('mo.seeLibrary'))}</small>`}</td>
        <td class="row-actions">${!r.installed ? (ollama?.running && !r.tooBig && !mm.pulling ? `<button class="btn btn-sm" data-act="mm-pull" data-name="${esc(r.name)}">${esc(t('mo.downloadBtn'))}</button>` : '')
          : `${!r.expert ? `<button class="btn btn-sm" data-act="mm-connect">${esc(t('mo.connect'))}</button>` : ''}${r.expert && (r.status === 'eingerichtet' || r.status === 'fehlerhaft') ? `<button class="btn btn-sm" data-act="expert-test" data-id="${esc(r.expert.id)}">${esc(t('mo.test'))}</button>` : ''}${r.loaded ? `<button class="btn btn-sm btn-ghost" data-act="mm-unload" data-name="${esc(r.name)}">${esc(t('mo.unload'))}</button>` : `<button class="btn btn-sm btn-ghost" data-act="mm-load" data-name="${esc(r.name)}">${esc(t('mo.load'))}</button>`}<button class="icon-btn sm ghost" data-act="mm-delete" data-name="${esc(r.name)}" aria-label="${esc(t('mo.deleteAria', { n: r.name }))}" title="${esc(t('mo.deleteTitle'))}">${icon('trash')}</button>`}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="muted small">${esc(t('mo.legend'))}</p>
    ${mm.err ? `<div class="notice notice-danger">${esc(mm.err)}</div>` : ''}
  </section>`;
}
let pullCtrl = null;
async function refreshManager(ctx, fresh = true) {
  if (mm.loading) return;
  mm.loading = true;
  try { await snapshot({ fresh }); } finally { mm.loading = false; }
  ctx.rerender();
}

// ---- KI im Browser ----
function browserCard(st) {
  const installed = new Set(st.browserModels || []);
  setTimeout(refreshGpu, 0);
  return `<section class="card glass" style="margin-bottom:16px">
    <header class="card-head"><h2>${icon('phone')} ${esc(t('mo.browserTitle'))}</h2><span class="tag tag-ok">${esc(t('mo.freeNoAccount'))}</span></header>
    <p class="muted small">${esc(t('mo.browserIntro'))}</p>
    <p class="small" id="webgpu-status"><span class="led led-idle"></span> ${esc(t('mo.checkingWebgpu'))}</p>
    <ul class="cat-list">${BROWSER_MODELS.map((m) => {
      const has = installed.has(m.id);
      return `<li><span class="led led-${has ? 'ok' : 'idle'}"></span><div><b>${esc(m.name)}</b>${m.recommended ? ` <span class="tag tag-ok">${esc(t('mo.recommended'))}</span>` : ''}<small>${esc(tf(`mo.bnote.${m.id}`, m.note))} · ${esc(t('mo.vram', { gb: num((m.vramMB / 1000).toFixed(1)) }))}</small></div>
        <span class="muted small">${esc(has ? t('mo.onDevice') : t('mo.notLoaded'))}</span>
        ${has ? `<button class="btn btn-ghost btn-sm danger-text" data-act="webllm-remove" data-id="${m.id}">${esc(t('mo.remove'))}</button>` : `<button class="btn btn-primary btn-sm webllm-dl" data-act="webllm-download" data-id="${m.id}">${esc(t('mo.downloadBtn'))}</button>`}</li>`;
    }).join('')}</ul>
    <div class="dl-progress" ${progress.active ? '' : 'hidden'}><div class="progress big"><span style="--w:${progress.value}%"></span></div><small class="muted">${esc(progress.text)}</small></div>
  </section>`;
}

let gpuInfo = null;
async function refreshGpu() {
  const el = document.getElementById('webgpu-status');
  if (!el) return;
  gpuInfo ||= await webgpuStatus();
  el.innerHTML = gpuInfo.ok
    ? `<span class="led led-ok"></span> ${esc(t('mo.webgpuOk'))}`
    : `<span class="led led-danger"></span> ${esc(gpuInfo.reason)}`;
  if (!gpuInfo.ok) document.querySelectorAll('.webllm-dl').forEach((b) => (b.disabled = true));
}

onProgress((p) => {
  const box = document.querySelector('.dl-progress');
  if (!box) return;
  box.hidden = !p.active;
  box.querySelector('.progress span').style.setProperty('--w', `${p.value}%`);
  box.querySelector('small').textContent = `${p.value} % – ${p.text}`;
});

const costTag = (c) => `<span class="tag ${c === 'free' ? 'tag-ok' : c === 'paid' ? 'tag-danger' : 'tag-warn'}">${esc(costLabel(c))}</span>`;

export function aiOverview(st) {
  const ex = st.experts;
  const usable = ex.filter((e) => e.enabled && e.local === true && e.cost === 'free');
  return {
    connected: usable.filter((e) => e.status === 'ok').length,
    available: usable.length,
    failing: ex.filter((e) => e.status === 'error').length,
    notConnected: CATALOG.filter((c) => !ex.some((e) => e.vendorKey === c.key || (c.key === 'ollama' && e.provider === 'ollama'))).length,
  };
}

export function catalogStatus(c, st) {
  const mine = st.experts.filter((e) => e.vendorKey === c.key || (c.key === 'ollama' && e.provider === 'ollama'));
  if (!mine.length) return { led: 'idle', text: c.how === 'proxy' ? t('mo.cs.prepared') : t('mo.cs.notConnected') };
  if (mine.some((e) => e.status === 'ok')) return { led: 'ok', text: tn('mo.cs.connected', mine.length) };
  if (mine.every((e) => e.status === 'error')) return { led: 'danger', text: t('mo.cs.error') };
  return { led: 'warn', text: t('mo.cs.untested') };
}

// ---- KI-Zentrale (v1.3, D-060): Status, aktives Modell, Modus – ehrlich aus echten Prüfungen ----
function hubCard(st) {
  const s = st.settings;
  const manual = s.modelChoice && s.modelChoice !== 'auto';
  const manualEx = manual ? st.experts.find((e) => e.id === s.modelChoice) : null;
  const ready = ai.phase === 'bereit';
  const busy = ['pruefen', 'verbinden', 'testen', 'laden'].includes(ai.phase) || ai.running;
  let action = '';
  if (ai.phase === 'kein-ollama') action = `<button class="btn btn-primary" data-act="ai-install-ollama">${icon('update')} ${esc(t('ai.installOllama'))}</button>`;
  else if (ai.phase === 'kein-modell' && ai.recommended) action = `<button class="btn btn-primary" data-act="ai-setup-model" data-model="${ai.recommended.name}" data-size="${ai.recommended.sizeGB}">${icon('update')} ${esc(t('ai.setup', { label: ai.recommended.label, gb: ai.recommended.sizeGB }))}</button>`;
  else if (ai.phase === 'fehler') action = `<button class="btn btn-primary" data-act="ai-connect">${esc(t('ai.reconnect'))}</button>`;
  else if (ai.phase === 'idle') action = `<button class="btn btn-primary" data-act="ai-connect">${icon('core')} ${esc(t('ai.connect'))}</button>`;
  else if (ready) action = `<button class="btn btn-ghost" data-act="ai-connect">${esc(t('ai.recheck'))}</button>`;
  const o = aiOverview(st);
  return `<section class="card glass mo-hub" data-ai-hub="${esc(ai.phase)}">
    <div class="mo-hub-main">
      <span class="led led-${ready ? 'ok' : ai.phase === 'fehler' ? 'danger' : busy ? 'idle led-pulse' : 'warn'}"></span>
      <div><p class="eyebrow">${esc(t('mo.hubStatus'))}</p><h2 data-ai-phase>${esc(PHASE[ai.phase] || '')}</h2>
        <p class="muted small">${ready ? esc(t('mo.hubReady', { model: ai.model, s: ai.ms ? num((ai.ms / 1000).toFixed(1)) : '–' })) : esc(ai.detail || t('mo.hubNotReady'))}</p></div>
      <div class="mo-hub-act">${action}</div>
    </div>
    <div class="mo-hub-grid">
      <div><span class="muted small">${esc(t('mo.mode'))}</span><b data-ai-mode>${esc(manual ? t('mo.modeManual', { m: manualEx?.label || s.modelChoice }) : t('mo.modeAuto'))}</b>
        <small class="muted">${esc(manual ? t('mo.modeManualHint') : t('mo.modeAutoHint'))}</small></div>
      <div><span class="muted small">${esc(t('mo.connectedTested'))}</span><b>${o.connected}</b><small class="muted">${esc(t('mo.ofUsable', { n: o.available }))}${o.failing ? ` · ${esc(t('mo.withError', { n: o.failing }))}` : ''}</small></div>
      <div><span class="muted small">${esc(t('mo.costs'))}</span><b>0 €</b><small class="muted">${esc(t('mo.costsHint'))}</small></div>
    </div>
  </section>`;
}

function collabCard(s) {
  return `<section class="card glass" style="margin-bottom:16px">
    <header class="card-head"><h2>${icon('core')} ${esc(t('mo.collab'))}</h2></header>
    <div class="seg" role="group" aria-label="${esc(t('mo.collab'))}">${[['auto', t('mo.modeAuto')], ['always', t('mo.always')], ['never', t('mo.never')]].map(([v, l]) => `<button class="${s.collab === v ? 'on' : ''}" data-act="collab" data-v="${v}">${esc(l)}</button>`).join('')}</div>
    <p class="muted small">${esc(t('mo.collabHint'))}</p>
    <div class="two">
      <label class="field">${esc(t('mo.maxExperts'))} <output>${s.maxExperts}</output><input type="range" min="2" max="5" step="1" data-set="maxExperts" value="${s.maxExperts}"></label>
      <div>
        <label class="switch"><input type="checkbox" data-set="synthesize" ${s.synthesize ? 'checked' : ''}><span></span> ${esc(t('mo.synthesize'))}</label>
        <label class="switch"><input type="checkbox" data-set="localSequential" ${s.localSequential !== false ? 'checked' : ''}><span></span> ${esc(t('mo.sequential'))}</label>
        <p class="muted small">${esc(t('mo.onlyFree'))}</p>
      </div>
    </div>
  </section>`;
}

function localCard(s) {
  return `<section class="card glass" style="margin-bottom:16px">
    <header class="card-head"><h2>${icon('bolt')} ${esc(t('mo.localFree'))}</h2><span class="tag tag-ok">0 €</span></header>
    <div class="inline-fields">
      <label class="field">${esc(t('mo.ollamaUrl'))}<input data-set="ollamaUrl" value="${esc(s.ollamaUrl)}" spellcheck="false" inputmode="url"></label>
      <button class="btn btn-primary" data-act="discover-ollama">${esc(t('mo.discover'))}</button>
    </div>
    <details class="help"><summary>${esc(t('mo.ollamaHelp'))}</summary>
      <ol><li>${esc(t('mo.oh1'))}</li>
        <li>${esc(t('mo.oh2'))} <code>ollama pull llama3.2</code>, <code>ollama pull mistral</code>, <code>ollama pull qwen2.5-coder:7b</code>.</li>
        <li>${esc(t('mo.oh3'))} <code>OLLAMA_ORIGINS</code> = <code>${esc(location.origin)}</code></li>
        <li>${esc(t('mo.oh4'))}</li></ol>
    </details>
    <div class="inline-fields" style="margin-top:12px">
      <button class="btn btn-ghost" data-act="add-openai">${esc(t('mo.addLocal'))}</button>
    </div>
  </section>`;
}

function cloudCard(s, st) {
  return `<section class="card glass" style="margin-bottom:16px">
    <header class="card-head"><h2>${icon('globe')} ${esc(t('mo.cloud'))}</h2><span class="tag tag-warn">${esc(t('mo.optional'))}</span></header>
    <p class="muted small">${esc(t('mo.cloudIntro'))}</p>
    <div class="inline-fields">
      <label class="field">${esc(t('mo.proxyUrl'))}<input data-set="proxyUrl" value="${esc(s.proxyUrl)}" placeholder="https://ccc-proxy.<konto>.workers.dev" spellcheck="false" inputmode="url"></label>
      <button class="btn btn-ghost" data-act="discover-proxy" ${s.proxyUrl ? '' : 'disabled'}>${esc(t('mo.checkProxy'))}</button>
    </div>
    <ul class="cat-list" style="margin-top:14px">${CATALOG.map((c) => {
      const cs = catalogStatus(c, st);
      return `<li><span class="led led-${cs.led}"></span><div><b>${esc(catName(c))}</b><small>${esc(c.vendor)} · ${esc(catNote(c))}</small></div><span class="muted small">${esc(cs.text)}</span>${costTag(c.cost)}</li>`;
    }).join('')}</ul>
  </section>`;
}

function expertsCard(st) {
  return `<section class="card glass" style="margin-bottom:16px">
    <header class="card-head"><h2>${icon('plug')} ${esc(t('mo.experts'))}</h2><span class="muted small">${st.experts.length}</span></header>
    <ul class="expert-list">${st.experts.map((e) => {
      const avg = e.stats?.ok ? Math.round(e.stats.scoreSum / e.stats.ok) : null;
      const ms = e.stats?.ok ? (e.stats.msSum / e.stats.ok / 1000).toFixed(1) : null;
      return `<li class="expert glass"><span class="led led-${e.status === 'ok' ? 'ok' : e.status === 'error' ? 'danger' : 'warn'}"></span>
        <div><b>${esc(e.label)}</b> ${costTag(e.cost)}
          <div class="meta"><span>${esc(e.local ? t('mo.local') : t('mo.external', { v: e.vendorKey }))}</span><span>${esc(e.status === 'ok' ? t('mo.connectedLower') : e.status === 'error' ? t('mo.errorMsg', { e: e.lastError }) : t('mo.untested'))}</span>
          ${e.stats?.calls ? `<span>${esc(t('mo.calls', { n: e.stats.calls }))}</span><span>${esc(t('mo.avgScore', { n: avg ?? '–' }))}</span><span>Ø ${ms ?? '–'} s</span><span>${esc(t('mo.wins', { n: e.stats.wins }))}</span>` : ''}</div></div>
        <div class="acts">
          <label class="switch" title="${esc(t('mo.active'))}"><input type="checkbox" data-change="expert-enable" data-id="${esc(e.id)}" ${e.enabled ? 'checked' : ''}><span></span></label>
          <button class="btn btn-ghost btn-sm" data-act="expert-test" data-id="${esc(e.id)}">${esc(t('mo.test'))}</button>
          <button class="icon-btn sm ghost" data-act="expert-remove" data-id="${esc(e.id)}" aria-label="${esc(t('mo.remove'))}">${icon('trash')}</button>
        </div></li>`;
    }).join('') || `<li class="empty">${esc(t('mo.noExperts'))}</li>`}</ul>
  </section>`;
}

function privacyCard(s, st) {
  const granted = Object.keys(st.consents).filter((k) => st.consents[k]);
  return `<section class="card glass" style="margin-bottom:16px">
    <header class="card-head"><h2>${icon('memory')} ${esc(t('mo.privacy'))}</h2></header>
    <label class="switch"><input type="checkbox" data-set="allowResearch" ${s.allowResearch ? 'checked' : ''}><span></span> ${esc(t('mo.allowResearch'))}</label>
    <label class="switch"><input type="checkbox" data-set="shareMemoryExternal" ${s.shareMemoryExternal ? 'checked' : ''}><span></span> ${esc(t('mo.shareMemory'))}</label>
    <p class="muted small">${esc(t('mo.privacyHint'))} ${esc(t('mo.consents'))} ${granted.map((k) => `<b>${esc(k)}</b>`).join(', ') || esc(t('mo.none'))} ${Object.keys(st.consents).length ? `<button class="link-btn" data-act="consents-reset">${esc(t('mo.revoke'))}</button>` : ''}</p>
  </section>`;
}

function logCard(st) {
  return `<section class="card glass">
    <header class="card-head"><h2>${icon('doc')} ${esc(t('mo.log'))}</h2>${st.aiLog.length ? `<button class="link-btn" data-act="log-clear">${esc(t('mo.clear'))}</button>` : ''}</header>
    <div class="tbl-wrap log"><table class="tbl"><thead><tr><th>${esc(t('mo.time'))}</th><th>${esc(t('mo.target'))}</th><th>${esc(t('mo.model'))}</th><th>${esc(t('mo.chars'))}</th><th>${esc(t('mo.duration'))}</th><th>${esc(t('mo.status'))}</th></tr></thead><tbody>
      ${st.aiLog.slice(0, 25).map((l) => `<tr><td title="${relTime(l.ts)}">${fmtTime(l.ts, true)}</td><td>${esc(l.target)}</td><td>${esc(l.model)}${l.note ? ` <small class="muted">${esc(l.note)}</small>` : ''}</td><td>${l.chars}</td><td>${l.ms ? `${(l.ms / 1000).toFixed(1)} s` : '–'}</td><td><span class="lvl lvl-${l.status === 'ok' ? 'ok' : 'danger'}">${esc(l.status)}</span></td></tr>`).join('') || `<tr><td colspan="6" class="muted">${esc(t('mo.noLog'))}</td></tr>`}
    </tbody></table></div>
  </section>`;
}

let advOpen = false;
export default {
  id: 'models',
  get title() { return t('nav.models'); },
  icon: 'plug',
  render(st) {
    const s = st.settings;
    return `<div class="page mo">
      <header class="page-head"><div><h1>${esc(t('mo.title'))}</h1>
        <p class="muted">${esc(t('mo.intro'))}</p></div></header>
      ${hubCard(st)}
      ${expertsCard(st)}
      ${managerCard(st)}
      <details class="card mo-adv" data-mo-adv ${advOpen ? 'open' : ''}><summary data-act="mo-adv"><b>${esc(t('mo.advanced'))}</b> <span class="muted small">${esc(t('mo.advancedHint'))}</span></summary>
        <div class="mo-adv-body">
          ${collabCard(s)}
          ${browserCard(st)}
          ${localCard(s)}
          ${cloudCard(s, st)}
          ${privacyCard(s, st)}
          ${logCard(st)}
        </div>
      </details>
    </div>`;
  },

  onMount(root, ctx) {
    if (!lastSnapshot().hw || Date.now() - lastSnapshot().at > 15000) refreshManager(ctx, false);
  },
  async onAct(act, el, ctx) {
    const s = store.get().settings;
    if (act === 'mo-adv') { advOpen = !el.parentElement.open; return; } // Zustand merken, natives Auf-/Zuklappen
    if (act === 'mm-refresh') return refreshManager(ctx);
    if (act === 'mm-cancel') { pullCtrl?.abort(); return; }
    if (act === 'mm-connect') {
      try { const n = await connectInstalled(); toast(n ? tn('mo.nConnected', n) : t('mo.allConnected'), 'ok'); } catch (e) { toast(t('mo.connectFailed', { e: e.message }), 'danger'); }
      return refreshManager(ctx);
    }
    if (act === 'mm-pull') {
      const name = el.dataset.name;
      const c = STARTER.find((x) => x.name === name);
      const hw = lastSnapshot().hw || {};
      const ok = await confirmDialog(t('mo.pullAsk', { label: c?.label || name, gb: c ? num(c.sizeGB) : '?', lic: c?.license || 'ollama.com/library', ram: c?.minRamGB || '?', dev: hw.ramGB ? t('mo.thisDev', { n: hw.ramGB }) : '' }), { title: t('mo.pullTitle'), ok: t('mo.downloadBtn'), danger: false });
      if (!ok) return;
      mm = { ...mm, pulling: name, pct: 0, phase: t('mo.starting'), err: '' };
      pullCtrl = new AbortController();
      ctx.rerender();
      try {
        await pullModel(name, { signal: pullCtrl.signal, onProgress: (p) => { mm.phase = p.status; if (p.pct != null) mm.pct = p.pct; const bar = document.querySelector('.mm-progress'); if (bar) { bar.querySelector('span').style.setProperty('--w', `${mm.pct || 3}%`); bar.firstChild.nextSibling.textContent = ` · ${p.status}${mm.pct != null ? ` · ${mm.pct} %` : ''}`; } } });
        toast(t('mo.pulled', { n: c?.label || name }), 'ok', 5000);
        // Wie die Ein-Klick-Einrichtung im Dashboard: neues Modell wird das Automatik-Modell und echt geprüft
        // (eine manuelle Modellwahl bleibt unangetastet)
        const st0 = store.get().settings;
        if (!st0.modelChoice || st0.modelChoice === 'auto') {
          actions.setSettings({ aiAuto: { model: name, verifiedAt: 0 } });
          import('../ai/autoconnect.js').then(({ autoConnectAI }) => autoConnectAI({ force: true })).catch(() => {});
        }
        ctx.renderStatus();
      } catch (e) { mm.err = t('mo.dlFailed', { e: e.message }); }
      mm.pulling = null; pullCtrl = null;
      return refreshManager(ctx);
    }
    if (act === 'mm-load' || act === 'mm-unload') {
      el.disabled = true;
      try { await setLoaded(el.dataset.name, act === 'mm-load'); } catch (e) { if (act === 'mm-load') health.report('model-switch-failed', { subject: el.dataset.name, cause: `Modell „${el.dataset.name}“ ließ sich nicht laden (${e.message})` }); toast(t(act === 'mm-load' ? 'mo.loadFailed' : 'mo.unloadFailed', { e: e.message }), 'danger'); }
      return refreshManager(ctx);
    }
    if (act === 'mm-delete') {
      if (!(await confirmDialog(t('mo.deleteAsk', { n: el.dataset.name }), { ok: t('mo.delete') }))) return;
      try { await deleteModel(el.dataset.name); toast(t('mo.deleted'), 'ok'); } catch (e) { toast(t('mo.deleteFailed', { e: e.message }), 'danger'); }
      ctx.renderStatus();
      return refreshManager(ctx);
    }
    if (act === 'collab') { actions.setSettings({ collab: el.dataset.v }); return; }
    if (act === 'webllm-download') {
      const m = BROWSER_MODELS.find((x) => x.id === el.dataset.id);
      if (!m) return;
      const ok = await confirmDialog(t('mo.webllmAsk', { n: m.name, gb: num((m.vramMB / 1000).toFixed(1)) }), { ok: t('mo.downloadBtn'), title: t('mo.browserTitle'), danger: false });
      if (!ok) return;
      document.querySelectorAll('.webllm-dl').forEach((b) => (b.disabled = true));
      try {
        await loadBrowserModel(m.id);
        store.update((s) => { s.browserModels = [...new Set([...(s.browserModels || []), m.id])]; });
        actions.upsertExpert(browserExpert(m));
        actions.updateExpert(`webllm:webllm:${m.id}`, { status: 'ok', enabled: true });
        toast(t('mo.webllmReady', { n: m.name }), 'ok', 5000);
      } catch (e) {
        toast(t('mo.webllmFailed', { e: e.message }), 'danger', 8000);
      }
      ctx.rerender();
      ctx.renderStatus();
    }
    if (act === 'webllm-remove') {
      const m = BROWSER_MODELS.find((x) => x.id === el.dataset.id);
      if (!m || !(await confirmDialog(t('mo.webllmRemoveAsk', { n: m.name }), { ok: t('mo.delete') }))) return;
      try { await removeModel(m.id); } catch { /* Cache evtl. schon leer */ }
      store.update((s) => { s.browserModels = (s.browserModels || []).filter((x) => x !== m.id); s.experts = s.experts.filter((e) => e.model !== m.id || e.provider !== 'webllm'); });
      toast(t('mo.removed', { n: m.name }));
      ctx.renderStatus();
    }
    if (act === 'discover-ollama') {
      el.disabled = true; el.textContent = t('mo.searching');
      try {
        const names = await discoverOllama(s.ollamaUrl);
        if (!names.length) toast(t('mo.noModels'), 'info', 5000);
        names.forEach((n) => actions.upsertExpert(makeExpert({ provider: 'ollama', vendorKey: 'ollama', model: n, label: `${n} · Ollama`, cost: 'free', local: true })));
        if (names.length) toast(t('mo.found', { n: names.length }), 'ok');
      } catch (e) {
        toast(t('mo.ollamaUnreachable', { e: e.message }), 'danger', 6000);
      }
      ctx.rerender();
    }
    if (act === 'add-openai') {
      const r = await modal({
        title: t('mo.addTitle'),
        body: `<p>${esc(t('mo.addBody'))}</p>
          <label class="field">${esc(t('mo.endpoint'))}<input id="oa-ep" value="http://localhost:1234/v1/chat/completions" spellcheck="false"></label>
          <label class="field">${esc(t('mo.modelName'))}<input id="oa-model" placeholder="qwen2.5-7b-instruct" spellcheck="false" autofocus></label>`,
        actions: [{ label: t('common.cancel'), value: null }, { label: t('mo.add'), cls: 'btn-primary', getValue: (w) => ({ ep: w.querySelector('#oa-ep').value.trim(), model: w.querySelector('#oa-model').value.trim() }) }],
      });
      if (r?.ep && r.model) {
        if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|192\.168\.|10\.|.*\.local)/.test(r.ep)) {
          toast(t('mo.onlyLocal'), 'danger', 5000);
          return;
        }
        actions.upsertExpert(makeExpert({ provider: 'openai', vendorKey: 'openai-compat', model: r.model, endpoint: r.ep, label: `${r.model} · ${t('mo.local')}`, cost: 'free', local: true }));
      }
    }
    if (act === 'discover-proxy') {
      try {
        const list = await discoverProxy(s.proxyUrl);
        let n = 0;
        for (const p of list) for (const m of p.models || []) {
          actions.upsertExpert(makeExpert({ provider: 'proxy', vendorKey: p.key, model: m, label: `${m} · ${p.key}`, cost: p.paid ? 'paid' : (CATALOG.find((c) => c.key === p.key)?.cost || 'free-tier'), local: false }));
          n++;
        }
        const failed = list.filter((p) => p.error);
        toast(n ? t('mo.proxyN', { n }) : t('mo.proxyNone'), n ? 'ok' : 'info', 5000);
        failed.forEach((p) => toast(t('mo.proxyKeyErr', { k: p.key, e: p.error }), 'danger', 8000));
      } catch (e) {
        toast(t('mo.proxyUnreachable', { e: e.message }), 'danger', 5000);
      }
    }
    if (act === 'expert-test') {
      const ex = store.get().experts.find((x) => x.id === el.dataset.id);
      if (!ex) return;
      if (!ex.local && !store.get().consents[ex.vendorKey]) {
        if (!(await confirmDialog(t('mo.testAsk', { v: ex.vendorKey }), { ok: t('mo.send'), danger: false }))) return;
        actions.setConsent(ex.vendorKey, true);
      }
      el.disabled = true; el.textContent = t('mo.testing');
      try {
        const r = await callExpert(ex, [{ role: 'user', content: 'Antworte nur mit dem Wort OK.' }], s, { timeout: 60000, maxTokens: 32 });
        if (!String(r?.content || '').trim()) throw new Error(t('mo.emptyAnswer')); // „Verbunden“ nur nach echter Antwort
        actions.updateExpert(ex.id, { status: 'ok', lastError: '' });
        actions.logAI({ target: ex.local ? `lokal · ${ex.provider}` : `extern · ${ex.vendorKey}`, model: ex.model, chars: 27, ms: r.ms, status: 'ok', note: 'Verbindungstest' });
        toast(`${ex.label}: „${r.content.slice(0, 30)}“ (${(r.ms / 1000).toFixed(1)} s)`, 'ok');
      } catch (e) {
        actions.updateExpert(ex.id, { status: 'error', lastError: e.message });
        actions.logAI({ target: ex.local ? `lokal · ${ex.provider}` : `extern · ${ex.vendorKey}`, model: ex.model, chars: 27, ms: 0, status: 'error', note: e.message });
        toast(`${ex.label}: ${e.message}`, 'danger', 5000);
      }
      ctx.renderStatus();
      if (el.closest('[data-mm]')) return refreshManager(ctx); // Zeile im Modellmanager sofort mit echtem Ergebnis
    }
    if (act === 'expert-remove') {
      const ex = store.get().experts.find((x) => x.id === el.dataset.id);
      if (ex && (await confirmDialog(t('mo.removeAsk', { n: ex.label }), { ok: t('mo.remove') }))) actions.removeExpert(ex.id);
    }
    if (act === 'log-clear' && (await confirmDialog(t('mo.clearAsk'), { ok: t('mo.clear') }))) actions.clearAILog();
    if (act === 'consents-reset' && (await confirmDialog(t('mo.revokeAsk'), { ok: t('mo.revoke') }))) {
      store.update((x) => (x.consents = {}));
    }
  },

  async onChange(el, ctx) {
    if (el.dataset.change === 'expert-enable') {
      const ex = store.get().experts.find((x) => x.id === el.dataset.id);
      if (el.checked && ex?.cost === 'paid') {
        const ok = await confirmDialog(t('mo.paidAsk', { n: ex.label }), { ok: t('mo.paidOk'), title: t('mo.paidTitle') });
        if (!ok) { el.checked = false; return; }
      }
      actions.updateExpert(el.dataset.id, { enabled: el.checked });
      ctx.renderStatus();
      return;
    }
    const key = el.dataset.set;
    if (!key) return;
    let val = el.type === 'checkbox' ? el.checked : el.type === 'range' ? parseInt(el.value, 10) : el.value.trim();
    if (key === 'allowPaid' && val) {
      const ok = await confirmDialog(t('mo.allowPaidAsk'), { ok: t('mo.allowPaidOk'), title: t('mo.paidTitle') });
      if (!ok) { el.checked = false; return; }
    }
    if ((key === 'ollamaUrl' || key === 'proxyUrl') && val && !/^https?:\/\//.test(val)) { toast(t('mo.badUrl'), 'danger'); return; }
    actions.setSettings({ [key]: val });
    if (el.type === 'range') el.previousElementSibling.textContent = val;
    ctx.renderStatus();
  },
};
