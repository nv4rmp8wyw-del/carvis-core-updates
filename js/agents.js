// Agentensystem: Register der Agenten und Ablaufsteuerung (Workflows) mit Vorschau, Bestätigung, Not-Stopp und Protokoll.
// Ehrlichkeit: Agenten sind hier regelbasierte Module. Nur was tatsächlich läuft, hat den Status „aktiv“.
import { t, langInfo } from './i18n.js';
import { store, actions } from './store.js';
import { agentClient } from './agent-client.js';
import { wikiSearch } from './ai/research.js';
import { aiOverview } from './views/models.js';
import { ai } from './ai/autoconnect.js';
import { health } from './health.js';
import { voice } from './voice.js';
const aiPhase = () => ai.phase;
const healthStopped = () => health.stopped;
const voiceReady = () => !!(voice.sttSupported || voice.ttsSupported);

export const STATUS = {
  aktiv: { get label() { return t('ag.st.aktiv'); }, cls: 'tag-ok' },
  arbeitet: { get label() { return t('ag.st.arbeitet'); }, cls: 'tag-warn' },
  genehmigung: { get label() { return t('ag.st.genehmigung'); }, cls: 'tag-warn' },
  fehler: { get label() { return t('ag.st.fehler'); }, cls: 'tag-danger' },
  modell: { get label() { return t('ag.st.modell'); }, cls: 'tag-warn' },
  agent: { get label() { return t('ag.st.agent'); }, cls: 'tag-warn' },
  geplant: { get label() { return t('ag.st.geplant'); }, cls: 'tag-plan' },
};

/** Jeder Agent: was er wirklich kann und welchen Status er gerade hat. */
export const AGENTS = [
  { id: 'research', get name() { return t('ag.research.name'); }, icon: 'globe', get desc() { return t('ag.research.desc'); }, status: () => (navigator.onLine ? 'aktiv' : 'geplant'), go: '#/chat' , get perm() { return t('ag.research.perm'); }, get limit() { return t('ag.research.limit'); } },
  { id: 'coding', get name() { return t('ag.coding.name'); }, icon: 'code', get desc() { return t('ag.coding.desc'); }, status: (s) => (aiOverview(s).available ? 'aktiv' : 'modell'), go: '#/models' , get perm() { return t('ag.coding.perm'); }, get limit() { return t('ag.coding.limit'); } },
  { id: 'computer', get name() { return t('ag.computer.name'); }, icon: 'dashboard', get desc() { return t('ag.computer.desc'); }, status: () => (agentClient.connected ? 'aktiv' : 'agent'), go: '#/computer' , get perm() { return t('ag.computer.perm'); }, get limit() { return t('ag.computer.limit'); } },
  { id: 'browser', get name() { return t('ag.browser.name'); }, icon: 'globe', get desc() { return t('ag.browser.desc'); }, status: () => 'geplant' , perm: '–', limit: '–' },
  { id: 'finance', get name() { return t('ag.finance.name'); }, icon: 'doc', get desc() { return t('ag.finance.desc'); }, status: () => 'aktiv', go: '#/finance' , get perm() { return t('ag.finance.perm'); }, limit: '–' },
  { id: 'shopping', get name() { return t('ag.shopping.name'); }, icon: 'task', get desc() { return t('ag.shopping.desc'); }, status: () => 'aktiv', go: '#/finance' , get perm() { return t('ag.shopping.perm'); }, limit: '–' },
  { id: 'productivity', get name() { return t('ag.productivity.name'); }, icon: 'project', get desc() { return t('ag.productivity.desc'); }, status: () => 'aktiv', go: '#/tasks' , get perm() { return t('ag.productivity.perm'); }, limit: '–' },
  { id: 'assistant', get name() { return t('ag.assistant.name'); }, icon: 'core', get desc() { return t('ag.assistant.desc'); }, status: () => 'aktiv', go: '#/carvis' , get perm() { return t('ag.assistant.perm'); }, limit: '–' },
  // 4.1: vorhandene Module als Agenten sichtbar gemacht (keine neue Logik, kein Duplikat): Status aus dem echten Zustand
  { id: 'diagnose', get name() { return t('ag.diagnose.name'); }, icon: 'reset', get desc() { return t('ag.diagnose.desc'); }, status: () => (healthStopped() ? 'genehmigung' : 'aktiv'), go: '#/health', get perm() { return t('ag.diagnose.perm'); }, get limit() { return t('ag.diagnose.limit'); } },
  { id: 'modelle', get name() { return t('ag.modelle.name'); }, icon: 'llm', get desc() { return t('ag.modelle.desc'); }, status: () => (aiPhase() === 'bereit' ? 'aktiv' : aiPhase() === 'kein-ollama' || aiPhase() === 'kein-modell' ? 'modell' : aiPhase() === 'fehler' ? 'fehler' : 'arbeitet'), go: '#/models', get perm() { return t('ag.modelle.perm'); }, get limit() { return t('ag.modelle.limit'); } },
  { id: 'sprache', get name() { return t('ag.sprache.name'); }, icon: 'mic', get desc() { return t('ag.sprache.desc'); }, status: () => (voiceReady() ? 'aktiv' : 'geplant'), go: '#/settings', get perm() { return t('ag.sprache.perm'); }, get limit() { return t('ag.sprache.limit'); } },
  { id: 'qa', get name() { return t('ag.qa.name'); }, icon: 'preview', get desc() { return t('ag.qa.desc'); }, status: () => 'aktiv' , get perm() { return t('ag.qa.perm'); }, get limit() { return t('ag.qa.limit'); } },
];

