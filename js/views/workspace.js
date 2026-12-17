// GPT-Modus: Chat, Projekte, Aufgaben, Vorschauen, Dokumente, Gedächtnis.
import { esc, fmtDate, relTime, download } from '../util.js';
import { icon, modal, confirmDialog, toast } from '../ui.js';
import { renderBlocks } from '../blocks.js';
import { actions, projectProgress, store } from '../store.js';
import { t as tr } from '../i18n.js'; // als tr: in dieser Datei heißen Aufgaben-Variablen t
const lbl = (k, v) => { const x = tr(`ws.${k}.${v}`); return x === `ws.${k}.${v}` ? v : x; }; // gespeicherte Werte bleiben, Anzeige übersetzt

// Vorschläge bleiben vorerst deutsch: die lokalen Chat-Befehle (js/engine.js) verstehen bisher nur deutsche Formulierungen.
// Vorschläge in der Oberflächensprache (D-064): jeder Vorschlag löst in dieser Sprache einen echten lokalen Befehl aus.
export const chips = (list = tr('lc.chips')) => (Array.isArray(list) ? list : []).map((s) => `<button class="chip" data-act="suggest" data-text="${esc(s)}">${esc(s)}</button>`).join('');

// ---------------- Projekte ----------------
export const projects = {
  id: 'projects',
  get title() { return tr('nav.projects'); },
  icon: 'project',
  render(s) {
    return `<div class="page">
      <header class="page-head"><div><p class="eyebrow">${esc(tr('ws.local'))}</p><h1>${esc(tr('nav.projects'))}</h1></div></header>
      <form class="inline-form glass" data-form="add-project">
        <input name="name" placeholder="${esc(tr('ws.newProject'))}" required maxlength="80" aria-label="${esc(tr('ws.projectName'))}">
        <input name="description" placeholder="${esc(tr('ws.shortDesc'))}" maxlength="200" aria-label="${esc(tr('ws.desc'))}">
        <button class="btn btn-primary" type="submit">${icon('plus')} ${esc(tr('ws.create'))}</button>
      </form>
      <div class="cards">${s.projects.map((p) => {
        const list = s.tasks.filter((t) => t.projectId === p.id);
        const pr = projectProgress(p, s.tasks);
        return `<article class="proj glass">
          <div class="proj-head"><h3>${esc(p.name)}</h3>
            <select data-change="project-status" data-id="${p.id}" aria-label="${esc(tr('mo.status'))}">${['aktiv', 'pausiert', 'abgeschlossen'].map((x) => `<option value="${x}" ${x === p.status ? 'selected' : ''}>${esc(lbl('ps', x))}</option>`).join('')}</select></div>
          <p class="muted">${esc(p.description) || `<i>${esc(tr('ws.noDesc'))}</i>`}</p>
          <div class="progress big"><span style="--w:${pr}%"></span></div>
          <div class="proj-meta"><span>${pr} %</span><span>${esc(tr('ws.tasksDone', { d: list.filter((t) => t.done).length, n: list.length }))}</span><span>${esc(tr('ws.updated', { r: relTime(p.updated) }))}</span></div>
          <ul class="mini-list">${list.slice(0, 4).map((t) => `<li><button class="check ${t.done ? 'on' : ''}" data-act="toggle-task" data-id="${t.id}" aria-label="${esc(tr('ws.toggle'))}"></button><span class="${t.done ? 'done' : ''}">${esc(t.title)}</span></li>`).join('')}</ul>
          <div class="row-actions">
            <button class="btn btn-ghost btn-sm" data-act="project-add-task" data-id="${p.id}">${icon('plus')} ${esc(tr('ws.task'))}</button>
            <button class="btn btn-ghost btn-sm" data-act="project-edit" data-id="${p.id}">${esc(tr('ws.edit'))}</button>
            <button class="btn btn-ghost btn-sm danger-text" data-act="project-delete" data-id="${p.id}">${icon('trash')}</button>
          </div>
        </article>`;
      }).join('') || `<p class="empty">${esc(tr('ws.noProjects'))}</p>`}</div>
    </div>`;
  },
  async onAct(act, el, ctx) {
    const id = el.dataset.id;
    const p = store.get().projects.find((x) => x.id === id);
    if (act === 'project-delete' && p) {
      if (await confirmDialog(tr('ws.delProject', { n: p.name }), { ok: tr('mo.delete') })) {
        actions.deleteProject(id);
        toast(tr('ws.projectDeleted'));
      }
    }
    if (act === 'project-edit' && p) {
      const res = await modal({
        title: tr('ws.editProject'),
        body: `<label class="field">${esc(tr('ws.name'))}<input id="pe-name" value="${esc(p.name)}" maxlength="80" autofocus></label>
               <label class="field">${esc(tr('ws.desc'))}<textarea id="pe-desc" rows="3" maxlength="200">${esc(p.description)}</textarea></label>`,
        actions: [{ label: tr('common.cancel'), value: null }, { label: tr('common.save'), cls: 'btn-primary', getValue: (w) => ({ name: w.querySelector('#pe-name').value.trim(), description: w.querySelector('#pe-desc').value.trim() }) }],
      });
      if (res?.name) actions.updateProject(id, res);
    }
    if (act === 'project-add-task' && p) ctx.quickTask(p.id);
  },
  onSubmit(form) {
    const f = new FormData(form);
    if (!f.get('name').trim()) return;
    actions.addProject({ name: f.get('name'), description: f.get('description').trim() });
    toast(tr('ws.projectCreated'), 'ok');
  },
  onChange(el) {
    if (el.dataset.change === 'project-status') actions.updateProject(el.dataset.id, { status: el.value });
  },
};

