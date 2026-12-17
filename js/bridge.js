// v1.6 (D-071): Gratis-Brücke zu ChatGPT und Claude – OPTIONAL und ohne API-Kosten.
// So funktioniert sie ehrlich und regelkonform:
//   1. CC stellt die Frage + passenden Kontext aus dem Gehirn zusammen.
//   2. CC kopiert den Text in die Zwischenablage und öffnet chatgpt.com bzw. claude.ai im Browser des Nutzers
//      (eigenes, kostenloses Konto). Kurze Fragen werden zusätzlich vorausgefüllt (?q=).
//   3. Der Nutzer schickt die Frage selbst ab und holt die Antwort mit einem Klick zurück ins Gehirn
//      (Einfügen aus der Zwischenablage). CC liest die Webseiten NICHT automatisch aus (Nutzungsbedingungen,
//      keine Bot-Prüfungen umgehen) und ruft keine kostenpflichtige API auf.
// Zusätzlich (nur Windows-App): Claude Desktop kann über MCP direkt im Gehirn lesen und schreiben (tools/desktop-agent.py --mcp).
import { store, actions } from './store.js';
import { t } from './i18n.js';
import { bridgeCheck } from './ai/costguard.js';

export const BRIDGES = {
  chatgpt: { id: 'chatgpt', name: 'ChatGPT', home: 'https://chatgpt.com/', prefill: (q) => `https://chatgpt.com/?q=${encodeURIComponent(q)}` },
  claude: { id: 'claude', name: 'Claude', home: 'https://claude.ai/new', prefill: (q) => `https://claude.ai/new?q=${encodeURIComponent(q)}` },
};
const PREFILL_MAX = 1800; // längere Texte nur über die Zwischenablage (URL-Längen, Datenschutz in Verlauf/Protokollen)

/** Ist die Brücke eingeschaltet? Standard: aus (optional, D-071). */
export const bridgeOn = (id) => !!store.get().settings.bridge?.[id];
export const anyBridge = () => Object.keys(BRIDGES).some(bridgeOn);
export function setBridge(id, on) {
  const cur = { ...(store.get().settings.bridge || {}) };
  cur[id] = !!on;
  actions.setSettings({ bridge: cur });
}

/** Frage + Kontext aus dem Gehirn als ein Text. Der Kontext ist als Notizen gekennzeichnet. */
export function buildPrompt(question, context = '', lang = '') {
  const q = String(question || '').trim();
  const c = String(context || '').trim();
  const parts = [];
  if (c) parts.push(`${t('bridge.ctxIntro')}\n\n<notizen>\n${c}\n</notizen>`);
  parts.push(q || t('bridge.defaultQ'));
  if (lang) parts.push(t('bridge.answerLang', { lang }));
  return parts.join('\n\n');
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* Fallback unten */ }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}

/** Öffnet ChatGPT/Claude mit der Frage. In der Windows-App öffnet der lokale Agent den Standardbrowser (nur diese zwei Adressen). */
export async function openBridge(id, prompt) {
  const b = BRIDGES[id]; if (!b) throw new Error('Unbekannte Brücke');
  const copied = prompt ? await copy(prompt) : false;
  const url = prompt && prompt.length <= PREFILL_MAX ? b.prefill(prompt) : b.home;
  bridgeCheck(url); // 0-€-Regel: nur die Gratis-Webseiten, nie eine API
  let opened = false;
  try {
    const { agentClient } = await import('./agent-client.js');
    if (agentClient.connected && agentClient.openUrl) { await agentClient.openUrl(url); opened = true; }
  } catch { /* Browser-Weg */ }
  if (!opened) window.open(url, '_blank', 'noopener');
  actions.logAI({ target: `${b.name} (Browser-Brücke)`, model: 'Gratis-Konto', chars: prompt.length, ms: 0, status: 'ok', note: copied ? 'in Zwischenablage kopiert und geöffnet' : 'geöffnet' });
  return { copied, prefilled: prompt.length <= PREFILL_MAX, url };
}

/** Antwort aus der Zwischenablage lesen (Browser fragt ggf. nach Erlaubnis). */
export async function readClipboard() {
  try { return (await navigator.clipboard.readText()) || ''; } catch { return null; }
}
/** Antwort-Abschnitt für eine Notiz. */
export function answerBlock(id, text) {
  const d = new Date();
  return `## ${t('bridge.answerFrom', { name: BRIDGES[id]?.name || id })} · ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}\n\n${String(text || '').trim()}`;
}