// ---------- Qualitätsprüfung (QA-Agent) ----------
export function qaCheck(text, { needSources = false, minLen = 40 } = {}) {
  const issues = [];
  if (!text || text.trim().length < minLen) issues.push(t('agm.qaShort'));
  if (needSources && !/https?:\/\//.test(text)) issues.push(t('agm.qaSource'));
  if (/\b(NaN|undefined|null)\b/.test(text)) issues.push(t('agm.qaInvalid'));
  return { ok: issues.length === 0, issues };
}

const fmtB = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);

// ---------- Optimierungsvorschläge aus echten Messwerten ----------
export function suggestions(sys, net) {
  const out = [];
  if (sys) {
    if (sys.cpu?.percent != null && sys.cpu.percent > 85) out.push({ tone: 'warn', text: t('agm.cpu', { n: sys.cpu.percent }) });
    if (sys.memory) {
      const free = sys.memory.available / sys.memory.total;
      if (free < 0.15) out.push({ tone: 'warn', text: t('agm.ram', { n: Math.round(free * 100), a: fmtB(sys.memory.available), b: fmtB(sys.memory.total), p: sys.processes?.[0]?.name || '–' }) });
    }
    for (const d of sys.disks || []) {
      const free = d.free / d.total;
      if (free < 0.1) out.push({ tone: 'danger', text: t('agm.disk', { d: d.path, n: Math.round(free * 100), a: fmtB(d.free) }) });
    }
    if ((sys.autostart || []).length > 10) out.push({ tone: 'info', text: t('agm.autostart', { n: sys.autostart.length }) });
  }
  for (const r of net?.results || []) {
    if (r.loss > 0) out.push({ tone: 'warn', text: t('agm.loss', { h: r.host, n: r.loss }) });
    else if (r.medianMs != null && r.medianMs > 150) out.push({ tone: 'warn', text: t('agm.slow', { h: r.host, n: r.medianMs }) });
    if (r.dnsMs != null && r.dnsMs > 150) out.push({ tone: 'info', text: t('agm.dns', { h: r.host, n: r.dnsMs }) });
    if (r.dnsError) out.push({ tone: 'danger', text: t('agm.dnsErr', { h: r.host, e: r.dnsError }) });
  }
  if (!out.length) out.push({ tone: 'ok', text: t('pf.f.ok') });
  return out;
}

// ---------- Ablaufsteuerung ----------
export const run = { current: null, stop: false };

export function requestStop() {
  run.stop = true;
  // Not-Stopp leert auch die Warteschlange: nach dem Stopp startet nichts automatisch weiter.
  queue.waiting.splice(0).forEach((t) => { t.status = 'abgebrochen'; });
  if (agentClient.connected) agentClient.stop().catch(() => {});
}

const logAct = (text, icon = 'bolt') => store.update(() => {}, { text, icon });