// ---------------- Aufgaben ----------------
let taskFilter = 'offen';
export const tasks = {
  id: 'tasks',
  get title() { return tr('ws.tasks'); },
  icon: 'task',
  render(s) {
    const prio = { hoch: 0, mittel: 1, niedrig: 2 };
    const list = s.tasks
      .filter((t) => (taskFilter === 'alle' ? true : taskFilter === 'offen' ? !t.done : t.done))
      .sort((a, b) => a.done - b.done || prio[a.priority] - prio[b.priority] || b.created - a.created);
    const proj = (id) => s.projects.find((p) => p.id === id)?.name;
    return `<div class="page">
      <header class="page-head"><div><p class="eyebrow">${esc(tr('ws.openDone', { o: s.tasks.filter((t) => !t.done).length, d: s.tasks.filter((t) => t.done).length }))}</p><h1>${esc(tr('ws.tasks'))}</h1></div>
        <div class="seg" role="group" aria-label="Filter">${['offen', 'erledigt', 'alle'].map((f) => `<button class="${f === taskFilter ? 'on' : ''}" data-act="task-filter" data-f="${f}">${esc(lbl('tf', f))}</button>`).join('')}</div></header>
      <form class="inline-form glass" data-form="add-task">
        <input name="title" placeholder="${esc(tr('ws.newTask'))}" required maxlength="140" aria-label="${esc(tr('ws.task'))}">
        <select name="projectId" aria-label="${esc(tr('ws.project'))}"><option value="">${esc(tr('ws.noProject'))}</option>${s.projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
        <select name="priority" aria-label="${esc(tr('ws.priority'))}">${['hoch', 'mittel', 'niedrig'].map((x) => `<option value="${x}" ${x === 'mittel' ? 'selected' : ''}>${esc(lbl('pr', x))}</option>`).join('')}</select>
        <input name="due" type="date" aria-label="${esc(tr('ws.dueOn'))}">
        <button class="btn btn-primary" type="submit">${icon('plus')} ${esc(tr('mo.add'))}</button>
      </form>
      <ul class="task-list">${list.map((t) => {
        const overdue = t.due && !t.done && new Date(t.due) < new Date(new Date().toDateString());
        return `<li class="task glass ${t.done ? 'is-done' : ''}">
          <button class="check ${t.done ? 'on' : ''}" data-act="toggle-task" data-id="${t.id}" aria-label="${esc(t.done ? tr('ws.reopen') : tr('ws.done'))}"></button>
          <div class="task-main"><span class="task-title">${esc(t.title)}</span>
            <span class="task-meta">${proj(t.projectId) ? `${icon('project')} ${esc(proj(t.projectId))}` : ''}${t.due ? `<span class="${overdue ? 'overdue' : ''}">${esc(tr('agm.due', { d: fmtDate(t.due) }))}</span>` : ''}</span></div>
          <span class="tag tag-${t.priority === 'hoch' ? 'danger' : t.priority === 'mittel' ? 'warn' : 'idle'}">${esc(lbl('pr', t.priority))}</span>
          <button class="icon-btn sm ghost" data-act="task-delete" data-id="${t.id}" aria-label="${esc(tr('mo.delete'))}">${icon('trash')}</button>
        </li>`;
      }).join('') || `<li class="empty">${esc(lbl('noTasks', taskFilter))}</li>`}</ul>
    </div>`;
  },
  async onAct(act, el, ctx) {
    if (act === 'task-filter') { taskFilter = el.dataset.f; ctx.rerender(); }
    if (act === 'task-delete') {
      const t = store.get().tasks.find((x) => x.id === el.dataset.id);
      if (t && (await confirmDialog(tr('ws.delTask', { n: t.title }), { ok: tr('mo.delete') }))) actions.deleteTask(t.id);
    }
  },
  onSubmit(form) {
    const f = new FormData(form);
    if (!f.get('title').trim()) return;
    actions.addTask({ title: f.get('title'), projectId: f.get('projectId') || null, priority: f.get('priority'), due: f.get('due') });
    toast(tr('ws.taskAdded'), 'ok');
  },
};

