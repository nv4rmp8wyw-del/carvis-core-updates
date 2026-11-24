import { esc, uid } from '../util.js';
import { icon, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { donut } from '../blocks.js';
import { t, langInfo } from '../i18n.js';
const loc = () => langInfo().speech;
// Kategorien bleiben intern als feste (deutsche) Werte gespeichert – bestehende Daten bleiben gültig; angezeigt wird die Übersetzung.
const catL = (c) => { const k = `fi.cat.${c}`; const v = t(k); return v === k ? c : v; };

// Alle Rechnungen laufen lokal im Browser. Keine Bankanbindung, keine Zahlungen, keine Anlageempfehlung.
const CATS = ['Wohnen', 'Lebensmittel', 'Mobilität', 'Versicherung', 'Abos', 'Freizeit', 'Sparen', 'Sonstiges'];
const NEEDS = ['Wohnen', 'Lebensmittel', 'Mobilität', 'Versicherung'];
const WANTS = ['Abos', 'Freizeit', 'Sonstiges'];
const COLORS = ['#22e4ff', '#2f6bff', '#7a5cff', '#2ff3b1', '#ffc24b', '#ff4d6d', '#7df3ff', '#9b8cff'];

export const num = (v) => { const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
export const eur = (n) => (Number.isFinite(n) ? n.toLocaleString(loc(), { style: 'currency', currency: 'EUR' }) : '–');
const monthly = (i) => (i.interval === 'jahr' ? i.amount / 12 : i.amount);

/** Budget-Kennzahlen (rein, testbar). */
export function budget(items) {
  const inc = items.filter((i) => i.type === 'in').reduce((a, i) => a + monthly(i), 0);
  const out = items.filter((i) => i.type === 'out');
  const byCat = Object.fromEntries(CATS.map((c) => [c, out.filter((i) => i.cat === c).reduce((a, i) => a + monthly(i), 0)]));
  const spend = Object.values(byCat).reduce((a, b) => a + b, 0);
  const sum = (arr) => arr.reduce((a, c) => a + byCat[c], 0);
  return { inc, spend, rest: inc - spend, rate: inc > 0 ? (inc - spend) / inc : null, byCat, needs: sum(NEEDS), wants: sum(WANTS), saving: byCat.Sparen };
}

/** Sparplan: Endwert bei monatlicher Sparrate und jährlicher Rendite (Annahme). */
export function futureValue(monthlySave, years, annualRate) {
  const n = Math.round(years * 12);
  if (!(n > 0)) return 0;
  const r = Math.pow(1 + annualRate, 1 / 12) - 1;
  return Math.abs(r) < 1e-12 ? monthlySave * n : monthlySave * ((Math.pow(1 + r, n) - 1) / r);
}

/** Positionsgröße aus Risiko je Trade. Es wird nichts bestellt. */
export function positionSize(capital, riskPct, entry, stop) {
  const riskAmt = capital * (riskPct / 100);
  const per = Math.abs(entry - stop);
  if (!(capital > 0) || !(riskPct > 0) || !(per > 0)) return null;
  const units = riskAmt / per;
  return { riskAmt, units, value: units * entry, exceeds: units * entry > capital };
}

let scen = null;
let risk = null;

export default {
  id: 'finance',
  get title() { return t('fi.title'); },
  icon: 'doc',
  render(s) {
    const F = s.finance || { items: [], shopping: [] };
    const b = budget(F.items);
    const subs = F.items.filter((i) => i.type === 'out' && i.cat === 'Abos');
    const flex = WANTS.map((c) => [c, b.byCat[c]]).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
    const seg = CATS.map((c, i) => ({ label: catL(c), value: Math.round(b.byCat[c] * 100) / 100, color: COLORS[i] })).filter((x) => x.value > 0);
    return `<div class="page"><header class="page-head"><div><p class="eyebrow">${esc(t('fi.eyebrow'))}</p><h1>${esc(t('fi.h1'))}</h1>
      <p class="muted">${t('fi.intro')}</p></div></header>
      <div class="grid">
        <section class="card glass span-2"><header class="card-head"><h2>${icon('doc')} ${esc(t('fi.budget'))}</h2></header>
          <form class="inline-form" data-form="fin-item">
            <select name="type" aria-label="${esc(t('hv.kind'))}"><option value="out">${esc(t('fi.expense'))}</option><option value="in">${esc(t('fi.income1'))}</option></select>
            <input name="name" placeholder="${esc(t('fi.label'))}" required maxlength="60" aria-label="${esc(t('fi.label'))}">
            <input name="amount" inputmode="decimal" placeholder="${esc(t('fi.amount'))}" required aria-label="${esc(t('fi.amount'))}">
            <select name="cat" aria-label="${esc(t('fi.category'))}">${CATS.map((c) => `<option value="${c}">${esc(catL(c))}</option>`).join('')}</select>
            <select name="interval" aria-label="${esc(t('fi.interval'))}"><option value="monat">${esc(t('fi.monthly'))}</option><option value="jahr">${esc(t('fi.yearly'))}</option></select>
            <button class="btn btn-primary" type="submit">${icon('plus')} ${esc(t('mo.add'))}</button></form>
          ${F.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(t('fi.label'))}</th><th>${esc(t('fi.category'))}</th><th>${esc(t('fi.amountCol'))}</th><th>${esc(t('fi.perMonth'))}</th><th></th></tr></thead><tbody>
            ${F.items.map((i) => `<tr><td>${i.type === 'in' ? '＋' : '−'} ${esc(i.name)}</td><td>${esc(i.type === 'in' ? t('fi.income1') : catL(i.cat))}</td><td>${eur(i.amount)} ${i.interval === 'jahr' ? esc(t('fi.perYear')) : ''}</td><td>${eur(monthly(i))}</td><td><button class="icon-btn sm ghost" data-act="fin-del" data-id="${i.id}" aria-label="${esc(t('mo.delete'))}">${icon('trash')}</button></td></tr>`).join('')}</tbody></table></div>` : `<p class="empty">${esc(t('fi.noItems'))}</p>`}
        </section>
        <section class="card glass"><header class="card-head"><h2>${icon('dashboard')} ${esc(t('fi.overview'))}</h2></header>
          <ul class="status-list"><li><span class="k">${esc(t('fi.income'))}</span><span class="v">${eur(b.inc)}</span></li><li><span class="k">${esc(t('fi.expenses'))}</span><span class="v">${eur(b.spend)}</span></li>
            <li><span class="led led-${b.rest >= 0 ? 'ok' : 'danger'}"></span><span class="k">${esc(t('fi.left'))}</span><span class="v">${eur(b.rest)}${b.rate != null ? ` <small>${esc(t('fi.ofIncome', { n: Math.round(b.rate * 100) }))}</small>` : ''}</span></li></ul>
          ${seg.length ? donut(seg, eur(b.spend).replace(/\s?€/, '')) : ''}</section>
        ${b.inc > 0 ? `<section class="card glass"><header class="card-head"><h2>${icon('preview')} ${esc(t('fi.rule'))}</h2></header>
          <ul class="status-list"><li><span class="k">${esc(t('fi.needs'))}</span><span class="v">${Math.round((b.needs / b.inc) * 100)} %</span></li><li><span class="k">${esc(t('fi.wants'))}</span><span class="v">${Math.round((b.wants / b.inc) * 100)} %</span></li><li><span class="k">${esc(t('fi.saving'))}</span><span class="v">${Math.round(((b.saving + Math.max(0, b.rest)) / b.inc) * 100)} %</span></li></ul>
          <p class="muted small">${esc(t('fi.ruleHint', { n: NEEDS.map(catL).join(', '), w: WANTS.map(catL).join(', ') }))}</p></section>` : ''}
        ${flex.length || subs.length ? `<section class="card glass"><header class="card-head"><h2>${icon('bolt')} ${esc(t('fi.potential'))}</h2></header>
          <ul class="status-list">${flex.map(([c, v]) => `<li><span class="k">${esc(catL(c))}: ${eur(v)} ${esc(t('fi.perMonthShort'))}</span><span class="v">−10 % = ${eur(v * 0.1)} ${esc(t('fi.perMonthShort'))}, ${eur(v * 1.2)} ${esc(t('fi.perYear'))}</span></li>`).join('')}</ul>
          ${subs.length ? `<p class="muted small">${esc(t('fi.subs', { l: subs.map((i) => `${i.name} ${eur(monthly(i) * 12)}${t('fi.perYear')}`).join(', ') }))}</p>` : ''}
          <p class="muted small">${esc(t('fi.whatIf'))}</p></section>` : ''}

        <section class="card glass span-2"><header class="card-head"><h2>${icon('bolt')} ${esc(t('fi.plan'))}</h2></header>
          <form class="inline-form" data-form="fin-scen"><input name="save" inputmode="decimal" placeholder="${esc(t('fi.rate'))}" required aria-label="${esc(t('fi.rate'))}"><input name="years" inputmode="numeric" placeholder="${esc(t('fi.years'))}" required aria-label="${esc(t('fi.years'))}"><button class="btn btn-primary" type="submit">${esc(t('fi.calc'))}</button></form>
          ${scen ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(t('fi.assumed'))}</th><th>${esc(t('fi.endValue', { n: scen.years }))}</th><th>${esc(t('fi.paidIn'))}</th></tr></thead><tbody>
            ${[0, 0.03, 0.06].map((r) => `<tr><td>${Math.round(r * 100)} %</td><td>${eur(futureValue(scen.save, scen.years, r))}</td><td>${eur(scen.save * scen.years * 12)}</td></tr>`).join('')}</tbody></table></div>
            <p class="muted small">${t('fi.noForecast')}</p>` : ''}
        </section>

        <section class="card glass span-2"><header class="card-head"><h2>${icon('lock')} ${esc(t('fi.risk'))}</h2><span class="tag tag-warn">${esc(t('fi.noOrders'))}</span></header>
          <form class="inline-form" data-form="fin-risk"><input name="capital" inputmode="decimal" placeholder="${esc(t('fi.capital'))}" required aria-label="${esc(t('fi.capital'))}"><input name="risk" inputmode="decimal" placeholder="${esc(t('fi.riskPct'))}" required aria-label="${esc(t('fi.riskPct'))}"><input name="entry" inputmode="decimal" placeholder="${esc(t('fi.entry'))}" required aria-label="${esc(t('fi.entry'))}"><input name="stop" inputmode="decimal" placeholder="Stop-Loss" required aria-label="Stop-Loss"><button class="btn btn-primary" type="submit">${esc(t('fi.calc'))}</button></form>
          ${risk ? (risk.res ? `<ul class="status-list"><li><span class="k">${esc(t('fi.maxLoss'))}</span><span class="v">${eur(risk.res.riskAmt)}</span></li><li><span class="k">${esc(t('fi.posSize'))}</span><span class="v">${esc(t('fi.units', { n: risk.res.units.toLocaleString(loc(), { maximumFractionDigits: 4 }) }))} <small>${esc(t('fi.value', { v: eur(risk.res.value) }))}</small></span></li>
            ${[3, 5, 10].map((n) => { const left = risk.capital * Math.pow(1 - risk.pct / 100, n); const need = 1 / (1 - (1 - left / risk.capital)) - 1; return `<li><span class="k">${esc(t('fi.afterLosses', { n }))}</span><span class="v">${eur(left)} <small>${esc(t('fi.recover', { n: Math.round(need * 100) }))}</small></span></li>`; }).join('')}</ul>
            ${risk.res.exceeds ? `<div class="notice notice-warn">${esc(t('fi.exceeds'))}</div>` : ''}
            <p class="muted small">${esc(t('fi.riskHint'))}</p>` : `<div class="notice notice-warn">${esc(t('fi.invalid'))}</div>`) : ''}
        </section>

        <section class="card glass span-2"><header class="card-head"><h2>${icon('task')} ${esc(t('fi.shop'))}</h2></header>
          <form class="inline-form" data-form="shop-item"><input name="name" placeholder="${esc(t('fi.product'))}" required maxlength="60" aria-label="${esc(t('fi.product'))}"><input name="shop" placeholder="Shop" required maxlength="40" aria-label="Shop"><input name="price" inputmode="decimal" placeholder="${esc(t('fi.price'))}" required aria-label="${esc(t('fi.price'))}"><input name="target" inputmode="decimal" placeholder="${esc(t('fi.target'))}" aria-label="${esc(t('fi.target'))}"><button class="btn btn-primary" type="submit">${icon('plus')} ${esc(t('mo.add'))}</button></form>
          ${(F.shopping || []).length ? `<ul class="task-list">${F.shopping.map((p) => {
            const best = p.prices.length ? p.prices.reduce((a, c) => (c.price < a.price ? c : a)) : null;
            const hit = best && p.target != null && best.price <= p.target;
            return `<li class="task glass"><div class="task-main"><span class="task-title">${esc(p.name)} ${hit ? `<span class="tag tag-ok">${esc(t('fi.hit'))}</span>` : ''}</span>
              <span class="task-meta">${p.prices.map((x) => `<span class="${best && x === best ? 'ok' : ''}">${esc(x.shop)}: ${eur(x.price)}${best && x === best && p.prices.length > 1 ? ` ✓ ${esc(t('fi.cheapest'))}` : ''}</span>`).join(' · ')}${p.target != null ? ` · ${esc(t('fi.targetShort', { v: eur(p.target) }))}` : ''}</span></div>
              <button class="icon-btn sm ghost" data-act="shop-del" data-id="${p.id}" aria-label="${esc(t('mo.delete'))}">${icon('trash')}</button></li>`;
          }).join('')}</ul>` : `<p class="empty">${esc(t('fi.noProducts'))}</p>`}
          <p class="muted small">${t('fi.notAvail')}</p>
        </section>
      </div></div>`;
  },
  onSubmit(form) {
    const f = new FormData(form);
    const k = form.dataset.form;
    if (k === 'fin-item') {
      const amount = num(f.get('amount'));
      if (!(amount > 0)) return;
      store.update((s) => { s.finance.items.push({ id: uid(), type: f.get('type'), name: String(f.get('name')).trim(), amount, cat: f.get('cat'), interval: f.get('interval') }); }, { text: t('fi.logItem', { n: f.get('name') }), icon: 'doc' });
    }
    if (k === 'fin-scen') {
      const save = num(f.get('save')), years = num(f.get('years'));
      scen = save > 0 && years > 0 && years <= 60 ? { save, years } : null;
    }
    if (k === 'fin-risk') {
      const capital = num(f.get('capital')), pct = num(f.get('risk'));
      const res = positionSize(capital, pct, num(f.get('entry')), num(f.get('stop')));
      risk = { capital, pct, res: pct > 0 && pct <= 100 ? res : null };
    }
    if (k === 'shop-item') {
      const price = num(f.get('price')), tg = num(f.get('target')), name = String(f.get('name')).trim(), shop = String(f.get('shop')).trim();
      if (!(price > 0)) return;
      store.update((s) => {
        let p = s.finance.shopping.find((x) => x.name.toLowerCase() === name.toLowerCase());
        if (!p) { p = { id: uid(), name, target: null, prices: [] }; s.finance.shopping.unshift(p); }
        const ex = p.prices.find((x) => x.shop.toLowerCase() === shop.toLowerCase());
        if (ex) ex.price = price; else p.prices.push({ shop, price });
        if (tg > 0) p.target = tg;
      }, { text: t('fi.logShop', { n: name }), icon: 'task' });
    }
  },
  async onAct(act, el, ctx) {
    if (act === 'fin-del') store.update((s) => { s.finance.items = s.finance.items.filter((i) => i.id !== el.dataset.id); });
    if (act === 'shop-del' && (await confirmDialog(t('fi.removeAsk'), { ok: t('mo.remove') }))) store.update((s) => { s.finance.shopping = s.finance.shopping.filter((p) => p.id !== el.dataset.id); });
    ctx.rerender();
  },
};
