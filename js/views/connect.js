// v1.6 (D-071): Verbindungen – alles kostenlos und optional.
//   • ChatGPT / Claude über die Gratis-Brücke (eigenes kostenloses Konto im Browser, keine API, keine Schlüssel)
//   • Gehirn-Ordner auf dem PC (Windows-App): Markdown-Dateien, Obsidian-kompatibel
//   • Claude Desktop per MCP: liest und schreibt das Gehirn über den Gehirn-Ordner (lokal, kein Netz)
import { esc } from '../util.js';
import { icon, toast } from '../ui.js';
import { t } from '../i18n.js';
import { BRIDGES, bridgeOn, setBridge, openBridge } from '../bridge.js';
import { answerDialog } from './brain.js';
import { agentClient, inApp } from '../agent-client.js';
import { vaultState, vaultEnabled, setVault, syncNow, onVault } from '../vault.js';
import * as B from '../brain.js';

let offVault = null;
const sw = (act, on, label, dis = false) => `<label class="switch"><input type="checkbox" data-change="${act}" ${on ? 'checked' : ''} ${dis ? 'disabled' : ''}><span></span> ${esc(label)}</label>`;

function bridgeCard(b) {
  const on = bridgeOn(b.id);
  return `<section class="card conn-card" data-conn="${b.id}">
    <header class="card-head"><h2>${icon('sparkle')} ${esc(b.name)}</h2><span class="tag ${on ? 'tag-ok' : 'tag-plan'}">${esc(on ? t('conn.bridgeOn') : t('cc.s.optional'))}</span></header>
    <p class="small">${esc(t(`conn.${b.id}.how`))}</p>
    <ol class="conn-steps small muted"><li>${esc(t('conn.step1'))}</li><li>${esc(t('conn.step2', { name: b.name }))}</li><li>${esc(t('conn.step3'))}</li></ol>
    ${sw(`bridge-${b.id}`, on, t('conn.useBridge', { name: b.name }))}
    <div class="row-actions">${on ? `<button class="btn btn-sm" data-act="conn-open" data-id="${b.id}">${icon('globe')} ${esc(t('conn.open', { name: b.name }))}</button><button class="btn btn-sm btn-ghost" data-act="conn-answer" data-id="${b.id}">${icon('copy')} ${esc(t('bridge.backTitle', { name: b.name }))}</button>` : ''}</div>
    <p class="small muted">${esc(t(`conn.${b.id}.limit`))}</p>
  </section>`;
}
function vaultCard() {
  const app = agentClient.connected;
  const on = vaultEnabled();
  const vs = vaultState;
  return `<section class="card conn-card" data-conn="vault">
    <header class="card-head"><h2>${icon('file')} ${esc(t('conn.vault'))}</h2><span class="tag ${on && vs.on && !vs.error ? 'tag-ok' : on && vs.error ? 'tag-warn' : 'tag-plan'}">${esc(on ? (vs.error ? t('conn.vaultErr') : vs.on ? t('cc.s.on') : t('conn.vaultWait')) : t('cc.s.optional'))}</span></header>
    <p class="small">${esc(t('conn.vaultHow'))}</p>
    ${app ? sw('vault', on, t('conn.vaultUse')) : `<p class="notice notice-info small">${esc(inApp() ? t('conn.agentWait') : t('conn.appOnlyLong'))}</p>`}
    ${on && vs.path ? `<p class="small">${esc(t('conn.vaultPath'))} <code>${esc(vs.path)}</code></p><p class="small muted">${esc(t('conn.vaultLast', { d: vs.lastSync ? new Date(vs.lastSync).toLocaleTimeString() : '–', n: B.notes().length }))}</p>` : ''}
    ${vs.error ? `<p class="small danger-text">${esc(vs.error)}</p>` : ''}
    ${on && app ? `<div class="row-actions"><button class="btn btn-sm" data-act="conn-sync">${icon('reset')} ${esc(t('conn.syncNow'))}</button></div>` : ''}
    <p class="small muted">${esc(t('conn.vaultSafe'))}</p>
  </section>`;
}
function mcpCard() {
  const cfg = vaultState.mcp ? JSON.stringify({ mcpServers: { 'carvis-core-brain': { command: vaultState.mcp.command, args: vaultState.mcp.args } } }, null, 2) : '';
  return `<section class="card conn-card" data-conn="mcp">
    <header class="card-head"><h2>${icon('plug')} ${esc(t('conn.mcp'))}</h2><span class="tag tag-plan">${esc(t('conn.untested'))}</span></header>
    <p class="small">${esc(t('conn.mcpHow'))}</p>
    ${cfg ? `<ol class="conn-steps small"><li>${esc(t('conn.mcp1'))}</li><li>${esc(t('conn.mcp2'))}</li><li>${esc(t('conn.mcp3'))}</li></ol>
      <div class="code-wrap"><button class="code-copy" data-act="code-copy" type="button">${esc(t('common.copy'))}</button><pre><code>${esc(cfg)}</code></pre></div>` : `<p class="notice notice-info small">${esc(t('conn.mcpNeedVault'))}</p>`}
    <p class="small muted">${esc(t('conn.mcpLimit'))}</p>
  </section>`;
}

export default {
  id: 'connect',
  get title() { return t('nav.connect'); },
  icon: 'plug',
  render() {
    return `<div class="page conn">
      <header class="page-head"><div><p class="eyebrow">${esc(t('conn.free'))}</p><h1>${esc(t('nav.connect'))}</h1><p class="muted">${esc(t('conn.intro'))}</p></div></header>
      <div class="notice notice-ok conn-guard">${icon('lock')} ${esc(t('conn.guard'))}</div>
      <div class="conn-grid">
        ${Object.values(BRIDGES).map(bridgeCard).join('')}
        ${vaultCard()}
        ${mcpCard()}
        <section class="card conn-card" data-conn="agent">
          <header class="card-head"><h2>${icon('monitor')} ${esc(t('conn.agent'))}</h2><span class="tag ${agentClient.connected ? 'tag-ok' : 'tag-plan'}">${esc(agentClient.connected ? t('cc.s.ready') : inApp() ? t('cc.s.off') : t('conn.appOnly'))}</span></header>
          <p class="small">${esc(t('conn.agentHow'))}</p>
          <div class="row-actions"><a class="btn btn-sm btn-ghost" href="#/computer">${icon('monitor')} ${esc(t('view.computer'))}</a></div>
        </section>
      </div>
    </div>`;
  },
  onMount(root, ctx) {
    offVault?.(); offVault = onVault(() => ctx.softRerender());
  },
  onLeave() { offVault?.(); offVault = null; },
  async onChange(el, ctx) {
    const k = el.dataset.change;
    if (k?.startsWith('bridge-')) { setBridge(k.slice(7), el.checked); toast(el.checked ? t('conn.bridgeEnabled', { name: BRIDGES[k.slice(7)].name }) : t('conn.bridgeDisabled'), 'ok'); ctx.rerender(); }
    if (k === 'vault') { await setVault(el.checked, agentClient); ctx.rerender(); }
  },
  async onAct(act, el) {
    if (act === 'conn-open') { try { await openBridge(el.dataset.id, ''); } catch (e) { toast(e.costBlocked ? t(e.message) : e.message, 'danger'); } }
    if (act === 'conn-answer') answerDialog(el.dataset.id, null);
    if (act === 'conn-sync') { await syncNow(); toast(vaultState.error ? vaultState.error : t('conn.synced'), vaultState.error ? 'danger' : 'ok'); }
  },
};
