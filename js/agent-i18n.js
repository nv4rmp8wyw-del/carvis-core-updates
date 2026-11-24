// Meldungen des Desktop-Agenten in der Oberflächensprache (v1.3, D-068).
// Der Agent (tools/desktop-agent.py) antwortet aus Kompatibilitätsgründen weiter auf Deutsch. Bekannte Meldungen werden hier
// über feste Muster auf i18n-Schlüssel abgebildet; Platzhalter (Zahlen, Pfade, Namen) bleiben unverändert erhalten.
// Unbekannte Meldungen werden unverändert angezeigt – nie verfälscht oder weggelassen.
import { t, lang } from './i18n.js';

const PLAN = { Ausbalanciert: 'ag.pp.balanced', Höchstleistung: 'ag.pp.high', Energiesparmodus: 'ag.pp.saver', aktuell: 'ag.pp.current' };
const plan = (x) => (PLAN[x] ? t(PLAN[x]) : x);

// [Muster, Schlüssel, Gruppennamen, Umwandlung je Gruppe]
const P = [
  [/^(\d+) Dateien \(([\d.]+) MB\) in Quarantäne verschoben, (\d+) übersprungen \(in Benutzung\)\. Quarantäne: (.+)\. Sie wird nie automatisch gelöscht\.$/, 'ag.qDone', ['n', 'mb', 'skip', 'dir']],
  [/^Temp-Dateien älter als (\d+) Tage in Quarantäne verschieben \(nicht löschen, rückgängig möglich\): (\d+\+?) Dateien, ([\d.]+) MB aus (.+)$/, 'ag.qPlan', ['d', 'n', 'mb', 'dir']],
  [/^Energieprofil wechseln: (.+) → (.+) \(rückgängig möglich\)$/, 'ag.powerPlan', ['a', 'b'], plan],
  [/^Energieprofil gesetzt \((.+)\)$/, 'ag.powerSet', ['p'], plan],
  [/^Autostart deaktivieren: (.+) \(Eintrag bleibt erhalten, rückgängig möglich\)$/, 'ag.autoPlan', ['n']],
  [/^deaktiviert \(wie im Task-Manager; Eintrag bleibt erhalten\)$/, 'ag.autoDone', []],
  [/^wiederhergestellt: (.+)$/, 'ag.u.restored', ['x']],
  [/^zurückverschoben: (.+)$/, 'ag.u.moved', ['x']],
  [/^Energieprofil zurückgesetzt$/, 'ag.u.power', []],
  [/^Autostart wiederhergestellt: (.+)$/, 'ag.u.auto', ['x']],
  [/^(\d+) Dateien aus der Quarantäne zurückgelegt$/, 'ag.u.quar', ['n']],
  [/^(\d+) Zeichen geschrieben$/, 'ag.r.written', ['n']],
  [/^Ordner bereit$/, 'ag.r.dir', []],
  [/^verschoben$/, 'ag.r.moved', []],
  [/^gestartet \(PID (\d+)\)$/, 'ag.r.started', ['p']],
  [/^geöffnet$/, 'ag.r.opened', []],
  [/^kein Standardbrowser gefunden$/, 'ag.r.noBrowser', []],
  [/^(\d+(?:\.\d+)?) s gewartet$/, 'ag.r.waited', ['s']],
  [/^Ollama installiert und gestartet$/, 'ag.r.ollamaStarted', []],
  [/^Ollama installiert$/, 'ag.r.ollama', []],
  [/^Text angehängt, Sicherung: (.+)$/, 'ag.r.appended', ['b']],
  [/^(\d+) Stelle\(n\) ersetzt, Sicherung: (.+)$/, 'ag.r.replaced', ['n', 'b']],
  [/^Not-Stopp aktiv/, 'ag.e.stopped', []],
  [/^Es läuft bereits ein Ablauf$/, 'ag.e.busy', []],
  [/^(Plan|Vorschlag) unbekannt oder abgelaufen$/, 'ag.e.expired', []],
  [/^Ablauf unbekannt$/, 'ag.e.unknownJob', []],
  [/^Ultimate-Modus ist im Agenten nicht aktiv/, 'ag.e.noActions', []],
  [/^Pfad liegt außerhalb der freigegebenen Ordner$/, 'ag.e.outside', []],
  [/^Ungültiger (Windows-)?Pfad/, 'ag.e.badPath', []],
  [/^Datei existiert bereits/, 'ag.e.exists', []],
  [/^Suchtext nicht gefunden$/, 'ag.e.notFound', []],
  [/^Energieprofile ändert CARVIS nur unter Windows$/, 'ag.e.powerWin', []],
  [/^Autostart verwaltet CARVIS nur unter Windows$/, 'ag.e.autoWin', []],
  [/^powercfg konnte das Profil nicht setzen$/, 'ag.e.powercfg', []],
  [/^Token fehlt oder falsch$/, 'ag.e.token', []],
  [/^Herkunft nicht erlaubt$/, 'ag.e.origin', []],
  [/^Interner Fehler$/, 'ag.e.internal', []],
  [/^Nur (http\/https-Adressen erlaubt|öffentliche http\(s\)-Adressen ohne Zugangsdaten)$/, 'ag.e.url', []],
  [/^Domain nicht freigegeben: ([^ ]+)/, 'ag.e.domain', ['d']],
  [/^Ollama ist bereits installiert$/, 'ag.e.ollamaThere', []],
  [/^(Die Windows-Paketverwaltung winget fehlt|winget nicht gefunden)/, 'ag.e.winget', []],
  [/^Ollama richtet CARVIS automatisch nur unter Windows ein/, 'ag.e.ollamaWin', []],
  [/^Prüfsumme stimmt NICHT/, 'ag.e.checksum', []],
  [/^Installer wurde nach der Prüfung verändert/, 'ag.e.tampered', []],
  [/^Installation braucht die ausdrückliche Bestätigung$/, 'ag.e.confirm', []],
  [/^Keine Verbindung zu GitHub$/, 'ag.e.github', []],
  [/^Piper ist nicht installiert$/, 'ag.e.piper', []],
  [/^whisper\.cpp ist nicht installiert$/, 'ag.e.whisper', []],
  [/^Lokale Spracherkennung gibt es nur unter Windows$/, 'ag.e.sttWin', []],
  [/^Browser-Schritte brauchen Playwright/, 'ag.e.playwright', []],
  [/^Zeitüberschreitung$/, 'ag.e.timeout', []],
  [/^Agent nicht erreichbar/, 'ag.e.unreachable', []],
];

/** Übersetzt eine Agent-Meldung; Deutsch und unbekannte Meldungen bleiben unverändert. */
export function agentText(s) {
  if (typeof s !== 'string' || !s || lang() === 'de') return s;
  for (const [re, key, names, conv] of P) {
    const m = s.match(re);
    if (!m) continue;
    const vars = {};
    names.forEach((n, i) => { vars[n] = conv ? conv(m[i + 1]) : m[i + 1]; });
    return t(key, vars);
  }
  return s;
}

const FIELDS = new Set(['error', 'preview', 'result', 'undone', 'message']);
/** Übersetzt die bekannten Textfelder einer Agent-Antwort (rekursiv, verändert nur Kopien). */
export function translateAgent(data, field = '') {
  if (typeof data === 'string') return FIELDS.has(field) ? agentText(data) : data;
  if (Array.isArray(data)) return data.map((x) => translateAgent(x, field));
  if (data && typeof data === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(data)) out[k] = translateAgent(v, FIELDS.has(k) ? k : (field === 'undone' ? field : k));
    return out;
  }
  return data;
}