function sysText(sys, net) {
  const L = [t('agm.platform', { p: sys.platform, n: sys.cores })];
  if (sys.cpu?.percent != null) L.push(`CPU: ${sys.cpu.percent} % (${sys.cpu.method})`);
  if (sys.memory) L.push(t('agm.ramUsed', { a: fmtB(sys.memory.total - sys.memory.available), b: fmtB(sys.memory.total) }));
  for (const d of sys.disks || []) L.push(t('agm.diskLine', { d: d.path, a: fmtB(d.free), b: fmtB(d.total) }));
  if (sys.processes?.length) L.push(t('agm.procs') + ' ' + sys.processes.slice(0, 5).map((p) => `${p.name} (${fmtB(p.bytes)})`).join(', '));
  L.push(t('agm.autoLine', { n: (sys.autostart || []).length }));
  for (const r of net?.results || []) L.push(t('agm.netLine', { h: `${r.host}:${r.port}`, m: r.medianMs ?? '–', l: r.loss, d: r.dnsMs ?? '–' }));
  return L.join('\n');
}

export const WORKFLOWS = [
  {
    id: 'week',
    get name() { return t('wf.week.name'); },
    get desc() { return t('wf.week.desc'); },
    needs: [],
    steps: [
      { agent: 'productivity', get title() { return t('wf.week.s1'); }, run: (c) => {
        const s = store.get();
        const open = s.tasks.filter((x) => !x.done);
        c.text = `# ${t('agm.week')}\n\n${t('agm.weekSum', { n: open.length, p: s.projects.length })}\n\n` +
          s.projects.map((p) => `## ${p.name}\n` + (s.tasks.filter((x) => x.projectId === p.id && !x.done).map((x) => `- [${x.priority}] ${x.title}${x.due ? ` (${t('agm.due', { d: x.due })})` : ''}`).join('\n') || `- ${t('agm.noOpen')}`)).join('\n\n');
        return t('agm.openFound', { n: open.length });
      } },
      { agent: 'productivity', get title() { return t('wf.week.s2'); }, run: (c) => { c.doc = actions.addDocument({ title: `${t('agm.week')} ${new Date().toLocaleDateString(langInfo().speech)}`, content: c.text }); return t('wf.msg.docCreated'); } },
      { agent: 'qa', get title() { return t('wf.week.s3'); }, run: (c) => { const q = qaCheck(c.text); if (!q.ok) throw new Error(q.issues.join(' ')); return t('wf.msg.checkOk'); } },
    ],
  },
  {
    id: 'research',
    get name() { return t('wf.research.name'); },
    get desc() { return t('wf.research.desc'); },
    needs: [],
    params: [{ name: 'thema', get label() { return t('wf.research.p.thema'); }, get placeholder() { return t('wf.research.p.themaPh'); } }],
    steps: [
      { agent: 'research', get title() { return t('wf.research.s1'); }, run: async (c) => {
        const hits = await wikiSearch(c.params.thema, { limit: 3 });
        if (!hits.length) throw new Error(t('wf.msg.noHits'));
        c.hits = hits;
        return `${hits.length} Treffer`;
      } },
      { agent: 'productivity', get title() { return t('wf.research.s2'); }, run: (c) => {
        c.text = `# Recherche: ${c.params.thema}\n\n` + c.hits.map((h) => `## ${h.title}\n${h.extract || h.text || ''}\n\nQuelle: ${h.url}`).join('\n\n');
        c.doc = actions.addDocument({ title: `Recherche: ${c.params.thema}`, content: c.text });
        return t('wf.msg.docCreated');
      } },
      { agent: 'qa', get title() { return t('wf.research.s3'); }, run: (c) => { const q = qaCheck(c.text, { needSources: true }); if (!q.ok) throw new Error(q.issues.join(' ')); return t('wf.msg.checkOk'); } },
    ],
  },
  {
    id: 'syscheck',
    get name() { return t('wf.syscheck.name'); },
    get desc() { return t('wf.syscheck.desc'); },
    needs: ['agent'],
    steps: [
      { agent: 'computer', get title() { return t('wf.syscheck.s1'); }, run: async (c) => { c.sys = await agentClient.system(); return `${c.sys.platform}, ${t('pf.cores', { n: c.sys.cores })}`; } },
      { agent: 'computer', get title() { return t('wf.syscheck.s2'); }, run: async (c) => { c.net = await agentClient.net(['1.1.1.1:443', 'github.com:443']); return t('agm.targets', { n: c.net.results.length }); } },
      { agent: 'productivity', get title() { return t('wf.syscheck.s3'); }, run: (c) => {
        const tips = suggestions(c.sys, c.net).map((x) => `- ${x.text}`).join('\n');
        c.text = `# ${t('agm.pcCheck')}\n\n${sysText(c.sys, c.net)}\n\n## ${t('agm.tipsHead')}\n${tips}`;
        c.doc = actions.addDocument({ title: `PC-Check ${new Date().toLocaleString(langInfo().speech)}`, content: c.text });
        return t('wf.msg.reportCreated');
      } },
      { agent: 'qa', get title() { return t('wf.syscheck.s4'); }, run: (c) => { const q = qaCheck(c.text); if (!q.ok) throw new Error(q.issues.join(' ')); return t('wf.msg.checkOk'); } },
    ],
  },
  {
    id: 'savedoc',
    get name() { return t('wf.savedoc.name'); },
    get desc() { return t('wf.savedoc.desc'); },
    needs: ['agent'],
    params: [{ name: 'dokument', get label() { return t('wf.savedoc.p.dokument'); }, type: 'doc' }, { name: 'datei', get label() { return t('wf.savedoc.p.datei'); }, placeholder: 'notiz.txt' }],
    steps: [
      { agent: 'productivity', get title() { return t('wf.savedoc.s1'); }, run: (c) => {
        const d = store.get().documents.find((x) => x.id === c.params.dokument);
        if (!d) throw new Error(t('wf.msg.docMissing'));
        if (!/^[\w .-]{1,80}$/.test(c.params.datei || '') || c.params.datei.startsWith('.')) throw new Error(t('wf.msg.badName'));
        c.text = `${d.title}\n\n${d.content}`;
        return `„${d.title}“ geladen`;
      } },
      { agent: 'computer', get title() { return t('wf.savedoc.s2'); }, run: async (c) => { c.prop = await agentClient.propose(c.params.datei, c.text); return `Vorschau: ${c.prop.preview.path}`; } },
      { agent: 'computer', get title() { return t('wf.savedoc.s3'); }, confirm: (c) => t('agm.newFile', { b: c.prop.preview.bytes, p: c.prop.preview.path }), run: async (c) => { await agentClient.confirm(c.prop.id); return t('wf.msg.fileCreated'); }, onDeny: async (c) => { await agentClient.cancel(c.prop.id).catch(() => {}); } },
    ],
  },
];

