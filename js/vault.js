// v1.6 (D-071): Abgleich des Gehirns mit einem Ordner auf dem PC (nur Windows-App, über den lokalen Agenten).
// Der Ordner enthält eine .md-Datei je Notiz – Obsidian kann ihn als Vault öffnen, Claude Desktop liest/schreibt ihn per MCP.
// Nur nach Einschalten durch den Nutzer (Verbindungen → Gehirn-Ordner). Nichts wird gelöscht: der Agent verschiebt Dateien
// entfernter Notizen in „.papierkorb“ und sichert überschriebene Fassungen in „.versionen“.
import { store, actions } from './store.js';
import * as B from './brain.js';

const PULL_MS = 20000;
let client = null; let timer = null; let pushT = null; let unsub = null; let lastStamp = ''; let busy = false;
export const vaultState = { on: false, path: '', notes: 0, lastSync: 0, error: '', mcp: null };
const subs = new Set();
export const onVault = (f) => { subs.add(f); return () => subs.delete(f); };
const emit = () => subs.forEach((f) => { try { f(vaultState); } catch { /* egal */ } });
const since = () => { try { return Number(localStorage.getItem('ccc.vault.since') || 0); } catch { return 0; } };
const setSince = (v) => { try { localStorage.setItem('ccc.vault.since', String(v)); } catch { /* egal */ } };
const stamp = () => B.notes().map((n) => `${n.id}:${n.updated}`).join('|');
export const vaultEnabled = () => !!store.get().settings.vaultSync;

/** Notizen aus dem Ordner übernehmen (extern bearbeitet oder von Claude Desktop geschrieben). Liefert Anzahl Änderungen. */
export function mergeFromVault(list) {
  let n = 0;
  for (const f of list || []) {
    if (B.wasDeleted(f.id)) continue; // in CC gelöscht: Datei wandert beim nächsten Schreiben in den Papierkorb
    const cur = (f.id && B.getNote(f.id)) || B.byTitle(f.title);
    if (!cur) { B.createNote({ id: f.id || '', title: f.title, body: f.body, tags: f.tags || [], source: 'vault' }); n += 1; continue; }
    if ((f.updated || 0) > (cur.updated || 0) && (cur.body !== f.body || B.key(cur.title) !== B.key(f.title))) {
      B.updateNote(cur.id, { body: f.body, ...(B.key(cur.title) !== B.key(f.title) ? { title: f.title } : {}), tags: f.tags?.length ? f.tags : cur.tags });
      n += 1;
    }
  }
  return n;
}

async function pull() {
  const t0 = Date.now();
  const r = await client.vaultPull(since());
  const changed = mergeFromVault(r.notes);
  setSince(t0 - 2000); // kleine Überlappung gegen Uhr-Ungenauigkeit; doppelte Übernahme ist harmlos (gleicher Inhalt)
  return changed;
}
async function push() {
  const s = stamp();
  if (s === lastStamp) return;
  const r = await client.vaultPush(B.notes());
  lastStamp = s;
  vaultState.path = r.path;
}
async function cycle(full = false) {
  if (busy || !client?.connected || !vaultEnabled()) return;
  busy = true;
  try {
    if (full) { const i = await client.vaultInfo(); Object.assign(vaultState, { path: i.path, notes: i.notes, mcp: i.mcp }); }
    await pull();
    await push();
    Object.assign(vaultState, { on: true, lastSync: Date.now(), error: '' });
  } catch (e) { vaultState.error = e.message || String(e); }
  busy = false; emit();
}

/** Wird nach der Agent-Anmeldung aufgerufen. Läuft nur, wenn der Nutzer den Gehirn-Ordner eingeschaltet hat. */
export function startVaultSync(agentClient) {
  client = agentClient;
  stopVaultSync();
  if (!vaultEnabled()) { vaultState.on = false; emit(); return; }
  cycle(true);
  timer = setInterval(() => { if (!document.hidden) cycle(false); }, PULL_MS);
  unsub = store.subscribe(() => { clearTimeout(pushT); pushT = setTimeout(() => cycle(false), 2000); });
}
export function stopVaultSync() {
  clearInterval(timer); timer = null; clearTimeout(pushT); unsub?.(); unsub = null; lastStamp = '';
  vaultState.on = false;
}
export async function setVault(on, agentClient = client) {
  actions.setSettings({ vaultSync: !!on });
  if (on && agentClient) { setSince(0); startVaultSync(agentClient); } else { stopVaultSync(); emit(); }
}
export const syncNow = () => cycle(true);
