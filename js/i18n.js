// Ein gemeinsames Sprachsystem für CARVIS CORE (D-053).
// - Alle sichtbaren Texte über t("schluessel", {werte}); eine Datei je Sprache unter js/lang/<code>.js.
// - Standardsprache Englisch. Auswahl wird in settings.uiLang gespeichert; Sprachwechsel gilt sofort (onLang).
// - Fehlt ein Schlüssel in einer Sprache, gilt Englisch (tools/test-i18n.cjs meldet fehlende Schlüssel als Fehler).
// - Neue Sprache: Datei js/lang/<code>.js anlegen (gleiche Schlüssel wie en.js) und unten in LANGS eintragen.
// - Performance (QUALITY_METRICS, v1.3): Beim Start werden nur Englisch (Rückfall) und die gespeicherte Sprache geladen,
//   weitere Sprachen erst beim Umschalten (je ~100 KB). Offline liefert der Service Worker alle Sprachdateien aus dem Cache.
import en from './lang/en.js';

export const DICT = { en };
const LADEN = {
  de: () => import('./lang/de.js'), it: () => import('./lang/it.js'), es: () => import('./lang/es.js'), fr: () => import('./lang/fr.js'),
  pt: () => import('./lang/pt.js'), nl: () => import('./lang/nl.js'), pl: () => import('./lang/pl.js'), tr: () => import('./lang/tr.js'),
};
/** Sprachdatei nachladen (einmalig). false, wenn sie nicht geladen werden kann (z. B. offline ohne Cache) – dann gilt Englisch. */
export async function loadLang(code) {
  if (!DICT[code] && LADEN[code]) { try { DICT[code] = (await LADEN[code]()).default; } catch { /* Rückfall Englisch */ } }
  return !!DICT[code];
}
// speech: Sprache für Spracheingabe/-ausgabe und für die Antworten der KI
export const LANGS = [
  { code: 'en', name: 'English', speech: 'en-US', ai: 'English' },
  { code: 'de', name: 'Deutsch', speech: 'de-DE', ai: 'German (Deutsch)' },
  { code: 'it', name: 'Italiano', speech: 'it-IT', ai: 'Italian (Italiano)' },
  { code: 'es', name: 'Español', speech: 'es-ES', ai: 'Spanish (Español)' },
  { code: 'fr', name: 'Français', speech: 'fr-FR', ai: 'French (Français)' },
  { code: 'pt', name: 'Português', speech: 'pt-PT', ai: 'Portuguese (Português)' },
  { code: 'nl', name: 'Nederlands', speech: 'nl-NL', ai: 'Dutch (Nederlands)' },
  { code: 'pl', name: 'Polski', speech: 'pl-PL', ai: 'Polish (Polski)' },
  { code: 'tr', name: 'Türkçe', speech: 'tr-TR', ai: 'Turkish (Türkçe)' }, // v1.5: 9. Sprache
];

/** Standard: Englisch. Nur der Test-Server (tools/dev-server.py) setzt data-test-lang, damit Bestandstests ihre Sprache behalten. */
const bekannt = (c) => LANGS.some((l) => l.code === c);
export const defaultLang = () => (typeof document !== 'undefined' && bekannt(document.documentElement.dataset.testLang) && DICT[document.documentElement.dataset.testLang]) ? document.documentElement.dataset.testLang : 'en';

// Beim Laden dieses Moduls: gespeicherte Oberflächensprache (und Testsprache des Dev-Servers) vorab laden – alle Importeure
// warten darauf (Top-Level-await), dadurch bleiben t(), initLang() und die Beispieldaten in store.js synchron.
{
  let gespeichert = null;
  // gleiche Regel wie die Migration in store.js: Einstellungen ohne uiLang stammen aus früheren, rein deutschen Versionen → Deutsch
  try { const st = JSON.parse(localStorage.getItem('ccc.state.v1') || '{}').settings; gespeichert = st ? ('uiLang' in st ? st.uiLang : 'de') : null; } catch { /* kein Speicher */ }
  const test = typeof document !== 'undefined' ? document.documentElement.dataset.testLang : null;
  await Promise.all([gespeichert, test].filter((c) => c && c !== 'en' && bekannt(c)).map(loadLang));
}

let cur = 'en';
const subs = new Set();
export const lang = () => cur;
export const langInfo = (code = cur) => LANGS.find((l) => l.code === code) || LANGS[0];
export const onLang = (f) => { subs.add(f); return () => subs.delete(f); };

export function initLang(stored) {
  cur = DICT[stored] ? stored : defaultLang();
  if (typeof document !== 'undefined') document.documentElement.lang = cur;
  return cur;
}
export function setLang(code) {
  if (!bekannt(code) || code === cur) return cur;
  if (!DICT[code]) { loadLang(code).then((ok) => ok && setLang(code)); return cur; } // erst laden, dann umschalten
  cur = code;
  if (typeof document !== 'undefined') { document.documentElement.lang = cur; applyStatic(); }
  subs.forEach((f) => { try { f(cur); } catch { /* Abonnent */ } });
  return cur;
}

const fill = (s, vars) => (vars ? String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m)) : s);
/** Text zum Schlüssel; Platzhalter {name}. Arrays (z. B. Begrüßungsvarianten) werden unverändert zurückgegeben. */
export function t(key, vars) {
  const v = DICT[cur][key] ?? DICT.en[key];
  if (v === undefined) return key;
  return Array.isArray(v) ? v : fill(v, vars);
}
/** Mengenform: key.one / key.other mit {n}. */
export const tn = (key, n, vars = {}) => t(`${key}.${n === 1 ? 'one' : 'other'}`, { n, ...vars });
/** Datum/Zahl in der gewählten Sprache */
export const fmtNumber = (n, o) => new Intl.NumberFormat(cur, o).format(n);

/** Statische Texte im HTML: data-i18n="…" (Text) und data-i18n-attr="aria-label:…;title:…" */
export function applyStatic(root = typeof document !== 'undefined' ? document : null) {
  if (!root) return;
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    el.dataset.i18nAttr.split(';').forEach((pair) => { const [attr, key] = pair.split(':'); if (attr && key) el.setAttribute(attr.trim(), t(key.trim())); });
  });
}