// ---------------- Vorschauen ----------------
export const previews = {
  id: 'previews',
  get title() { return tr('ws.previews'); },
  icon: 'preview',
  render(s) {
    const kinds = (b) => [...new Set(b.map((x) => ({ steps: tr('ws.k.steps'), risks: tr('ws.k.risks'), table: tr('ws.k.table'), chart: tr('ws.k.chart'), donut: tr('ws.k.chart') }[x.type])).filter(Boolean))];
    return `<div class="page">
      <header class="page-head"><div><p class="eyebrow">${esc(tr('ws.fromChat'))}</p><h1>${esc(tr('ws.previews'))}</h1>
        <p class="muted">${esc(tr('ws.previewsIntro'))}</p></div></header>
      <div class="cards">${s.previews.map((p) => `<article class="prev glass" data-act="preview-open" data-id="${p.id}" tabindex="0" role="button">
          <div class="prev-thumb">${renderBlocks(p.blocks.filter((b) => b.type !== 'notice').slice(0, 1))}</div>
          <h3>${esc(p.title)}</h3>
          <div class="proj-meta"><span class="src ${p.source === 'local' ? 'src-local' : p.source === 'llm' ? 'src-llm' : 'src-demo'}">${esc(p.source === 'local' ? tr('ws.localData') : p.source === 'llm' ? 'LLM' : tr('ws.simulated'))}</span>${kinds(p.blocks).map((k) => `<span>${esc(k)}</span>`).join('')}<span>${relTime(p.created)}</span></div>
        </article>`).join('') || `<p class="empty">${esc(tr('ws.noPreviews'))}</p>`}</div>
    </div>`;
  },
  async onAct(act, el) {
    const p = store.get().previews.find((x) => x.id === el.dataset.id);
    if (act !== 'preview-open' || !p) return;
    const r = await modal({
      title: p.title,
      wide: true,
      body: renderBlocks(p.blocks),
      actions: [{ label: tr('mo.delete'), value: 'del', cls: 'btn-ghost danger-text' }, { label: tr('ws.saveAsDoc'), value: 'doc', cls: 'btn-primary' }],
    });
    if (r === 'del' && (await confirmDialog(tr('ws.delPreview'), { ok: tr('mo.delete') }))) actions.deletePreview(p.id);
    if (r === 'doc') {
      actions.addDocument({ title: p.title, content: blocksToText(p.blocks) });
      toast(tr('ws.savedAsDoc'), 'ok');
    }
  },
};

