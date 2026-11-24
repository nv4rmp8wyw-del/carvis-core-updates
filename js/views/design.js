// Darstellung (CARVIS CORE 4.1): radikal vereinfacht – Hell oder Dunkel, Textgröße, Bewegung, Orb.
// Farbeditoren, Profile, Dichte- und Glasregler gibt es nicht mehr (D-044). Gespeicherte ältere Werte bleiben im
// Backup erhalten, werden aber nicht mehr angewendet. Das Designsystem ist fest abgestimmt (css/cc.css, Abschnitt 12).
import { store, actions } from '../store.js';
import { esc } from '../util.js';
import { icon, toast } from '../ui.js';
import { applyTheme, measureContrast } from '../theme.js';
import { t as tr } from '../i18n.js';
const CK = ['textBg', 'textCard', 'text2Card', 'accentBg']; // Reihenfolge wie measureContrast()

const TEXT = [{ v: 0.92, get label() { return tr('ds.small'); } }, { v: 1, get label() { return tr('ds.normal'); } }, { v: 1.12, get label() { return tr('ds.large'); } }];
const set = (patch) => {
  const t = { ...(store.get().settings.theme || {}), ...patch };
  actions.setSettings({ theme: t });
  applyTheme(store.get().settings.theme);
};
const seg = (name, cur, opts) => `<div class="seg" role="radiogroup" aria-label="${esc(name)}">${opts.map((o) => `<button type="button" role="radio" aria-checked="${o.on}" class="${o.on ? 'on' : ''}" data-act="${o.act}" data-v="${o.v}">${o.icon ? icon(o.icon) : ''}${esc(o.label)}</button>`).join('')}</div>`;

export default {
  id: 'design',
  get title() { return tr('ds.title'); },
  render(st) {
    const t = st.settings.theme || {};
    const light = document.documentElement.dataset.theme === 'light';
    const contrast = measureContrast();
    return `<div class="page page-narrow design-page">
      <header class="page-head"><div><h1>${esc(tr('ds.title'))}</h1><p class="muted">${esc(tr('ds.intro'))}</p></div></header>
      <section class="card design-basic">
        <div class="design-row"><b>${esc(tr('mo.mode'))}</b>${seg(tr('mo.mode'), light, [{ label: tr('ds.light'), icon: 'sun', act: 'design-mode', v: 'light', on: light }, { label: tr('ds.dark'), icon: 'moon', act: 'design-mode', v: 'dark', on: !light }])}</div>
        <div class="design-row"><b>${esc(tr('ds.textSize'))}</b>${seg(tr('ds.textSize'), t.textScale, TEXT.map((x) => ({ label: x.label, act: 'design-text', v: x.v, on: Math.abs((t.textScale || 1) - x.v) < 0.03 })))}</div>
        <div class="design-row"><b>${esc(tr('ds.motion'))}</b>${seg(tr('ds.motion'), st.settings.reduceMotion, [{ label: tr('ds.gentle'), act: 'design-motion', v: 'normal', on: !st.settings.reduceMotion }, { label: tr('ds.reduced'), act: 'design-motion', v: 'reduced', on: !!st.settings.reduceMotion }])}</div>
        <div class="design-row"><b>CARVIS-Orb</b>${seg('Orb', t.coreView, [{ label: tr('ds.show'), act: 'design-orb', v: 'full', on: t.coreView !== 'off' }, { label: tr('ds.off'), act: 'design-orb', v: 'off', on: t.coreView === 'off' }])}</div>
      </section>
      <section class="card"><header class="card-head"><h2>${icon('preview')} ${esc(tr('ds.readability'))}</h2></header>
        <ul class="status-list">${contrast.map(([k, v], i) => `<li><span class="led led-${v >= 4.5 ? 'ok' : v >= 3 ? 'warn' : 'danger'}"></span>${esc(CK[i] ? tr(`ds.c.${CK[i]}`) : k)}<b>${v.toFixed(1)} : 1</b></li>`).join('')}</ul>
        <p class="small muted">${esc(tr('ds.measured'))}</p>
      </section>
    </div>`;
  },
  onAct(act, el, ctx) {
    const v = el?.dataset.v;
    if (act === 'design-mode') set({ mode: v });
    if (act === 'design-text') set({ textScale: Number(v) });
    if (act === 'design-orb') set({ coreView: v });
    if (act === 'design-motion') { actions.setSettings({ reduceMotion: v === 'reduced' }); ctx.applySettings(); }
    if (act === 'design-mode') toast(v === 'light' ? tr('ds.lightToast') : tr('ds.darkToast'), 'info', 1200);
    document.dispatchEvent(new Event('cc-theme'));
    ctx.rerender();
  },
};
