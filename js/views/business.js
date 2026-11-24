// Business Center (privater Prototyp): unterstützt wirtschaftliche Arbeit – keine Zahlungen, Käufe, Verträge oder
// Kundenkontakte, keine Versprechen über Einnahmen. Zwei Arten von Werkzeugen:
//   • Rechner: rechnen lokal und sofort (ohne KI), Ergebnis ist nachvollziehbar.
//   • Ausarbeitungen: füllen eine strukturierte Anfrage, die im GPT-Arbeitsbereich von den verbundenen Modellen
//     beantwortet wird. Ohne verbundenes Modell kennzeichnet CARVIS die Antwort wie überall als simuliert.
import { esc, uid, download, fmtDate } from '../util.js';
import { icon, toast, confirmDialog } from '../ui.js';
import { store, actions } from '../store.js';
import { t, langInfo } from '../i18n.js';
const loc = () => langInfo().speech;
const B = (k, p) => t(`bz.${k}`, p);

const eur = (v) => (Number.isFinite(v) ? v.toLocaleString(loc(), { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }) : '–');
const num = (v) => { const n = parseFloat(String(v ?? '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };

// ------------------------------------------------------------------ Rechner (echt, lokal)
const CALCS = {
  breakeven: {
    get title() { return B('c.be'); }, icon: 'bolt',
    get fields() { return [['fix', B('f.fix'), '2000'], ['price', B('f.price'), '49'], ['var', B('f.var'), '12']]; },
    run: (f) => {
      const cm = f.price - f.var;
      if (!(cm > 0)) return { error: B('e.price') };
      const units = Math.ceil(f.fix / cm);
      return { rows: [[B('r.cm'), eur(cm)], [B('r.cmr'), `${((cm / f.price) * 100).toFixed(1)} %`], [B('r.beUnits'), B('r.units', { n: units.toLocaleString(loc()) })], [B('r.beRev'), eur(units * f.price)]] };
    },
  },
  price: {
    get title() { return B('c.price'); }, icon: 'doc',
    get fields() { return [['cost', B('f.cost'), '20'], ['margin', B('f.margin'), '35'], ['vat', B('f.vat'), '19']]; },
    run: (f) => {
      if (!(f.margin < 100)) return { error: B('e.margin') };
      const net = f.cost / (1 - f.margin / 100);
      return { rows: [[B('r.net'), eur(net)], [B('r.profit'), eur(net - f.cost)], [B('r.gross'), eur(net * (1 + f.vat / 100))], [B('r.markup'), `${(((net - f.cost) / f.cost) * 100).toFixed(1)} %`]] };
    },
  },
  forecast: {
    get title() { return B('c.fc'); }, icon: 'update',
    get fields() { return [['start', B('f.start'), '1500'], ['growth', B('f.growth'), '8'], ['costs', B('f.costs'), '1200']]; },
    run: (f) => {
      let rev = f.start, sum = 0, profit = 0, first = null;
      const months = [];
      for (let m = 1; m <= 12; m++) { sum += rev; profit += rev - f.costs; if (first == null && rev >= f.costs) first = m; months.push([B('r.month', { n: m }), eur(rev)]); rev *= 1 + f.growth / 100; }
      return { rows: [[B('r.rev12'), eur(sum)], [B('r.res12'), eur(profit)], [B('r.covers'), first ? B('r.month', { n: first }) : B('r.notIn12')], ...months], note: B('n.model') };
    },
  },
  budget: {
    get title() { return B('c.budget'); }, icon: 'dashboard',
    get fields() { return [['income', B('f.income'), '4000'], ['fixed', B('f.fixed'), '2300'], ['variable', B('f.variable'), '900'], ['reserve', B('f.reserve'), '10']]; },
    run: (f) => {
      const res = f.income * f.reserve / 100;
      const free = f.income - f.fixed - f.variable - res;
      return { rows: [[B('r.reserve'), eur(res)], [B('r.free'), eur(free)], [B('r.spendRate'), `${(((f.fixed + f.variable) / f.income) * 100).toFixed(1)} %`]], note: free < 0 ? B('n.over') : '' };
    },
  },
};

// ------------------------------------------------------------------ Ausarbeitungen (über GPT)
const MOD_DEF = [
  ['plan', 'project', [['model', ['idea', 'audience']], ['bplan', ['idea', 'horizon']], ['market', ['market', 'region']]]],
  ['marketing', 'globe', [['mplan', ['product', 'budget']], ['copy', ['product', 'tone']], ['content', ['topic', 'channel']]]],
  ['sales', 'task', [['offer', ['customer', 'service']], ['process', ['product', 'cycle']]]],
  ['auto', 'agent', [['workflow', ['task', 'frequency']], ['report', ['topic', 'audience']]]],
  ['web', 'window', [['site', ['business', 'goal']], ['landing', ['product', 'audience']]]],
];
// Titel, Feldnamen und Arbeitsauftrag an die KI kommen aus dem Wörterbuch (bz.m.*) – Auftrag in der Oberflächensprache.
const MODULES = MOD_DEF.map(([id, ic, tools]) => ({
  id, icon: ic, get title() { return B(`m.${id}`); },
  tools: tools.map(([tid, fields]) => ({
    id: tid, get title() { return B(`m.${id}.${tid}`); },
    get fields() { return fields.map((f) => [f, B(`fl.${f}`)]); },
    prompt: (f) => B(`p.${id}.${tid}`, f),
  })),
}));
// Bewusst NICHT verfügbar (gesonderte Freigabe des Inhabers nötig)
const LOCKED = ['checkout', 'orders', 'license', 'mails', 'invoices', 'purchases'];

let state = { tab: 'overview', calc: null, calcResult: null, tool: null };
const biz = () => { const st = store.get(); if (!st.business || !Array.isArray(st.business.items)) st.business = { items: [] }; return st.business; };

function calcForm(id) {
  const c = CALCS[id];
  return `<form class="card biz-form" data-form="biz-calc" data-calc="${id}"><header class="card-head"><h2>${icon(c.icon)} ${esc(c.title)}</h2><span class="tag tag-ok">${esc(B('localNoAi'))}</span></header>
    <div class="two">${c.fields.map(([k, l, d]) => `<label class="field">${esc(l)}<input name="${k}" inputmode="decimal" value="${esc(d)}" required></label>`).join('')}</div>
    <div class="row-actions"><button class="btn btn-primary" type="submit">${esc(t('fi.calc'))}</button></div>
    ${state.calc === id && state.calcResult ? (state.calcResult.error ? `<div class="notice notice-danger">${esc(state.calcResult.error)}</div>` : `<ul class="status-list biz-result">${state.calcResult.rows.map(([k, v]) => `<li><span class="led led-idle"></span><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></li>`).join('')}</ul>${state.calcResult.note ? `<p class="muted small">${esc(state.calcResult.note)}</p>` : ''}<div class="row-actions"><button class="btn btn-sm" type="button" data-act="biz-save-calc" data-calc="${id}">${icon('save')} ${esc(t('common.save'))}</button></div>`) : ''}
  </form>`;
}

function toolForm(mod, tool) {
  return `<form class="card biz-form" data-form="biz-tool" data-mod="${mod.id}" data-tool="${tool.id}"><header class="card-head"><h2>${icon(mod.icon)} ${esc(tool.title)}</h2><span class="tag">${esc(B('withAi'))}</span></header>
    ${tool.fields.map(([k, l]) => `<label class="field">${esc(l)}<input name="${k}" maxlength="200" required></label>`).join('')}
    <div class="row-actions"><button class="btn btn-primary" type="submit">${icon('chat')} ${esc(B('workOut'))}</button><button class="btn btn-ghost" type="button" data-act="biz-close">${esc(t('common.cancel'))}</button></div>
    <p class="muted small">${esc(B('opensGpt'))}</p>
  </form>`;
}

export default {
  id: 'business',
  get title() { return 'Business'; },
  icon: 'project',
  render(s) {
    const items = biz().items;
    const tabs = [['overview', t('fi.overview')], ...MODULES.map((m) => [m.id, m.title]), ['finance', t('fi.title')], ['saved', B('saved', { n: items.length })]];
    const mod = MODULES.find((m) => m.id === state.tab);
    let body = '';
    if (state.tab === 'overview') {
      body = `<div class="quick">${MODULES.map((m) => `<button class="qa" data-act="biz-tab" data-id="${m.id}">${icon(m.icon)}<b>${esc(m.title)}</b><small>${esc(B('toolsAi', { n: m.tools.length }))}</small></button>`).join('')}
        <button class="qa" data-act="biz-tab" data-id="finance">${icon('bolt')}<b>${esc(t('fi.title'))}</b><small>${esc(B('calcsLocal', { n: Object.keys(CALCS).length }))}</small></button></div>
        <section class="card"><header class="card-head"><h2>${icon('lock')} ${esc(B('locked'))}</h2><span class="tag tag-warn">${esc(B('needsApproval'))}</span></header>
          <ul class="checks">${LOCKED.map((l) => `<li class="sim">${esc(B(`lk.${l}`))}</li>`).join('')}</ul>
          <p class="muted small">${esc(B('lockedHint'))}</p></section>`;
    } else if (state.tab === 'finance') {
      body = `<div class="grid biz-calcs">${Object.keys(CALCS).map(calcForm).join('')}</div>`;
    } else if (state.tab === 'saved') {
      body = items.length ? `<div class="row-actions" style="margin-bottom:12px"><button class="btn btn-sm" data-act="biz-export">${icon('share')} ${esc(B('export'))}</button></div>
        <ul class="mem-list">${[...items].reverse().map((it) => `<li class="glass"><span>${icon(it.kind === 'calc' ? 'bolt' : 'chat')}</span><span><b>${esc(it.title)}</b><br><small class="muted">${esc(it.summary)}</small></span><time>${fmtDate(it.ts)}</time><button class="icon-btn sm ghost" data-act="biz-del" data-id="${it.id}" aria-label="${esc(t('mo.delete'))}">${icon('trash')}</button></li>`).join('')}</ul>`
        : `<p class="empty">${esc(B('noneSaved'))}</p>`;
    } else if (mod) {
      const tool = mod.tools.find((x) => x.id === state.tool);
      body = tool ? toolForm(mod, tool) : `<div class="quick">${mod.tools.map((x) => `<button class="qa" data-act="biz-tool" data-id="${x.id}">${icon(mod.icon)}<b>${esc(x.title)}</b><small>${esc(x.fields.map((f) => f[1]).join(' · '))}</small></button>`).join('')}</div>`;
    }
    return `<div class="page biz"><header class="page-head"><div><p class="eyebrow">${esc(B('eyebrow'))}</p><h1>Business Center</h1>
      <p class="muted">${esc(B('intro'))}</p></div></header>
      <div class="seg biz-tabs" role="tablist">${tabs.map(([id, l]) => `<button role="tab" class="${state.tab === id ? 'on' : ''}" aria-selected="${state.tab === id}" data-act="biz-tab" data-id="${id}">${esc(l)}</button>`).join('')}</div>
      <div class="biz-body">${body}</div></div>`;
  },
  onAct(act, el, ctx) {
    if (act === 'biz-tab') { state = { tab: el.dataset.id, calc: null, calcResult: null, tool: null }; }
    if (act === 'biz-tool') state.tool = el.dataset.id;
    if (act === 'biz-close') state.tool = null;
    if (act === 'biz-save-calc' && state.calcResult && !state.calcResult.error) {
      const c = CALCS[el.dataset.calc];
      store.update((s) => { biz(); s.business.items.push({ id: uid(), kind: 'calc', title: c.title, summary: state.calcResult.rows.slice(0, 3).map(([k, v]) => `${k}: ${v}`).join(' · '), rows: state.calcResult.rows, ts: Date.now() }); });
      toast(B('savedToast'), 'ok', 1400);
    }
    if (act === 'biz-del') confirmDialog(B('delAsk'), { ok: t('mo.delete') }).then((y) => y && store.update((s) => { s.business.items = s.business.items.filter((x) => x.id !== el.dataset.id); }));
    if (act === 'biz-export') {
      const md = biz().items.map((it) => `## ${it.title} (${fmtDate(it.ts)})\n\n${it.rows ? it.rows.map(([k, v]) => `- ${k}: ${v}`).join('\n') : it.prompt || it.summary}`).join('\n\n');
      download(`carvis-business-${new Date().toISOString().slice(0, 10)}.md`, `# CARVIS CORE – Business Center\n\n${md}\n`, 'text/markdown');
    }
    ctx.rerender();
  },
  onSubmit(form, ctx) {
    const fd = Object.fromEntries(new FormData(form));
    if (form.dataset.form === 'biz-calc') {
      const c = CALCS[form.dataset.calc];
      const f = Object.fromEntries(Object.entries(fd).map(([k, v]) => [k, num(v)]));
      state.calc = form.dataset.calc;
      state.calcResult = Object.values(f).some((v) => !Number.isFinite(v)) ? { error: B('e.numbers') } : c.run(f);
      return;
    }
    if (form.dataset.form === 'biz-tool') {
      const mod = MODULES.find((m) => m.id === form.dataset.mod);
      const tool = mod.tools.find((x) => x.id === form.dataset.tool);
      const prompt = tool.prompt(fd);
      store.update((s) => { biz(); s.business.items.push({ id: uid(), kind: 'tool', title: `${mod.title}: ${tool.title}`, summary: Object.values(fd).join(' · '), prompt, ts: Date.now() }); });
      state.tool = null;
      location.hash = '#/chat';
      setTimeout(() => ctx.send(prompt), 300);
    }
  },
};
