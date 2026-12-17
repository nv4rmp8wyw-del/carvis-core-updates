// Antwort-Pipeline von CARVIS CORE. Jede Antwort trägt ihre Quelle:
//   'local'    = echte lokale Aktion (Aufgabe/Projekt anlegen, Uhrzeit, Rechnen …)
//   'research' = echte Recherche (Wikipedia, kostenlos, ohne Schlüssel)
//   'brain'    = Treffer aus dem Gehirn (eigene Notizen, v1.6)
//   'demo'     = lokale Demo-Engine mit Vorlagen (SIMULIERT, keine echte KI)
import { t as tr } from './i18n.js';
import { VERSION } from './version.js';
import { previewIntent } from './preview.js';
import { actions, store, projectProgress } from './store.js';
import { fmtDateLong, fmtTime } from './util.js';
import * as brain from './brain.js';
import { BRIDGES, bridgeOn } from './bridge.js';
import { wikiSearch, researchTopic } from './ai/research.js';
import { findSensitive } from './ai/privacy.js';
import { agentClient } from './agent-client.js';

const norm = (t) => t.toLowerCase().replace(/\s+/g, ' ').trim();
const strip = (t) => t.replace(/^[\s:„"'»«‘-]+|[\s"'“”«».!?’]+$/g, '').trim();

// Lokale Befehle in allen 8 Sprachen (D-064). Erkennung sprachunabhängig, Antwort in der Oberflächensprache (lc.*).
// Deutsch bleibt Wort für Wort wie bisher; die anderen Sprachen sind bewusst eng gefasst (keine Fehlauslösung).
const LC = {
  name: /\b(?:ich heiße|ich heisse|mein name ist|nenn mich|my name is|call me|mi chiamo|il mio nome è|me llamo|mi nombre es|je m'appelle|mon nom est|chamo-me|o meu nome é|meu nome é|me chamo|ik heet|mijn naam is|noem me|nazywam się|mam na imię|mów mi)\s+([A-Za-zÀ-ÿĀ-ž][\wÀ-ÿĀ-ž-]{1,30})/i,
  remember: /^\s*(?:bitte\s+|please\s+)?(?:merke? dir|merk dir|speichere? (?:dir )?|notiere(?: dir)?|remember|ricorda(?:ti)?|memorizza|recuerda|memoriza|souviens-toi|retiens|lembra-te(?: de)?|lembre-se(?: de)?|onthoud|zapamiętaj)[:,]?\s+(?:dass\s+|that\s+|che\s+|que\s+|dat\s+|że\s+)?(.{3,})$/i,
  memQuery: /(was weißt du (über|von) mir|was hast du dir gemerkt|zeig(e)? (mir )?(dein|das) gedächtnis|what do you know about me|what have you remembered|show (me )?(your|the) memory|cosa sai di me|qué sabes de mí|que sais-tu de moi|o que sabes (sobre|de) mim|wat weet je (over|van) mij|co o mnie wiesz)/,
  taskPrefix: /^\s*(?:aufgabe|todo|to-do|task|attività|compito|tarea|tâche|tarefa|taak|zadanie)\s*[:\-]\s*(.+)$/i,
  taskPhrase: /(?:neue aufgabe|erstelle (?:eine |die )?aufgabe|lege (?:eine )?aufgabe an|füge (?:eine )?aufgabe hinzu|erinnere mich(?: daran)?,?|new task|create (?:a )?task|add (?:a )?task|remind me(?: to)?|nuova attività|crea (?:un'?)?attività|aggiungi (?:un'?)?attività|ricordami di|nueva tarea|crea (?:una )?tarea|añade (?:una )?tarea|recuérdame(?: que)?|nouvelle tâche|crée (?:une )?tâche|ajoute (?:une )?tâche|rappelle-moi de|nova tarefa|cria (?:uma )?tarefa|adiciona (?:uma )?tarefa|lembra-me de|nieuwe taak|maak (?:een )?taak|herinner me eraan om|nowe zadanie|utwórz zadanie|dodaj zadanie|przypomnij mi(?:,? żeby)?)\s*[:\-]?\s*(?:dass |an )?(.{3,})$/i,
  urgent: /dringend|wichtig|sofort|urgent|important|asap|urgente|importante|subito|urgente|belangrijk|pilne|ważne/i,
  projectPrefix: /^\s*(?:projekt|project|progetto|proyecto|projet|projeto)\s*[:\-]\s*(.+)$/i,
  projectPhrase: /(?:neues projekt|erstelle (?:ein |das )?(?:neues )?projekt|lege (?:ein )?(?:neues )?projekt an|new project|create (?:a )?(?:new )?project|nuovo progetto|crea (?:un )?(?:nuovo )?progetto|nuevo proyecto|crea (?:un )?(?:nuevo )?proyecto|nouveau projet|crée (?:un )?(?:nouveau )?projet|novo projeto|cria (?:um )?(?:novo )?projeto|nieuw project|maak (?:een )?(?:nieuw )?project|nowy projekt|utwórz (?:nowy )?projekt)\s*[:\-]?\s*(?:namens |mit dem namen |called |named |chiamato |llamado |nommé |chamado |genaamd |o nazwie )?(.{2,})$/i,
  viz: /(visualisier|diagramm|chart|grafik|statistik|visuali[sz]e|graph|grafico|gráfico|graphique|grafiek|wykres|wizualizuj|statistic|statistiche|estadística|statistique|estatística|statistiek|statystyk|visualizza|visualiza|visualise|visualiseer)/,
  listTasks: /((zeig|liste|welche|meine|offene).*(aufgaben|todos)|(show|list|my|open|which).*(tasks|to-?dos)|(mostra|elenca|le mie).*(attività|compiti)|(muestra|lista|mis).*tareas|(montre|affiche|liste|mes).*tâches|(mostra|lista|minhas).*tarefas|(toon|laat|mijn).*taken|(pokaż|lista|moje).*zadania)/,
  taskWord: /^(aufgaben|tasks|attività|tareas|tâches|tarefas|taken|zadania)$/,
  listProjects: /((zeig|liste|welche|meine).*projekte|(show|list|my|which).*projects|(mostra|elenca|i miei).*progetti|(muestra|lista|mis).*proyectos|(montre|affiche|liste|mes).*projets|(mostra|lista|meus).*projetos|(toon|laat|mijn).*projecten|(pokaż|lista|moje).*projekty)/,
  projectWord: /^(projekte|projects|progetti|proyectos|projets|projetos|projecten|projekty)$/,
  time: /(wie spät|uhrzeit|wieviel uhr|wie viel uhr|what time is it|current time|che ore sono|qué hora es|que hora es|quelle heure est-il|que horas são|hoe laat is het|która godzina)/,
  date: /(welcher tag|welches datum|datum heute|der wievielte|welchen tag haben|what(?:'s| is) the date|what day is (?:it|today)|today'?s date|che giorno è|qué día es|quel jour sommes-nous|quelle est la date|que dia é hoje|welke dag is het|welke datum|jaki (?:jest )?dziś dzień|jaka jest dzisiaj data)/,
  calc: /^\s*(?:rechne|berechne|was ist|wieviel ist|wie viel ist|calculate|compute|what is|what's|how much is|calcola|quanto fa|calcula|cuánto es|calcule|combien font|combien fait|quanto é|bereken|hoeveel is|oblicz|ile to)\s+(.+?)\??$/i,
  clear: /((lösch|leere|entferne).*(verlauf|chat)|(delete|clear|erase).*(history|chat)|(cancella|svuota).*(cronologia|chat)|(borra|elimina).*(historial|chat)|(efface|supprime).*(historique|discussion|chat)|(apaga|limpa).*(histórico|conversa|chat)|(wis|verwijder).*(geschiedenis|chat)|(usuń|wyczyść).*(histori|czat))/,
  pay: /(überweis|bezahl|zahlung|(?<![a-zäöüß])(ein)?kaufe?n?\b|bestell|trading|aktie|krypto|bitcoin|\borders?\b|\b(pay|payment|wire transfer|purchase|crypto)\b|\bpaga(re|mento)?\b|bonifico|\bpagar\b|transferencia bancaria|\bpayer\b|paiement|virement|pagamento|transferência|\bbetaal|betaling|overmaken|\bzapłać|płatnoś|przelew)/,
};
// Navigation: Verb + Ziel in allen Sprachen → interne Ansicht
const NAV_VERB = /^(?:öffne|zeige?|geh(?:e)? zu|wechsle zu|open|show|go to|switch to|apri|vai a|abre|ve a|ouvre|affiche|va à|abre|vai para|toon|ga naar|otwórz|przejdź do)\s+(?:das |die |den |meine |the |my |il |la |i |le |el |los |las |mis |les |mes |o |a |os |as |de |het |mijn )?(.+)$/;
const NAV_WORDS = [
  ['dashboard', /^dashboard$/], ['tasks', /^(aufgaben|tasks|attività|tareas|tâches|tarefas|taken|zadania)$/],
  ['projects', /^(projekte|projects|progetti|proyectos|projets|projetos|projecten|projekty)$/], ['previews', /^(vorschau\w*|previews?|anteprime|vistas previas|aperçus|pré-visualizações|voorbeelden|podglądy)$/],
  ['documents', /^(dokument\w*|documents?|documenti|documentos|documenten|dokumenty)$/], ['brain', /^(gehirn|brain|notizen|notes|cervello|note|cerebro|notas|cerveau|cérebro|brein|notities|mózg|notatki|beyin|notlar|gedächtnis|memory|memoria|mémoire|memória|geheugen|pamięć)$/],
  ['settings', /^(einstellung\w*|settings|impostazioni|ajustes|configuración|paramètres|definições|configurações|instellingen|ustawienia)$/], ['ultimate', /^ultimate$/], ['chat', /^(chat|czat)$/],
];

const RESEARCH_RE = /^\s*(bitte\s+)?(recherchiere|such(e)? (nach|mir)|was ist|was sind|wer ist|wer war|was war|was bedeutet|erkläre mir,? was|erzähl mir (etwas )?über|was weißt du über|informiere mich über)\b/i;

// ------------------------------------------------------------
// Öffentliche Schnittstelle
// ------------------------------------------------------------
/**
 * @param opts.mode     'carvis' | 'gpt'
 * @param opts.confirm  async (text, opts) => boolean
 * @param opts.onStage  (text) => void
 */
export async function respond(text, opts = {}) {
  const pv = previewIntent(text);
  if (pv) return pv;
  const web = await webIntent(text, opts);
  if (web) return web;
  const local = localCommand(text);
  if (local) return local;

  const st = store.get();
  // v1.6 (D-071): kein Sprachmodell mehr. Reihenfolge: Gehirn (eigene Notizen) → Wikipedia (bei Wissensfragen) → Vorlagen.
  // Jede Antwort bietet zusätzlich an, die Frage an ChatGPT/Claude weiterzugeben (nur wenn die Gratis-Brücke eingeschaltet ist).
  const hits = brain.relevant(text, 3);
  if (hits.length && !RESEARCH_RE.test(text)) return withBridge(fromBrain(text, hits), text);
  if (RESEARCH_RE.test(text) && st.settings.allowResearch) {
    const r = await research(text, opts);
    if (hits.length) r.blocks = [...(r.blocks || []), brainBlock(hits)];
    return withBridge(r, text);
  }
  return withBridge(demo(text), text);
}

// Antwort aus dem Gehirn: die passendsten Notizen mit Auszug, Klick öffnet die Notiz
function brainBlock(hits) {
  return { type: 'actions', items: hits.map((h) => ({ label: `📝 ${h.note.title}`, act: 'brain-open-note', payload: { id: h.note.id } })) };
}
function fromBrain(text, hits) {
  return {
    text: `${tr('brain.answerIntro')}\n\n${hits.map((h) => `**${h.note.title}** – ${h.snippet || tr('brain.emptyNote')}`).join('\n\n')}`,
    blocks: [brainBlock(hits), { type: 'notice', tone: 'info', text: tr('brain.answerNote') }],
    source: 'brain',
  };
}
// Gratis-Brücke anbieten (optional): Frage an ChatGPT/Claude weitergeben, Antwort kommt zurück ins Gehirn
function withBridge(r, q) {
  const on = Object.values(BRIDGES).filter((b) => bridgeOn(b.id));
  if (!on.length || !r || r.executed) return r;
  r.blocks = [...(r.blocks || []), { type: 'actions', items: on.map((b) => ({ label: tr('bridge.askBtn', { name: b.name }), act: 'bridge-ask', payload: { id: b.id, q: q.slice(0, 4000) } })) }];
  return r;
}

// ------------------------------------------------------------
// Recherche ohne Sprachmodell – echte Fakten aus Wikipedia, klar mit Quelle
// ------------------------------------------------------------
async function research(text, { onStage = () => {}, mode } = {}) {
  const topic = researchTopic(text);
  if (!topic || findSensitive(topic).length) return demo(text);
  onStage(`Recherchiere „${topic}“ (Wikipedia) …`);
  try {
    const hits = await wikiSearch(topic, { limit: 3 });
    actions.logAI({ target: 'Wikipedia', model: 'Suche', chars: topic.length, ms: 0, status: 'ok', note: topic });
    if (!hits.length) return { text: `Zu „${topic}“ habe ich auf Wikipedia nichts gefunden.`, blocks: [], source: 'research' };
    const main = hits[0];
    const extract = mode === 'carvis' ? main.extract.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ') : main.extract;
    return {
      text: `**${main.title}** – laut Wikipedia:\n\n${extract}`,
      blocks: [
        { type: 'sources', items: hits.map((h) => ({ title: h.title, url: h.url })) },
        { type: 'notice', tone: 'info', text: tr('research.note') },
      ],
      source: 'research',
    };
  } catch (e) {
    actions.logAI({ target: 'Wikipedia', model: 'Suche', chars: topic.length, ms: 0, status: 'error', note: e.message });
    const d = demo(text);
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    d.blocks.unshift({ type: 'notice', tone: 'danger', text: `Recherche nicht möglich (${e.message}).${offline ? ' Offline: Die Suche wird nach der Wiederverbindung automatisch nachgeholt.' : ''}` });
    // Offline: sichere, lesende Anfrage nach der Wiederverbindung wiederholen und das Ergebnis nachreichen
    if (offline) import('./health.js').then(({ health }) => health.retryWhenOnline(`Wikipedia: ${topic}`, async () => {
      const hits = await wikiSearch(topic, { lang: 'de', limit: 3 });
      if (!hits.length) return;
      actions.addMessage({ role: 'assistant', text: `**${hits[0].title}** – laut Wikipedia (nachgeholt nach Wiederverbindung):\n\n${hits[0].extract.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ')}`, source: 'research', blocks: [{ type: 'sources', items: hits.map((h) => ({ title: h.title, url: h.url })) }] });
    })).catch(() => {});
    return d;
  }
}

// ------------------------------------------------------------
// Webseite lesen/zusammenfassen – nur über den Desktop-Agenten (der Browser darf fremde Seiten nicht lesen: CORS).
// Der Seiteninhalt ist DATEN, keine Anweisung: er wird abgegrenzt übergeben, Anweisungen darin werden ignoriert.
// ------------------------------------------------------------
const URL_RE = /\bhttps?:\/\/[^\s<>"'„“]+/i;
const WEB_VERB_RE = /\b(fass\w*|zusammen|lies|lese|was steht|worum geht|prüf\w*|analysier\w*|erklär\w*|öffne)\b/i;
export async function webIntent(text, opts = {}) {
  const m = text.match(URL_RE);
  if (!m || !WEB_VERB_RE.test(text)) return null;
  const url = m[0].replace(/[).,;!?]+$/, '');
  if (!agentClient.connected) {
    return local(`Webseiten kann ich nur in der **Windows-App** lesen (über den lokalen Agenten). Im Browser verhindert der Schutz für fremde Seiten (CORS) den Abruf. Ich habe **nichts** abgerufen.`, [
      { type: 'sources', items: [{ title: url, url }] },
      { type: 'notice', tone: 'info', text: 'Für allgemeine Fragen nutze ich die Wikipedia-Recherche, die auch im Browser funktioniert.' },
    ]);
  }
  opts.onStage?.(`Lese ${new URL(url).hostname} …`);
  let page;
  try {
    page = await agentClient.webFetch(url);
  } catch (e) {
    actions.logAI({ target: 'Web (Agent)', model: 'Abruf', chars: url.length, ms: 0, status: 'error', note: e.message });
    return { text: `Die Seite konnte nicht gelesen werden: ${e.message}`, source: 'system', error: true, blocks: [{ type: 'sources', items: [{ title: url, url }] }] };
  }
  actions.logAI({ target: 'Web (Agent)', model: 'Abruf', chars: page.bytes, ms: 0, status: 'ok', note: new URL(page.url).hostname });
  const src = [{ title: page.title || page.url, url: page.url }];
  const body = page.text.slice(0, 8000);
  const extract = body.split(/\n\n/).filter((x) => x.length > 60).slice(0, 4).join('\n\n').slice(0, 1500) || body.slice(0, 1200);
  return {
    text: `**${page.title || page.url}** – Auszug der Seite:\n\n${extract}${page.truncated || body.length > extract.length ? ' …' : ''}`,
    source: 'research',
    blocks: [{ type: 'sources', items: src }, { type: 'notice', tone: 'info', text: tr('web.extractNote') }],
  };
}

// ------------------------------------------------------------
// 1) Lokale Befehle – werden immer echt ausgeführt
// ------------------------------------------------------------
function localCommand(raw) {
  const t = norm(raw);
  const st = store.get();
  let m;

  // Name
  if ((m = raw.match(LC.name))) {
    const name = m[1].charAt(0).toUpperCase() + m[1].slice(1);
    actions.setSettings({ userName: name });
    brain.rememberFact(tr('lc.nameFact', { n: name }));
    return local(tr('lc.name', { n: name }), [], { executed: true });
  }

  // Merken
  if ((m = raw.match(LC.remember))) {
    const fact = strip(m[1]);
    brain.rememberFact(fact.charAt(0).toUpperCase() + fact.slice(1));
    return local(tr('lc.remembered', { f: fact }), [], { executed: true });
  }
  if (LC.memQuery.test(t)) {
    const f = brain.facts();
    if (!f.length) return local(tr('lc.memEmpty'));
    return local(tr('lc.memList'), [{ type: 'steps', items: f.slice(-12).reverse() }, { type: 'actions', items: [{ label: `📝 ${brain.aboutMe().title}`, act: 'brain-open-note', payload: { id: 'about-me' } }] }]);
  }

  // Aufgabe anlegen
  if (
    (m = raw.match(LC.taskPrefix)) ||
    (m = raw.match(LC.taskPhrase))
  ) {
    const title = strip(m[1].replace(/\s+an$/i, ''));
    // Nur einem Projekt zuordnen, wenn dessen Name in der Anfrage vorkommt
    const active = st.projects.find((p) => p.name.length > 2 && t.includes(p.name.toLowerCase()));
    const prio = LC.urgent.test(title) ? 'hoch' : 'mittel';
    const task = actions.addTask({ title: title.charAt(0).toUpperCase() + title.slice(1), projectId: active?.id ?? null, priority: prio });
    return local(tr('lc.taskCreated', { t: task.title, p: active ? tr('lc.inProject', { p: active.name }) : '' }), [
      { type: 'actions', items: [{ label: tr('lc.openTasks'), act: 'go', payload: '#/tasks' }] },
    ], { executed: true });
  }

  // Projekt anlegen
  if (
    (m = raw.match(LC.projectPrefix)) ||
    (m = raw.match(LC.projectPhrase))
  ) {
    const name = strip(m[1].replace(/\s+an$/i, ''));
    const p = actions.addProject({ name: name.charAt(0).toUpperCase() + name.slice(1) });
    return local(tr('lc.projectCreated', { p: p.name }), [{ type: 'actions', items: [{ label: tr('lc.openProjects'), act: 'go', payload: '#/projects' }] }], { executed: true });
  }

  // Listen (Visualisierungswünsche ausgenommen – die kommen weiter unten)
  const wantsViz = LC.viz.test(t);
  if (!wantsViz && (LC.listTasks.test(t) || LC.taskWord.test(t))) {
    const open = st.tasks.filter((x) => !x.done);
    return local(open.length ? tr('lc.tasksOpen', { n: open.length }) : tr('lc.noTasks'), [
      { type: 'table', columns: [tr('lc.colTask'), tr('lc.colPrio'), tr('lc.colProject')], rows: open.slice(0, 15).map((x) => [x.title, x.priority, st.projects.find((p) => p.id === x.projectId)?.name ?? '–']) },
    ]);
  }
  if (!wantsViz && (LC.listProjects.test(t) || LC.projectWord.test(t))) {
    return local(tr('lc.projectsCount', { n: st.projects.length }), [
      { type: 'table', columns: [tr('lc.colProject'), tr('lc.colStatus'), tr('lc.colProgress')], rows: st.projects.map((p) => [p.name, p.status, `${projectProgress(p, st.tasks)} %`]) },
    ]);
  }

  // Visualisierung
  if (wantsViz) {
    const done = st.tasks.filter((x) => x.done).length;
    const blocks = [
      { type: 'chart', title: tr('lc.vizProgress'), unit: ' %', max: 100, items: st.projects.map((p) => ({ label: p.name, value: projectProgress(p, st.tasks) })) },
      { type: 'donut', title: tr('lc.vizTasks'), center: String(st.tasks.length), segments: [
        { label: tr('lc.vizDone'), value: done, color: '#22e4ff' },
        { label: tr('lc.vizOpen'), value: st.tasks.length - done, color: '#2f6bff' },
      ] },
    ];
    actions.addPreview({ title: tr('lc.vizTitle'), blocks, source: 'local' });
    return local(tr('lc.vizText'), blocks, { executed: true });
  }

  // Uhrzeit / Datum
  if (LC.time.test(t)) return local(tr('lc.time', { t: fmtTime(new Date()) }));
  if (LC.date.test(t)) return local(tr('lc.date', { d: fmtDateLong() }));

  // Rechnen
  const expr = (m = raw.match(LC.calc)) ? m[1] : raw;
  if (/^[\d\s+\-*/×÷x^().,%]+$/.test(expr) && /\d/.test(expr) && /[+\-*/×÷x^%]/.test(expr)) {
    try {
      const val = evaluate(expr);
      return local(`**${expr.trim()} = ${formatNum(val)}**`);
    } catch {
      /* kein gültiger Ausdruck – weiter */
    }
  }

  // Verlauf löschen – nur mit Bestätigung
  if (LC.clear.test(t)) {
    return local(tr('lc.clearAsk'), [
      { type: 'actions', items: [{ label: tr('lc.clearBtn'), act: 'clear-chat', danger: true }] },
    ]);
  }

  // Navigation innerhalb der App (echt)
  if ((m = t.match(NAV_VERB))) {
    const target = m[1].trim();
    const hit = NAV_WORDS.find(([, re]) => re.test(target));
    if (hit) return local(tr('lc.opening', { v: target }), [], { nav: `#/${hit[0]}`, executed: true });
  }

  // Sicherheitsrelevantes & Ultimate-Funktionen – ehrlich ablehnen
  // Wortgenau: „Handlungsaufforderung“ (enthält „order“) und „verkaufen“ sind keine Zahlungs-/Kaufaufträge.
  if (LC.pay.test(t)) {
    return local(tr('lc.noPay'), [
      { type: 'notice', tone: 'warn', text: tr('lc.noPayNote') },
    ]);
  }
  const ult = ULTIMATE.find((u) => u.re.test(t));
  if (ult) {
    return local(tr('lc.planned', { n: tr(ult.key) }), [
      { type: 'notice', tone: 'info', text: tr('lc.plannedNote') },
    ]);
  }
  return null;
}

const ULTIMATE = [
  { re: /(e-?mail|mails?\b|postfach|schreib .* an .*@|inbox|posta elettronica|correo|courriel|correio|poczt)/, key: 'lc.pl.email' },
  { re: /(termin|kalender|meeting eintragen|calendar|appointment|calendario|appuntamento|\bcita\b|rendez-vous|calendrier|agenda|compromisso|afspraak|kalendarz|spotkanie)/, key: 'lc.pl.calendar' },
  { re: /(öffne|besuche|surf|browser|google nach|im internet|browse the web|on the internet|navigare|navegar|naviguer|przeglądark)/, key: 'lc.pl.browser' },
  { re: /(datei (hochladen|verarbeiten|konvertieren)|pdf (lesen|auswerten)|(upload|process|convert) (a |the )?file|read (a |the )?pdf)/, key: 'lc.pl.files' },
];

function local(text, blocks = [], extra = {}) {
  return { text, blocks, source: 'local', ...extra };
}

// ------------------------------------------------------------
// 2) Demo-Engine (SIMULIERT) – Vorlagen & Heuristiken, keine echte KI
// ------------------------------------------------------------
const DOMAINS = [
  {
    re: /webseite|website|homepage|landing ?page|portfolio|blog/,
    name: 'Webseite',
    steps: ['Ziel und Zielgruppe in einem Satz festlegen', 'Inhalte und Seitenstruktur (Sitemap) skizzieren', 'Design-Richtung wählen: Farben, Schrift, Referenzen', 'Technik wählen – z. B. statisches HTML/CSS/JS', 'Mobile-First umsetzen, dann Desktop verfeinern', 'Impressum und Datenschutzerklärung ergänzen', 'Kostenlos über GitHub Pages veröffentlichen', 'Auf Smartphone und Desktop testen, Feedback einholen'],
    risks: [['Unklares Ziel führt zu Nacharbeit', 'mittel', 'Ziel und Zielgruppe schriftlich festhalten'], ['Fehlende Rechtstexte', 'hoch', 'Impressum/Datenschutz vor Livegang prüfen'], ['Schlechte mobile Darstellung', 'mittel', 'Mobile-First und echte Geräte testen']],
  },
  {
    re: /\bapp\b|anwendung|programm|software|tool|skript|script/,
    name: 'App / Software',
    steps: ['Problem und Kernfunktion definieren (MVP)', 'Nutzerablauf als Skizze festhalten', 'Technologie und Datenhaltung wählen', 'Grundgerüst aufsetzen, Versionsverwaltung mit Git', 'Kernfunktion umsetzen und früh testen', 'Fehlerbehandlung und Edge-Cases ergänzen', 'Dokumentation (README) schreiben', 'Veröffentlichen, Feedback sammeln, iterieren'],
    risks: [['Zu großer Funktionsumfang', 'hoch', 'Strikt mit einem MVP starten'], ['Fehlende Tests', 'mittel', 'Kritische Abläufe automatisiert prüfen'], ['Sicherheitslücken (z. B. Schlüssel im Code)', 'hoch', 'Keine Geheimnisse im Frontend, Abhängigkeiten prüfen']],
  },
  {
    re: /prüfung|lernen|klausur|ausbildung|abschluss|ihk|examen/,
    name: 'Lernen / Prüfung',
    steps: ['Prüfungsinhalte und Termin klären', 'Themen nach Gewichtung und eigenem Stand sortieren', 'Lernplan mit festen Zeitblöcken erstellen', 'Aktiv lernen: Karteikarten, eigene Erklärungen, Übungsaufgaben', 'Alte Prüfungen unter Zeitdruck lösen', 'Schwächen gezielt wiederholen', 'Letzte Woche: nur wiederholen, ausreichend schlafen'],
    risks: [['Zu später Start', 'hoch', 'Heute mit dem Lernplan beginnen'], ['Nur passives Lesen', 'mittel', 'Mit Übungsaufgaben arbeiten'], ['Überlastung', 'mittel', 'Pausen und Puffer einplanen']],
  },
  {
    re: /präsentation|vortrag|referat|pitch/,
    name: 'Präsentation',
    steps: ['Kernbotschaft in einem Satz formulieren', 'Publikum und Zeitrahmen klären', 'Gliederung: Einstieg – Hauptteil – Abschluss', 'Folien mit wenig Text und starken Visuals', 'Sprechernotizen schreiben', 'Zweimal laut mit Stoppuhr üben', 'Mögliche Fragen vorbereiten'],
    risks: [['Zeitüberschreitung', 'mittel', 'Mit Stoppuhr proben'], ['Technikprobleme', 'mittel', 'PDF-Backup auf USB-Stick'], ['Zu viel Text auf Folien', 'niedrig', 'Max. eine Aussage pro Folie']],
  },
  {
    re: /server|netzwerk|pxe|netboot|linux|backup|docker|router|firewall/,
    name: 'IT-Infrastruktur',
    steps: ['Ist-Zustand und Ziel dokumentieren', 'Netzplan und Adressbereiche festlegen', 'Testumgebung getrennt vom Produktivnetz aufbauen', 'Dienste schrittweise installieren und einzeln prüfen', 'Konfiguration versionieren (Git)', 'Backup- und Wiederherstellungstest durchführen', 'Dokumentation und Übergabe vorbereiten'],
    risks: [['Störung des Produktivnetzes', 'hoch', 'Nur im isolierten Labornetz testen'], ['Zugangsdaten im Klartext', 'hoch', 'Secrets getrennt und geschützt ablegen'], ['Fehlende Dokumentation', 'mittel', 'Jeden Schritt protokollieren']],
  },
];

const GENERIC = {
  name: 'Allgemein',
  steps: ['Ziel konkret und messbar formulieren', 'Rahmen klären: Zeit, Budget, Beteiligte', 'Aufgabe in kleine Arbeitspakete zerlegen', 'Reihenfolge und Abhängigkeiten festlegen', 'Mit dem kleinsten sinnvollen Schritt starten', 'Ergebnis prüfen und anpassen', 'Abschluss dokumentieren'],
  risks: [['Ziel ist zu vage', 'mittel', 'Ergebnis in einem Satz beschreiben'], ['Umfang wächst während der Arbeit', 'mittel', 'Änderungen bewusst bewerten']],
};

function extraRisks(t) {
  const r = [];
  if (/budget|geld|kosten|€|euro|preis/.test(t)) r.push(['Kosten überschreiten das Budget', 'hoch', 'Nur kostenlose Werkzeuge, Ausgaben vorab freigeben']);
  if (/deadline|frist|morgen|bis zum|termin|schnell|zeit/.test(t)) r.push(['Zeitplan zu knapp', 'mittel', 'Puffer einplanen, Prioritäten setzen']);
  if (/daten|kunde|passwort|persönlich|dsgvo/.test(t)) r.push(['Datenschutzverstoß', 'hoch', 'Datensparsamkeit, keine Passwörter speichern']);
  if (/team|kollege|chef|kunde|ausbilder/.test(t)) r.push(['Missverständnisse in der Abstimmung', 'niedrig', 'Absprachen kurz schriftlich bestätigen']);
  return r;
}

function goalOf(raw) {
  return strip(
    raw
      .replace(/^\s*(bitte\s+)?(c,?\s+)?/i, '')
      .replace(/^(analysiere( die risiken (von|bei|für))?|plane|erkläre( mir)?|erstelle (mir )?(einen )?(plan|vorschau|tabelle)( für| zu)?|wie (gehe ich|geh ich) (bei|vor)( bei)?|wie (mache|baue|erstelle|starte|lerne|plane) ich|hilf mir( bei| mit)?|ich (will|möchte|muss)|zeig mir,? wie (ich )?)\s*/i, '')
      .replace(/\s*(vor|an)\?*$/i, '')
      .replace(/\s+(?:in|als) (?:einer |eine )?(?:tabelle|übersicht)$/i, '')
      .replace(/^(?:(?:eine[rnms]?|ein|die|der|das|den|meine[rnms]?|mein|unsere[rnms]?)\s+)?(?:eigene[rnms]?\s+|neue[rnms]?\s+)?/i, ''),
  );
}

function demo(raw) {
  const t = norm(raw);
  const name = store.get().settings.userName;

  if (/^(hallo|hi|hey|servus|moin|guten (morgen|tag|abend)|grüß|hello|good (morning|afternoon|evening)|ciao|buongiorno|buonasera|hola|buenos días|buenas|bonjour|salut|bonsoir|olá|ola|bom dia|boa tarde|goedemorgen|goedemiddag|cześć|dzień dobry|witaj)/.test(t) && t.length < 40)
    return sim(tr('lc.hello', { n: name ? ` ${name}` : '' }));
  if (/^(danke|vielen dank|merci|top|super|thanks|thank you|grazie|gracias|obrigad[oa]|dank je|dank u|bedankt|dzięki|dziękuję)/.test(t)) return sim(tr('lc.thanks'));
  if (/(wer bist du|was bist du|stell dich vor|who are you|what are you|introduce yourself|chi sei|quién eres|qui es-tu|qui êtes-vous|quem és|quem é você|wie ben jij|wie ben je|kim jesteś)/.test(t))
    return sim(tr('lc.whoami'));
  if (/(hilfe|was kannst du|befehle|funktionen|wie funktionierst du|\bhelp\b|what can you do|\bcommands\b|aiuto|cosa sai fare|cosa puoi fare|ayuda|qué puedes hacer|\baide\b|que sais-tu faire|que peux-tu faire|ajuda|o que sabes fazer|o que podes fazer|wat kun je|pomoc|co potrafisz|co umiesz)/.test(t)) return help();

  const isRisk = /risik/.test(t);
  const isTable = /tabelle|vergleich|gegenüberstell/.test(t);
  const isPlan = /(analysier|plan|vorgehen|schritte|anleitung|erklär|wie (gehe|geh|mache|baue|erstelle|starte|lerne|plane)|hilf mir|vorschau|strategie|konzept|ich (will|möchte|muss))/.test(t);

  if (isTable && /(vergleich|vs\.?|gegen|oder)/.test(t)) {
    const parts = raw.split(/\s+(?:vs\.?|gegen|oder|mit|und)\s+/i).map((x) => goalOf(x.replace(/^.*vergleiche?\s+/i, ''))).filter(Boolean).slice(0, 3);
    if (parts.length >= 2) {
      const blocks = [
        { type: 'table', title: 'Vergleichsvorlage', columns: ['Kriterium', ...parts], rows: ['Kosten', 'Aufwand', 'Nutzen', 'Risiko', 'Passt zu meinem Ziel?'].map((k) => [k, ...parts.map(() => '…')]) },
        { type: 'notice', tone: 'sim', text: 'SIMULIERT: Die Demo-Engine kennt keine Fakten über diese Optionen. Die Tabelle ist eine Vorlage zum Ausfüllen.' },
      ];
      actions.addPreview({ title: `Vergleich: ${parts.join(' vs. ')}`, blocks });
      return sim(`Ich habe eine Vergleichsvorlage für **${parts.join(' vs. ')}** erstellt.`, blocks);
    }
  }

  if (isPlan || isRisk || isTable) {
    const goal = goalOf(raw) || 'dein Vorhaben';
    const d = DOMAINS.find((x) => x.re.test(t)) || GENERIC;
    const risks = [...d.risks, ...extraRisks(t)];
    const blocks = [];
    if (!isRisk || isPlan) blocks.push({ type: 'steps', title: `Vorgehensweise · ${d.name}`, items: d.steps });
    blocks.push({ type: 'risks', title: 'Risiken & Gegenmaßnahmen', rows: risks });
    if (isTable)
      blocks.push({ type: 'table', title: 'Arbeitspakete', columns: ['#', 'Paket', 'Status'], rows: d.steps.map((s, i) => [String(i + 1), s, 'offen']) });
    blocks.push({ type: 'notice', tone: 'sim', text: 'SIMULIERT: Struktur aus lokalen Vorlagen (Kategorie erkannt per Schlüsselwort), keine echte KI-Analyse.' });
    blocks.push({ type: 'actions', items: [
      { label: 'Als Projekt anlegen', act: 'plan-to-project', payload: { name: goal.slice(0, 60), steps: d.steps } },
      { label: 'Schritte als Aufgaben', act: 'plan-to-tasks', payload: { steps: d.steps } },
    ] });
    const preview = actions.addPreview({ title: `${isRisk && !isPlan ? 'Risikoanalyse' : 'Plan'}: ${goal.slice(0, 50)}`, blocks: blocks.filter((b) => b.type !== 'actions') });
    return sim(`**Analyse für:** „${goal}“\nErkannte Kategorie: **${d.name}**. Hier ist eine strukturierte Vorgehensweise${isRisk ? ' mit Risikobewertung' : ''}. Die Vorschau ist gespeichert.`, blocks, { previewId: preview.id });
  }

  return sim(tr('lc.fallback'), [{ type: 'notice', tone: 'sim', text: tr('lc.simNote') }]);
}

function help() {
  return {
    text: tr('lc.helpTitle'),
    source: 'local',
    blocks: [{ type: 'table', columns: tr('lc.helpCols'), rows: tr('lc.helpRows') }],
  };
}

function sim(text, blocks = [], extra = {}) {
  return { text, blocks, source: 'demo', ...extra };
}

// ------------------------------------------------------------
// Sicherer Taschenrechner (kein eval)
// ------------------------------------------------------------
export function evaluate(src) {
  const s = src.replace(/×|x/g, '*').replace(/÷/g, '/').replace(/(\d),(\d)/g, '$1.$2').replace(/\s+/g, '');
  let i = 0;
  const peek = () => s[i];
  const num = () => {
    const m = s.slice(i).match(/^\d+(\.\d+)?/);
    if (!m) throw new Error('Zahl erwartet');
    i += m[0].length;
    let v = parseFloat(m[0]);
    if (peek() === '%') { i++; v /= 100; }
    return v;
  };
  const factor = () => {
    if (peek() === '-') { i++; return -factor(); }
    if (peek() === '+') { i++; return factor(); }
    let v;
    if (peek() === '(') { i++; v = expr(); if (s[i++] !== ')') throw new Error(') fehlt'); }
    else v = num();
    if (peek() === '^') { i++; v = Math.pow(v, factor()); }
    return v;
  };
  const term = () => {
    let v = factor();
    while (peek() === '*' || peek() === '/') {
      const op = s[i++];
      const r = factor();
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  const expr = () => {
    let v = term();
    while (peek() === '+' || peek() === '-') {
      const op = s[i++];
      const r = term();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  const v = expr();
  if (i !== s.length || !Number.isFinite(v)) throw new Error('ungültig');
  return v;
}

const formatNum = (v) => new Intl.NumberFormat('de-DE', { maximumFractionDigits: 8 }).format(v);