// ---------- Zentrale Aufgabenwarteschlange (4.0) ----------
// Genau EIN Ablauf läuft gleichzeitig (keine parallelen Agentenprozesse), weitere warten in der Schlange.
// Jeder Schritt hat ein Zeitlimit; Bestätigungsschritte warten auf den Nutzer ohne Zeitlimit.
// Ehrlich: Ein Schritt im Browser lässt sich nach Zeitüberschreitung nicht hart abbrechen – sein Ergebnis wird verworfen
// und der Ablauf gilt als fehlgeschlagen. Aktionen des Desktop-Agenten stoppt der Not-Stopp im Agenten selbst.
export const STEP_TIMEOUT_MS = 60000;
export const MAX_QUEUE = 8;
export const queue = { waiting: [], current: null };
let pumping = false;

/** Status eines Agenten gemäß Register: laufende Aufgabe hat Vorrang vor der Grundverfügbarkeit. */
export function agentStatus(a, s = store.get()) {
  const cur = run.current && !run.current.finished ? run.current : null;
  const step = cur?.steps.find((x) => x.status === 'läuft' || x.status === 'wartet auf Genehmigung');
  if (step && step.agent === a.id) return step.status === 'läuft' ? 'arbeitet' : 'genehmigung';
  const last = (s.agentTasks || []).at(-1);
  if (last && Date.now() - last.ts < 60000 && last.steps?.some((x) => x.agent === a.id && x.status === 'fehler')) return 'fehler';
  return a.status(s);
}

