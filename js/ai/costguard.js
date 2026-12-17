// Zentraler Kostenschutz (Inhaber-Regel „ABSOLUTE 0-€-REGEL“, D-069; seit v1.6 D-071 angepasst).
// v1.6: CC ruft KEINE KI-API mehr auf. ChatGPT und Claude sind nur über die Gratis-Brücke erreichbar
// (Webseite im eigenen kostenlosen Konto des Nutzers). Dieser Schutz lässt ausschließlich diese Webseiten zu und
// sperrt jede API-Adresse (api.openai.com, api.anthropic.com …), die Geld kosten könnte. Es gibt keinen Schalter dagegen.

export class CostBlocked extends Error {
  constructor(reason) { super(reason); this.name = 'CostBlocked'; this.costBlocked = true; }
}

/** Ist diese Adresse lokal (dieser Rechner oder privates Netz)? Unbekanntes/Öffentliches → false. */
export function isLocalUrl(u) {
  let h;
  try { const x = new URL(String(u || '')); if (!/^https?:$/.test(x.protocol)) return false; h = x.hostname.toLowerCase().replace(/^\[|\]$/g, ''); } catch { return false; }
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '::1') return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

// Gratis-Webseiten (eigenes Konto, kein Abrechnungsweg über CC)
const BRIDGE_HOSTS = new Set(['chatgpt.com', 'claude.ai']);
// Bekannte kostenpflichtige API-Hosts – immer gesperrt
const PAID_API = /(^|\.)(api\.openai\.com|api\.anthropic\.com|openai\.azure\.com|generativelanguage\.googleapis\.com|api\.mistral\.ai|api\.groq\.com|openrouter\.ai|api\.cohere\.(ai|com)|api\.together\.xyz|api\.perplexity\.ai)$/;

/** null = erlaubt (kostenlos), sonst Sperrgrund (i18n-Schlüssel). */
export function bridgeReason(url) {
  let x;
  try { x = new URL(String(url || '')); } catch { return 'cg.unknown'; }
  const h = x.hostname.toLowerCase();
  if (PAID_API.test(h)) return 'cg.paid';
  if (x.protocol !== 'https:' || !BRIDGE_HOSTS.has(h)) return 'cg.unknown';
  if (/^\/(v\d+|api)\b/.test(x.pathname)) return 'cg.paid'; // API-Pfade auch auf den Webseiten-Hosts sperren
  return null;
}
/** Wirft CostBlocked, wenn die Adresse Kosten verursachen könnte. */
export function bridgeCheck(url) {
  const r = bridgeReason(url);
  if (r) throw new CostBlocked(r);
}