export function blocksToText(blocks = []) {
  return blocks.map((b) => {
    if (b.type === 'steps') return `## ${b.title || tr('ws.k.steps')}\n${b.items.map((x, i) => `${i + 1}. ${x}`).join('\n')}`;
    if (b.type === 'risks') return `## ${b.title || tr('ws.k.risks')}\n${b.rows.map(([r, l, m]) => `- ${r} (${l}) → ${m}`).join('\n')}`;
    if (b.type === 'table') return `## ${b.title || tr('ws.k.table')}\n| ${b.columns.join(' | ')} |\n| ${b.columns.map(() => '---').join(' | ')} |\n${b.rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}`;
    if (b.type === 'chart') return `## ${b.title}\n${b.items.map((i) => `- ${i.label}: ${i.value}${b.unit || ''}`).join('\n')}`;
    if (b.type === 'donut') return `## ${b.title}\n${b.segments.map((i) => `- ${i.label}: ${i.value}`).join('\n')}`;
    if (b.type === 'notice') return `> ${b.text}`;
    return '';
  }).filter(Boolean).join('\n\n');
}

// ---------------- Dokumente ----------------
let currentDoc = null;
export const documents = {
  id: 'documents',
  get title() { return tr('nav.files'); },
  icon: 'doc',
  open(id) { currentDoc = id; },
  render(s) {
    const d = s.documents.find((x) => x.id === currentDoc) || null;
    return `<div class="page docs-page">
      <header class="page-head"><div><p class="eyebrow">${esc(tr('ws.docsEyebrow'))}</p><h1>${esc(tr('ws.documents'))}</h1></div>
        <button class="btn btn-primary" data-act="doc-new">${icon('plus')} ${esc(tr('ws.newDoc'))}</button></header>
      <div class="docs ${d ? 'has-doc' : ''}">
        <ul class="doc-list glass">${s.documents.map((x) => `<li><button class="${x.id === currentDoc ? 'on' : ''}" data-act="doc-open" data-id="${x.id}"><b>${esc(x.title)}</b><small>${relTime(x.updated)}</small></button></li>`).join('') || `<li class="empty">${esc(tr('ws.noDocs'))}</li>`}</ul>
        ${d ? `<form class="doc-editor glass" data-form="doc-save" data-id="${d.id}">
            <div class="doc-bar"><button type="button" class="btn btn-ghost btn-sm back" data-act="doc-close">‹ ${esc(tr('ws.list'))}</button>
              <input name="title" value="${esc(d.title)}" aria-label="${esc(tr('ws.title'))}" maxlength="120">
              <button type="button" class="btn btn-ghost btn-sm" data-act="doc-export" data-id="${d.id}">.md</button>
              <button type="button" class="btn btn-ghost btn-sm danger-text" data-act="doc-delete" data-id="${d.id}">${icon('trash')}</button>
              <button type="submit" class="btn btn-primary btn-sm">${esc(tr('common.save'))}</button></div>
            <textarea name="content" placeholder="${esc(tr('ws.writeHere'))}" aria-label="${esc(tr('pc.content'))}">${esc(d.content)}</textarea>
            <small class="muted">${esc(tr('ws.lastSaved', { r: relTime(d.updated) }))}</small>
          </form>` : `<div class="doc-empty glass"><p class="muted">${esc(tr('ws.pickDoc'))}<br>${esc(tr('ws.tipSave'))} ${icon('save')}</p></div>`}
      </div>
    </div>`;
  },
  async onAct(act, el, ctx) {
    const id = el.dataset.id;
    if (act === 'doc-new') { currentDoc = actions.addDocument({ title: tr('ws.newDoc') }).id; ctx.rerender(); }
    if (act === 'doc-open') { currentDoc = id; ctx.rerender(); }
    if (act === 'doc-close') { currentDoc = null; ctx.rerender(); }
    if (act === 'doc-export') {
      const d = store.get().documents.find((x) => x.id === id);
      if (d) download(`${d.title.replace(/[^\wäöüÄÖÜß -]/g, '').trim() || 'dokument'}.md`, `# ${d.title}\n\n${d.content}`, 'text/markdown');
    }
    if (act === 'doc-delete') {
      const d = store.get().documents.find((x) => x.id === id);
      if (d && (await confirmDialog(tr('ws.delDoc', { n: d.title }), { ok: tr('mo.delete') }))) { actions.deleteDocument(id); currentDoc = null; }
    }
  },
  onSubmit(form) {
    const f = new FormData(form);
    actions.updateDocument(form.dataset.id, { title: f.get('title').trim() || tr('ws.untitled'), content: f.get('content') });
    toast(tr('ws.saved'), 'ok', 1600);
  },
};