function remember(r, status) {
  store.update((s) => {
    s.agentTasks = [...(s.agentTasks || []), { id: r.id, name: r.wf.name, status, error: r.error, ts: Date.now(), steps: r.steps.map(({ agent, title, status: st, msg }) => ({ agent, title, status: st, msg })) }].slice(-20);
  });
}

/** Ablauf einreihen. Gibt die Aufgabe zurück; startet die Abarbeitung, falls nichts läuft. */
export function enqueue(wf, params, hooks) {
  if (queue.waiting.length >= MAX_QUEUE) throw new Error(t('agm.queueFull', { n: MAX_QUEUE }));
  const task = { id: Math.random().toString(36).slice(2, 9), wf, params, hooks, status: 'wartet', created: Date.now() };
  queue.waiting.push(task);
  hooks.update?.();
  pump();
  return task;
}

/** Wartende Aufgabe entfernen oder laufende per Not-Stopp beenden. */
export function cancelTask(id) {
  const i = queue.waiting.findIndex((t) => t.id === id);
  if (i >= 0) { const [t] = queue.waiting.splice(i, 1); t.status = 'abgebrochen'; logAct(`Aufgabe aus der Warteschlange entfernt: ${t.wf.name}`, 'trash'); t.hooks.update?.(); return true; }
  if (queue.current?.id === id) { requestStop(); return true; }
  return false;
}

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    while (queue.waiting.length) {
      const t = queue.waiting.shift();
      queue.current = t;
      t.status = 'läuft';
      try { t.result = await runWorkflow(t.wf, t.params, t.hooks, t.id); } catch (e) { t.error = e.message; }
      t.status = 'fertig';
      queue.current = null;
      t.hooks.update?.();
    }
  } finally { pumping = false; }
}

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(t('agm.timeout', { s: Math.round(ms / 1000), w: what }))), ms))]);

/** Führt einen Ablauf aus. hooks: { update(), confirm(text) -> Promise<boolean> } */
export async function runWorkflow(wf, params, hooks, id = Math.random().toString(36).slice(2, 9)) {
  run.stop = false;
  const ctx = { params };
  const r = { id, wf, steps: wf.steps.map((s) => ({ agent: s.agent, title: s.title, status: 'wartet', msg: '' })), finished: false, error: '' };
  run.current = r;
  logAct(`Ablauf gestartet: ${wf.name}`);
  hooks.update();
  for (let i = 0; i < wf.steps.length; i++) {
    const st = wf.steps[i];
    const row = r.steps[i];
    if (run.stop) { row.status = 'gestoppt'; r.error = t('agm.stopped'); break; }
    if (wf.needs.includes('agent') && !agentClient.connected) { row.status = 'fehler'; r.error = 'Desktop-Agent nicht verbunden.'; break; }
    row.status = 'läuft';
    hooks.update();
    try {
      if (st.confirm) {
        row.status = 'wartet auf Genehmigung';
        hooks.update();
        const ok = await hooks.confirm(st.confirm(ctx));
        row.status = 'läuft';
        if (!ok) { row.status = 'abgelehnt'; row.msg = t('agm.denied'); r.error = t('agm.deniedErr'); await st.onDeny?.(ctx); break; }
        if (run.stop) { row.status = 'gestoppt'; r.error = t('agm.stopped'); break; }
      }
      row.msg = (await withTimeout(Promise.resolve().then(() => st.run(ctx)), st.timeout || STEP_TIMEOUT_MS, st.title)) || '';
      // Ein während des Schritts ausgelöster Not-Stopp greift vor dem nächsten Schritt (Schleifenanfang).
      row.status = 'fertig';
    } catch (e) {
      row.status = 'fehler';
      row.msg = e.message;
      r.error = `Schritt „${st.title}“ fehlgeschlagen: ${e.message}`;
      break;
    }
    hooks.update();
  }
  r.finished = true;
  remember(r, r.error ? (run.stop ? 'gestoppt' : 'fehler') : 'fertig');
  logAct(r.error ? `Ablauf beendet mit Fehler: ${wf.name}` : `Ablauf abgeschlossen: ${wf.name}`, r.error ? 'trash' : 'task');
  hooks.update();
  return r;
}
