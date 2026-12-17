// Live-Aktivität (v1.5 ORBIT, D-070): was CC gerade wirklich tut – Auftrag, zuständiger Agent, erledigte Schritte,
// Status, Rückfragen/Fehler, Ergebnis, Abbruch. Nur echte Ereignisse aus der Antwort-Pipeline (onStage, Freigaben,
// Ergebnis); nichts wird vorgetäuscht. Nur im Arbeitsspeicher (höchstens 8 Einträge), keine Speicherung, kein Netz.
const MAX = 8;
// Aufgabentyp → zuständiger Agent aus dem Agentenregister
export const AGENT_BY_TYPE = { code: 'coding', research: 'research', reasoning: 'research', planning: 'productivity', creative: 'productivity', chat: 'cc' };

const list = [];
const subs = new Set();
const emit = () => subs.forEach((f) => { try { f(list); } catch { /* Anzeige darf nie den Ablauf stören */ } });
let seq = 0;

export const activity = {
  get list() { return list; },
  get active() { return list.find((a) => a.status === 'running' || a.status === 'permission') || null; },
  on(f) { subs.add(f); return () => subs.delete(f); },
  start(title, agent = 'cc') {
    const a = { id: `act${++seq}`, title: String(title || '').slice(0, 140), agent, status: 'running', steps: [], result: '', error: '', t0: Date.now(), t1: 0 };
    list.unshift(a);
    list.splice(MAX);
    emit();
    return a.id;
  },
  get(id) { return list.find((a) => a.id === id); },
  setAgent(id, agent) { const a = this.get(id); if (a && agent) { a.agent = agent; emit(); } },
  step(id, text) {
    const a = this.get(id);
    const s = String(text || '').trim();
    if (!a || !s || a.steps[a.steps.length - 1]?.text === s) return; // gleiche Meldung nicht doppelt
    a.steps.push({ text: s.slice(0, 200), ts: Date.now() });
    if (a.steps.length > 30) a.steps.shift();
    emit();
  },
  waitPermission(id, on) { const a = this.get(id); if (a && (a.status === 'running' || a.status === 'permission')) { a.status = on ? 'permission' : 'running'; emit(); } },
  finish(id, { ok = true, result = '', error = '', cancelled = false } = {}) {
    const a = this.get(id);
    if (!a) return;
    a.status = cancelled ? 'cancelled' : ok ? 'done' : 'error';
    a.result = String(result || '').replace(/\s+/g, ' ').slice(0, 160);
    a.error = String(error || '').slice(0, 200);
    a.t1 = Date.now();
    emit();
  },
};