// ---------------- Gedächtnis ----------------
export const memory = {
  id: 'memory',
  get title() { return tr('ws.memory'); },
  icon: 'memory',
  render(s) {
    return `<div class="page">
      <header class="page-head"><div><p class="eyebrow">${esc(tr('ws.memEyebrow', { n: s.memory.length }))}</p><h1>${esc(tr('ws.memory'))}</h1>
        <p class="muted">${esc(tr('ws.memIntro'))}</p></div>
        <div class="row-actions"><label class="switch"><input type="checkbox" data-change="use-memory" ${s.settings.useMemory ? 'checked' : ''}><span></span> ${esc(tr('ws.useMemory'))}</label>
        <button class="btn btn-sm" data-act="memory-export" ${s.memory.length ? '' : 'disabled'}>${icon('save')} ${esc(tr('ws.memExport'))}</button></div></header>
      <form class="inline-form glass" data-form="add-memory">
        <input name="text" placeholder="${esc(tr('ws.memPh'))}" required maxlength="300" aria-label="${esc(tr('ws.newMem'))}">
        <button class="btn btn-primary" type="submit">${icon('plus')} ${esc(tr('ws.remember'))}</button>
      </form>
      <ul class="mem-list">${s.memory.map((m) => `<li class="glass">${icon('memory')}<span>${esc(m.text)}</span><time>${fmtDate(m.created)}</time>
          <button class="icon-btn sm ghost" data-act="memory-edit" data-id="${m.id}" aria-label="${esc(tr('ws.memEdit'))}" title="${esc(tr('ws.memEdit'))}">${icon('doc')}</button>
          <button class="icon-btn sm ghost" data-act="memory-delete" data-id="${m.id}" aria-label="${esc(tr('ws.forget'))}">${icon('trash')}</button></li>`).join('') || `<li class="empty">${esc(tr('ws.memEmpty'))}</li>`}</ul>
    </div>`;
  },
  async onAct(act, el) {
    if (act === 'memory-delete' && (await confirmDialog(tr('ws.forgetAsk'), { ok: tr('ws.forget') }))) actions.deleteMemory(el.dataset.id);
    // v1.4: Erinnerungen bearbeiten und exportieren (lokale JSON-Datei, nichts verlässt das Gerät ungefragt)
    if (act === 'memory-edit') {
      const m = store.get().memory.find((x) => x.id === el.dataset.id);
      if (!m) return;
      const v = await modal({ title: tr('ws.memEdit'), body: `<label class="field">${esc(tr('ws.newMem'))}<textarea id="mem-edit" maxlength="300" rows="3" autofocus>${esc(m.text)}</textarea></label>`,
        actions: [{ label: tr('common.cancel'), value: null }, { label: tr('common.save'), cls: 'btn-primary', getValue: (w) => w.querySelector('#mem-edit').value }] });
      if (v != null && v.trim() && v.trim() !== m.text) { actions.updateMemory(m.id, v); toast(tr('ws.memSaved'), 'ok'); }
    }
    if (act === 'memory-export') {
      const list = store.get().memory.map(({ id, text, created, edited }) => ({ id, text, created: new Date(created).toISOString(), ...(edited ? { edited: new Date(edited).toISOString() } : {}) }));
      download(`carvis-erinnerungen-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'CARVIS CORE', kind: 'memory', count: list.length, items: list }, null, 2), 'application/json');
    }
  },
  onSubmit(form) {
    const t = new FormData(form).get('text').trim();
    if (t) actions.addMemory(t);
  },
  onChange(el) {
    if (el.dataset.change === 'use-memory') actions.setSettings({ useMemory: el.checked });
  },
};
