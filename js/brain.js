// v1.6 (D-071): Das Gehirn von CC – verknüpfte Markdown-Notizen nach dem Vorbild von Obsidian.
// Eine Notiz: { id, title, body (Markdown), tags[], created, updated, pinned?, source? }
// Verknüpfungen: [[Titel]] oder [[Titel|Anzeigetext]] im Text. Schlagwörter: #wort im Text oder in tags[].
// Alles bleibt lokal im Browser (localStorage). Nichts wird hochgeladen.
import { store } from './store.js';
import { uid } from './util.js';
import { t } from './i18n.js';

const LINK_RE = /\[\[([^\[\]|#\n]{1,120})(?:#[^\[\]|\n]*)?(?:\|([^\[\]\n]{1,120}))?\]\]/g;
const TAG_RE = /(^|[\s(])#([\p{L}\p{N}_/-]{1,40})/gu;
export const key = (t) => String(t || '').trim().toLowerCase().replace(/\s+/g, ' ');

export const notes = () => store.get().brain?.notes || [];
export const getNote = (id) => notes().find((n) => n.id === id) || null;
export const byTitle = (title) => { const k = key(title); return notes().find((n) => key(n.title) === k) || null; };

/** Ausgehende Verknüpfungen (Titel, ohne Doppelte, in Reihenfolge des Auftretens). */
export function linksOf(body) {
  const out = []; const seen = new Set();
  for (const m of String(body || '').matchAll(LINK_RE)) { const k = key(m[1]); if (!seen.has(k)) { seen.add(k); out.push(m[1].trim()); } }
  return out;
}
/** Schlagwörter aus dem Text und aus tags[] (klein, ohne #). Überschriften „# Titel“ zählen nicht (Leerzeichen nach #). */
export function tagsOf(note) {
  const set = new Set((note.tags || []).map((t) => key(t).replace(/^#/, '')).filter(Boolean));
  const body = String(note.body || '').replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
  for (const m of body.matchAll(TAG_RE)) if (!/^\d+$/.test(m[2])) set.add(m[2].toLowerCase());
  return [...set];
}

// Index wird nur neu gebaut, wenn sich die Notizliste geändert hat (Referenz + Änderungsstempel).
let cache = { ref: null, stamp: '', idx: null };
export function index() {
  const list = notes();
  const stamp = `${list.length}:${list.reduce((a, n) => Math.max(a, n.updated || 0), 0)}`;
  if (cache.ref === list && cache.stamp === stamp && cache.idx) return cache.idx;
  const byKey = new Map(list.map((n) => [key(n.title), n]));
  const out = new Map(); const back = new Map(); const tags = new Map(); const missing = new Map();
  for (const n of list) {
    const links = linksOf(n.body);
    out.set(n.id, links);
    for (const l of links) {
      const t = byKey.get(key(l));
      if (t) { if (!back.has(t.id)) back.set(t.id, new Set()); back.get(t.id).add(n.id); }
      else { const k = key(l); if (!missing.has(k)) missing.set(k, { title: l, from: new Set() }); missing.get(k).from.add(n.id); }
    }
    for (const tg of tagsOf(n)) { if (!tags.has(tg)) tags.set(tg, new Set()); tags.get(tg).add(n.id); }
  }
  cache = { ref: list, stamp, idx: { byKey, out, back, tags, missing } };
  return cache.idx;
}
export const backlinks = (id) => [...(index().back.get(id) || [])].map(getNote).filter(Boolean);
export const outgoing = (id) => { const n = getNote(id); return n ? linksOf(n.body).map((t) => ({ title: t, note: index().byKey.get(key(t)) || null })) : []; };
export const allTags = () => [...index().tags.entries()].map(([tag, ids]) => ({ tag, count: ids.size })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
export const missingLinks = () => [...index().missing.values()].map((m) => ({ title: m.title, count: m.from.size }));
/** Erwähnungen ohne Verknüpfung: andere Notizen nennen den Titel im Text, verlinken ihn aber nicht. */
export function unlinkedMentions(id) {
  const n = getNote(id); if (!n || n.title.trim().length < 3) return [];
  const k = key(n.title); const linked = new Set(backlinks(id).map((x) => x.id));
  return notes().filter((x) => x.id !== id && !linked.has(x.id) && key(x.body).includes(k));
}

// ---------------- Suche und Abruf ----------------
const words = (s) => key(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
const STOP = new Set('der die das und oder ein eine einer ist sind was wie wer wo mit von für auf aus bei mir mich dir dich ich du es im in an zu the a an and or of to is are what how who where with for on in at me my you your il la le de des et un une el los las y que o een het en van ik je wat hoe co jak czy ve bir ne mi bu'.split(' '));
/** Volltextsuche mit einfacher Gewichtung: Titel > Schlagwort > Text. Liefert [{note, score, snippet}]. */
export function search(q, { limit = 30, tag = '' } = {}) {
  const qq = String(q || '').trim();
  const tagF = key(tag).replace(/^#/, '');
  let list = notes();
  if (tagF) list = list.filter((n) => tagsOf(n).includes(tagF));
  if (!qq) return list.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updated || 0) - (a.updated || 0)).slice(0, limit).map((note) => ({ note, score: 0, snippet: snippet(note.body, '') }));
  const ws = words(qq).filter((w) => !STOP.has(w));
  if (!ws.length) return [];
  const res = [];
  for (const n of list) {
    const tl = words(n.title).join(' '); const bl = ` ${words(n.body).join(' ')} `; const tg = tagsOf(n).join(' ');
    let score = 0; let hits = 0;
    for (const w of ws) {
      let h = 0;
      if (tl.includes(w)) h += 6;
      if (tg.includes(w)) h += 3;
      const c = bl.split(` ${w}`).length - 1; if (c) h += Math.min(4, c) + (bl.includes(` ${w} `) ? 1 : 0);
      if (h) hits += 1; score += h;
    }
    if (!hits) continue;
    score *= hits / ws.length; // alle Suchwörter getroffen zählt mehr
    if (key(n.title) === key(qq)) score += 20;
    res.push({ note: n, score, snippet: snippet(n.body, ws[0]) });
  }
  return res.sort((a, b) => b.score - a.score).slice(0, limit);
}
export function snippet(body, w, len = 140) {
  const plain = String(body || '').replace(/```[\s\S]*?```/g, ' ').replace(LINK_RE, (_, a, b) => b || a).replace(/[#*_>`-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!w) return plain.slice(0, len);
  const i = plain.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').indexOf(w);
  const a = Math.max(0, i - 40);
  return (a ? '… ' : '') + plain.slice(a, a + len) + (plain.length > a + len ? ' …' : '');
}
/** Für Antworten von CC: die passendsten Notizen (nur mit echter Übereinstimmung). */
export function relevant(text, k = 3) { return search(text, { limit: k }).filter((r) => r.score >= 2); }

// ---------------- Graph ----------------
/** Knoten = Notizen (+ optional fehlende Ziele), Kanten = [[Verknüpfungen]]. */
export function graph({ missing = true, tag = '' } = {}) {
  const idx = index(); const tagF = key(tag).replace(/^#/, '');
  let list = notes(); if (tagF) list = list.filter((n) => tagsOf(n).includes(tagF));
  const ids = new Set(list.map((n) => n.id));
  const nodes = list.map((n) => ({ id: n.id, title: n.title, deg: (idx.out.get(n.id) || []).length + (idx.back.get(n.id)?.size || 0), tags: tagsOf(n) }));
  const edges = [];
  for (const n of list) for (const l of idx.out.get(n.id) || []) {
    const t = idx.byKey.get(key(l));
    if (t && ids.has(t.id)) { if (t.id !== n.id) edges.push([n.id, t.id]); }
    else if (!t && missing) { const mid = `?${key(l)}`; if (!nodes.some((x) => x.id === mid)) nodes.push({ id: mid, title: l, deg: 0, missing: true, tags: [] }); edges.push([n.id, mid]); }
  }
  for (const [a, b] of edges) { const x = nodes.find((n) => n.id === b); if (x?.missing) x.deg += 1; }
  return { nodes, edges };
}
/** Lokaler Graph: Notiz + direkte Nachbarn (Tiefe 1, auf Wunsch 2). */
export function localGraph(id, depth = 1) {
  const g = graph({ missing: false });
  const keep = new Set([id]);
  for (let d = 0; d < depth; d++) for (const [a, b] of g.edges) { if (keep.has(a)) keep.add(b); else if (keep.has(b)) keep.add(a); }
  return { nodes: g.nodes.filter((n) => keep.has(n.id)), edges: g.edges.filter(([a, b]) => keep.has(a) && keep.has(b)) };
}

// ---------------- Ändern ----------------
function uniqueTitle(title, except = null) {
  const base = String(title || '').trim().slice(0, 120) || 'Unbenannt';
  let t = base; let i = 2;
  while (notes().some((n) => n.id !== except && key(n.title) === key(t))) t = `${base} ${i++}`;
  return t;
}
export function createNote({ title = '', body = '', tags = [], source = 'user', pinned = false, id = '' } = {}) {
  const now = Date.now();
  const n = { id: id && !getNote(id) ? id : uid(), title: uniqueTitle(title), body: String(body || ''), tags: tags.map((x) => key(x).replace(/^#/, '')).filter(Boolean), created: now, updated: now, source, ...(pinned ? { pinned: true } : {}) };
  store.update((s) => { s.brain ||= { notes: [], migrated: now }; s.brain.notes.unshift(n); }, { text: `Notiz angelegt: ${n.title}`, icon: 'memory' });
  return n;
}
/** Titeländerung benennt [[Verknüpfungen]] in allen anderen Notizen mit um (wie Obsidian). Liefert Anzahl geänderter Notizen. */
export function updateNote(id, patch = {}) {
  let changed = 0;
  store.update((s) => {
    const n = s.brain.notes.find((x) => x.id === id); if (!n) return;
    if (patch.title != null && key(patch.title) !== key(n.title)) {
      const oldK = key(n.title); const nt = uniqueTitle(patch.title, id);
      for (const o of s.brain.notes) {
        if (o.id === id) continue;
        const nb = o.body.replace(LINK_RE, (m, a, b) => (key(a) === oldK ? `[[${nt}${b ? `|${b}` : ''}]]` : m));
        if (nb !== o.body) { o.body = nb; o.updated = Date.now(); changed += 1; }
      }
      n.title = nt;
    } else if (patch.title != null) n.title = String(patch.title).trim().slice(0, 120) || n.title;
    if (patch.body != null) n.body = String(patch.body);
    if (patch.tags) n.tags = patch.tags.map((x) => key(x).replace(/^#/, '')).filter(Boolean);
    if (patch.pinned != null) { if (patch.pinned) n.pinned = true; else delete n.pinned; }
    n.updated = Date.now();
  });
  return changed;
}
export function deleteNote(id) {
  const n = getNote(id);
  store.update((s) => {
    s.brain.notes = s.brain.notes.filter((x) => x.id !== id);
    // Lösch-Merker: der Ordner-Abgleich (vault.js) darf eine hier gelöschte Notiz nicht aus der Datei wieder anlegen
    if (n) s.brain.deleted = [...(s.brain.deleted || []).filter((x) => x !== id), id].slice(-500);
  }, n ? { text: `Notiz gelöscht: ${n.title}`, icon: 'trash' } : undefined);
}
/** Wurde diese Notiz in CC gelöscht? (für den Ordner-Abgleich) */
export const wasDeleted = (id) => !!id && (store.get().brain.deleted || []).includes(id);
/** Ziel einer Verknüpfung öffnen; fehlt es, wird die Notiz angelegt (wie ein Klick in Obsidian). */
export function openOrCreate(title) { return byTitle(title) || createNote({ title, body: '' }); }
/** Tagesnotiz (YYYY-MM-DD). */
export function dailyNote(d = new Date()) {
  const t = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return byTitle(t) || createNote({ title: t, body: '', tags: ['tagebuch'] });
}
/** Text an eine Notiz anhängen (z. B. Chat-Antwort, Antwort aus ChatGPT/Claude). */
export function appendTo(id, text) {
  const n = getNote(id); if (!n) return;
  updateNote(id, { body: `${n.body.replace(/\s+$/, '')}${n.body.trim() ? '\n\n' : ''}${String(text).trim()}\n` });
}

// ---------------- Austausch (Obsidian-kompatibel: eine .md-Datei je Notiz) ----------------
export const safeFile = (t) => String(t || 'Unbenannt').replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Unbenannt';
/** Notiz als Markdown mit Frontmatter (tags, created, updated). */
export function toMarkdown(n) {
  const tags = (n.tags || []).length ? `tags: [${n.tags.join(', ')}]\n` : '';
  return `---\n${tags}created: ${new Date(n.created).toISOString()}\nupdated: ${new Date(n.updated).toISOString()}\n---\n${n.body}`;
}
/** Markdown-Datei (Obsidian) einlesen: Frontmatter-Tags werden übernommen, Titel = Dateiname. */
export function fromMarkdown(name, text) {
  let body = String(text || '').replace(/\r\n/g, '\n'); let tags = [];
  const fm = body.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fm) {
    body = body.slice(fm[0].length);
    const clean = (x) => x.trim().replace(/^-\s*/, '').replace(/^["']|["']$/g, '').replace(/^#/, '').trim();
    const tl = fm[1].match(/^tags:[ \t]*\[([^\]]*)\]/m) || fm[1].match(/^tags:[ \t]*(\S.*)$/m);
    if (tl) tags = tl[1].split(/[,\s]+/).map(clean).filter(Boolean);
    const list = fm[1].match(/^tags:[ \t]*\n((?:[ \t]*-[ \t]*.+\n?)+)/m);
    if (list) tags = list[1].split('\n').map(clean).filter(Boolean);
  }
  return { title: String(name || '').replace(/\.(md|markdown|txt)$/i, '').trim() || 'Import', body, tags };
}
export function importFiles(list) {
  let n = 0;
  for (const f of list) { const x = fromMarkdown(f.name, f.text); const ex = byTitle(x.title); if (ex) updateNote(ex.id, { body: x.body, tags: [...new Set([...(ex.tags || []), ...x.tags])] }); else createNote({ ...x, source: 'import' }); n += 1; }
  return n;
}
/** Kontext für ChatGPT/Claude-Brücke: Notiz + direkt verknüpfte Notizen, gekürzt. */
export function contextFor(id, max = 6000) {
  const n = getNote(id); if (!n) return '';
  const parts = [`# ${n.title}\n${n.body}`];
  for (const o of outgoing(id).map((x) => x.note).concat(backlinks(id)).filter(Boolean)) {
    if (parts.join('\n').length > max) break;
    if (!parts.some((p) => p.startsWith(`# ${o.title}\n`))) parts.push(`# ${o.title}\n${o.body.slice(0, 1200)}`);
  }
  return parts.join('\n\n---\n\n').slice(0, max);
}

// ---------------- Erinnerungen („merke dir …“) ----------------
/** Notiz „Über mich“ (feste id): hier landen Erinnerungen als Zeilen, wie eine Profilseite in Obsidian. */
export const aboutMe = () => getNote('about-me');
export function rememberFact(text) {
  const line = `- ${String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300)}`;
  const n = aboutMe();
  if (!n) return createNote({ id: 'about-me', title: t('brain.aboutMe'), body: line, tags: ['erinnerung'], source: 'memory' });
  if (!n.body.split('\n').includes(line)) updateNote(n.id, { body: `${n.body.replace(/\s+$/, '')}${n.body.trim() ? '\n' : ''}${line}` });
  return aboutMe();
}
/** Erinnerungen als Liste (Zeilen der Notiz „Über mich“, neueste zuletzt). */
export const facts = () => (aboutMe()?.body || '').split('\n').map((l) => l.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean);
