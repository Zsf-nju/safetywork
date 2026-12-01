import { html, literal, t, locale, isChinese, setLanguage, translateShell } from './i18n.js';
import { openDB, read, write } from './db.js';
import { createPaperLibrary } from './library-view.js?v=5';
import { validateSchema } from './schema.js';
import { initQuickSearch } from './quick-search.js';
import { bindDeskMotion, measureTasks } from './desk-motion.js?v=5';

const $ = (s, root = document) => root.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => crypto.randomUUID();
const today = () => localDate(new Date());
function localDate(d) { return html`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
const date = d => d ? new Date(d+'T12:00:00').toLocaleDateString(locale(),{month:'short',day:'numeric',year:'numeric'}) : t('Not set');
const stamp = d => new Date(d).toLocaleString(locale(),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const types = {papers:'Literature review',ideas:'Idea planning',bench:'Benchmark testing',algorithm:'Algorithm design',experiments:'Experiment validation',writing:'Final writing',custom:'Custom plan'};
const descriptions = {papers:'Build a reading collection. Keep the evidence, questions, and discoveries together.',ideas:'Connect hypotheses, methods, and questions on a visual thinking board.',bench:'Track evaluation datasets, baselines, reproducibility checks, and benchmark runs.',algorithm:'Keep a versioned notebook of code flow, pseudocode, and design decisions.',experiments:'Make your own experiment table. Record settings, outcomes, and what changed.',writing:'Link your manuscript, track writing steps, and record revision decisions.',custom:'Your own research step, with a flexible notebook and checklist.'};
const toolsLabel = {papers:'PAPER CARDS',ideas:'FLOW BOARD',bench:'EVALUATION LOG',algorithm:'VERSION NOTEBOOK',experiments:'EXPERIMENT TABLE',writing:'MANUSCRIPT',custom:'NOTES & CHECKLIST'};
let db, state, current, stage, tab = 'stage', search = '', filter = 'all', calendarMonth = new Date(new Date().getFullYear(),new Date().getMonth(),1), selectedNode=null;
let transientUrls = [], toastTimer;
let calendarView = 'grid';
const empty = (title, text, button='') => html`<div class="empty"><div class="empty-icon">↗</div><h3>${t(title)}</h3><p>${t(text)}</p>${button}</div>`;
const btn = (action, text, id='', cls='') => html`<button type="button" class="${cls}" data-action="${action}" ${id?html`data-id="${esc(id)}"`:''}>${t(text)}</button>`;
const tag = (s,cls='') => html`<span class="tag ${cls}">${esc(t(s))}</span>`;
const progress = p => p.stages.length ? Math.round(p.stages.filter(s=>s.status==='done').length/p.stages.length*100) : 0;
const eventLabel = e => e.stage ? stageLabel(e.stage) : e.project.title+' · '+t('project deadline');
const stageLabel = s => s.title === types[s.type] ? t(s.title) : s.title;
const defaultColumns=['Benchmark / dataset','Baseline / config','Metric','Result','Reproducibility notes','Experiment','Config / seed','Finding'];
const columnLabel = c => defaultColumns.includes(c)?t(c):c;
const pending = s => s.status !== 'done';
function notify(text) { text=t(text); $('#toast').textContent=text; $('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4000); }
async function save(pdfChanges=[]) {
  $('#storage-status').textContent=t('Saving to this browser…');
  try { await write(db,state,pdfChanges);$('#storage-status').textContent=t('Saved on this browser · ')+new Date().toLocaleTimeString(locale(),{hour:'2-digit',minute:'2-digit'}); }
  catch(e) { state=await read(db,'workspace','state') || {version:1,projects:[],papers:[],updates:[]}; current=state.projects.find(p=>p.id===current?.id);stage=current?.stages.find(s=>s.id===stage?.id);throw new Error('Could not save. Storage may be full. Export a backup before clearing any browser data.'); }
}
function log(projectId,title,body='',manual=false) { state.updates.unshift({id:uid(),projectId,title,body,manual,at:new Date().toISOString()}); }
const stageInit=(type,title=types[type],start='',due='')=>({id:uid(),type,title,start,due,status:'planned',goal:'',notes:'',nodes:[],edges:[],versions:[],checks:[],table:{columns:type==='bench'?['Benchmark / dataset','Baseline / config','Metric','Result','Reproducibility notes']:['Experiment','Config / seed','Metric','Result','Finding'],rows:[]},overleaf:''});
const linkProject = (p,s) => html`#project/${p.id}${s?'/'+s.id:''}`;
function route() {
  const previousProject = document.body.dataset.project;
  transientUrls.forEach(URL.revokeObjectURL);transientUrls=[];search='';filter='all';selectedNode=null;
  const [page,id,sid] = location.hash.slice(1).split('/');
  current=state.projects.find(p=>p.id===id);stage=current?.stages.find(s=>s.id===sid)||current?.stages[0];tab=sid==='updates'?'updates':'stage';
  document.body.dataset.project = current && page === 'project' ? current.id : '';
  if (page === 'project' && current && !current.archived) {
    try {
      const view = {projectId:current.id, stageId:tab === 'updates' ? 'updates' : stage?.id};
      localStorage.setItem('safetywork-last-view', JSON.stringify(view));
    } catch { /* Navigation also works when preferences are unavailable. */ }
  }
  const activePage = page === 'project' ? 'studio' : page || 'home';
  document.querySelectorAll('.bar nav a').forEach(link => {
    const active = link.hash === '#' + activePage;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  render();
  if (previousProject && previousProject === document.body.dataset.project) {
    $('.workspace')?.scrollIntoView({block:'start'});
  } else {
    window.scrollTo(0,0);
  }
}
function render() {
  translateShell();
  document.querySelectorAll('[data-i18n-aria]').forEach(node => {
    node.setAttribute('aria-label', t(node.dataset.i18nAria));
  });
  document.body.dataset.page=location.hash.split('/')[0].slice(1)||'home';
  const page = location.hash.split('/')[0].slice(1)||'home';
  $('#content').innerHTML = html`<div class="wrap">${page==='home'?home():page==='studio'?studio():page==='project'?project():page==='calendar'?calendar():page==='library'?library():empty('Page not found','Return to your workspace.',literal('<a class="btn primary" href="#studio">Open studio →</a>'))}</div>`;
  if(page==='project'&&stage?.type==='ideas') bindBoard();
  if (page === 'library') paperLibrary.bind();
  bindDeskMotion();
}
const deskText = (en, zh) => isChinese() ? zh : en;

function terrainFigure(compact = false) {
  const {total, done, stages, checks, compressed} = measureTasks(state.projects);
  const count = number => number.toLocaleString(locale());
  const title = deskText('Task terrain','任务地形');
  const units = compressed
    ? deskText('24 full peaks · extra tasks raise the summits', '24 座满峰 · 新增任务均摊至峰顶')
    : deskText('1 task per layer · 12 layers per peak', '1 项任务一层 · 12 层成峰');
  const sources = deskText(
    `Unarchived projects: ${count(stages)} milestones + ${count(checks)} checklist items`,
    `未归档项目：${count(stages)} 个阶段 + ${count(checks)} 个清单项`
  );
  const countLabel = deskText(total === 1 ? 'task' : 'tasks','项任务');
  return `<figure class="${compact ? 'folio-art' : 'specimen'} terrain-figure" data-terrain
      data-total="${total}" data-done="${done}" aria-label="${title}" title="${sources}">
    <figcaption class="terrain-caption">
      <span class="terrain-total"><b>${count(total)}</b> ${countLabel}</span>
      <span class="terrain-done">${deskText('Done','已完成')} ${count(done)}</span>
    </figcaption>
    <div class="terrain-map"><canvas aria-hidden="true"></canvas></div>
    <div class="terrain-key"><span>${units}</span><small>${sources}</small></div>
  </figure>`;
}

function motionToggle() {
  return html`<button type="button" class="motion-toggle" data-motion-toggle
    data-pause="${deskText('Pause animation','暂停动画')}" data-play="${deskText('Play animation','播放动画')}">
    <span aria-hidden="true"></span></button>`;
}

function resumeTarget() {
  const active = state.projects.filter(project => !project.archived);
  if (!active.length) return null;

  let last;
  try {
    last = JSON.parse(localStorage.getItem('safetywork-last-view') || 'null');
  } catch {}
  const projectMap = new Map(active.map(project => [project.id, project]));
  const saved = projectMap.get(last?.projectId);
  const recentUpdate = state.updates.find(update => projectMap.has(update.projectId));
  const project = saved || projectMap.get(recentUpdate?.projectId) || active[0];
  if (saved && last.stageId === 'updates') {
    return { project, url: '#project/' + project.id + '/updates', label: t('Project journal') };
  }
  const milestone = (saved && project.stages.find(item => item.id === last.stageId))
    || project.stages.find(item => item.status === 'in progress')
    || project.stages.find(pending)
    || project.stages[0];
  return { project, url: linkProject(project, milestone), label: milestone ? stageLabel(milestone) : t('Open project ↗') };
}

function homeDestinations(clock, project) {
  const active = state.projects.filter(item => !item.archived);
  const start = localDate(clock);
  const weekEnd = new Date(clock);
  weekEnd.setDate(weekEnd.getDate() + 6);
  const end = localDate(weekEnd);
  const deadlines = events().filter(item => !item.done && item.due >= start);
  const next = deadlines.reduce((first, item) => !first || item.due < first.due ? item : first, null);
  const dueCount = deadlines.filter(item => item.due <= end).length;
  const calendarDate = next ? new Date(next.due + 'T12:00:00') : clock;
  const reading = state.papers.find(paper => paper.status === 'Reading');
  const paper = reading || state.papers[0];
  const monthDay = calendarDate.toLocaleDateString(locale(), {month:'short', day:'numeric'});
  const tiles = [
    {
      page:'studio', title:t('Design studio'), count:active.length,
      metric:deskText(active.length === 1 ? 'active project' : 'active projects','进行中项目'),
      caption:project ? deskText('Current project','当前项目') : deskText('Get started','开始研究'),
      detail:project?.title || deskText('Plan your first milestone','规划第一个研究阶段'),
      art:'<i class="folder-back"></i><i class="folder-pages"></i><i class="folder-front"></i>'
    },
    {
      page:'calendar', title:t('Calendar'), count:dueCount,
      metric:deskText('due in 7 days','未来七天截止'),
      caption:next ? monthDay : deskText('Schedule','日程'),
      detail:next ? eventLabel(next) : deskText('No upcoming deadlines','暂无待截止事项'),
      art:html`<i class="calendar-leaf"><b>${calendarDate.toLocaleDateString(locale(), {month:'short'})}</b><em>${calendarDate.getDate()}</em></i>`
    },
    {
      page:'library', title:t('Paper library'), count:state.papers.length,
      metric:deskText(state.papers.length === 1 ? 'paper collected' : 'papers collected','已收录论文'),
      caption:reading ? deskText('Reading','在读') : paper ? deskText('Paper','馆藏') : deskText('Collection','文献收藏'),
      detail:paper?.title || deskText('Collect PDFs and reading notes','收录 PDF 和阅读笔记'),
      art:'<i class="book-spine"></i><i class="book-spine"></i><i class="book-spine"></i><i class="book-shelf"></i>'
    }
  ];
  return html`<nav class="desk-destinations instrument-tiles" aria-label="${deskText('Workspace tools','工作区工具')}">
    ${tiles.map(tile => html`<a href="#${tile.page}" class="desk-destination instrument-tile tile-${tile.page}">
      <div class="tile-heading"><strong>${tile.title}</strong><span class="tile-arrow" aria-hidden="true">↗</span></div>
      <div class="tile-body">
        <span class="tile-metric"><b>${tile.count.toLocaleString(locale())}</b><span>${tile.metric}</span></span>
        <span class="tile-object" aria-hidden="true">${tile.art}</span>
      </div>
      <div class="tile-footer"><b>${esc(tile.caption)}</b><span title="${esc(tile.detail)}">${esc(tile.detail)}</span></div>
    </a>`).join('')}
  </nav>`;
}

function home() {
  const target = resumeTarget();
  const project = target?.project;
  const clock = new Date();
  const coverTitle = project?.title || deskText('Mapping reliable agent behavior', '智能体可靠性研究');
  const coverLabel = project ? deskText('Continue working', '继续上次的工作') : deskText('Example notebook', '示例研究笔记');
  const open = target
    ? html`<a class="cover-link" href="${target.url}">${deskText('Resume project','继续研究')} <span aria-hidden="true">→</span></a>`
    : html`<button type="button" class="cover-link" data-action="demo">${deskText('Open example project','打开示例项目')} <span aria-hidden="true">→</span></button>`;
  return html`<section class="hero desk-home">
    <div class="home-intro">
      <time class="desk-date" datetime="${today()}">${clock.toLocaleDateString(locale(), {weekday:'long', month:'long', day:'numeric'})}</time>
      <h1>Safety research.<br><em>Workspace.</em></h1>
      <p>${deskText('Plan your next experiment, connect it to the evidence, and keep your research notes in one place.', '从一篇论文、一个假设，到下一轮实验，在这里整理你的 AI 安全研究。')}</p>
      <div class="actions">${btn('new-project', '＋ New project', '', 'primary large')}<a href="#studio" class="desk-text-link">${t('Design studio')} <span aria-hidden="true">→</span></a></div>
    </div>
    <aside class="notebook-scene motion-desk" data-desk-scene aria-label="${coverLabel}">
      <div class="folio-props" aria-hidden="true"><i class="ink-pencil"></i><i class="desk-clip"></i><i class="margin-paper"></i></div>
      <div class="volume">
      <div class="folio-sheets" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="folio-tabs" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="notebook-cover">
        ${terrainFigure(true)}
        <div class="cover-content">
          <span class="cover-kicker">${coverLabel}</span>
          <h2>${esc(coverTitle)}</h2>
          <p>${project ? esc(target.label) : deskText('6 milestones · Agent safety','6 个研究阶段 · 智能体安全')}</p>
          ${open}
        </div>
      </div>
      </div>
      ${motionToggle()}
    </aside>
  </section>
  ${homeDestinations(clock, project)}
  <div class="desk-backup home-storage">
    <span class="storage-device" aria-hidden="true"></span>
    <span>${deskText('Saved in this browser. Use a backup to move between devices.', '已保存至此浏览器。换设备时，可通过备份迁移。')}</span>
    ${btn('settings','Data & backup ↗','','desk-text-link')}
  </div>`;
}

function stats() {
  const active = state.projects.filter(project => !project.archived);
  const lastDay = new Date();
  lastDay.setDate(lastDay.getDate() + 6);
  const due = events().filter(event => !event.done && event.due >= today() && event.due <= localDate(lastDay));
  const completed = active.reduce((total, project) => total + project.stages.filter(item => !pending(item)).length, 0);
  const counts = [
    [t('Active projects'), active.length],
    [t('Completed milestones'), completed],
    [t('Papers collected'), state.papers.length],
    [t('Due in 7 days'), due.length]
  ];
  return html`<dl class="desk-metrics">${counts.map(([label, value]) =>
    html`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

function studio() {
  const active = state.projects.filter(project => !project.archived);
  const focus = resumeTarget();
  const upcoming = events().filter(item => !item.done).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 4);
  const ids = new Map(state.projects.map(project => [project.id, project]));
  const activity = state.updates.filter(update => ids.has(update.projectId)).slice(0, 3);
  const byType = active.flatMap(project => project.stages).reduce((groups, item) => {
    const group = groups.get(item.type) || {done:0, total:0};
    group.total++;
    if (!pending(item)) group.done++;
    groups.set(item.type, group);
    return groups;
  }, new Map());
  const workflow = Object.entries(types).filter(([key]) => byType.has(key));
  const workflowRow = ([key, name]) => {
    const group = byType.get(key);
    return html`<div class="workflow-row"><div><strong>${t(name)}</strong><div class="workflow-track" aria-hidden="true"><i style="width:${group.done / group.total * 100}%"></i></div></div><span class="workflow-count">${group.done} / ${group.total}</span></div>`;
  };
  return html`<header class="studio-masthead desk-mast">
    <h1>Design studio</h1>
    ${state.projects.length ? html`<div class="actions">${btn('demo','Explore an example','','desk-text-link')}${btn('new-project','＋ New project','','primary')}</div>` : ''}
  </header>
  <section class="research-board desk-focus ${state.projects.length ? '' : 'first-notebook'}" data-desk-scene>
    <div class="focus-main">
      <div class="focus-content">
        <span class="focus-label">${focus ? deskText('Current notebook','当前研究笔记') : deskText('Research overview','研究总览')}</span>
        <h2>${focus ? esc(focus.project.title) : deskText('Your first research notebook','第一本研究手册')}</h2>
        <p>${focus ? esc(focus.label) : deskText('Choose a question and plan the milestones for your first project.', '从一个研究问题开始，为文献、实验和写作设下里程碑。')}</p>
        ${focus ? html`<a class="focus-open" href="${focus.url}">${deskText('Continue working','继续研究')} <span aria-hidden="true">→</span></a>` : btn('new-project', '＋ New project', '', 'focus-open')}
      </div>
      ${terrainFigure()}
      ${motionToggle()}
    </div>
    ${focus ? html`<div class="focus-stats"><span>Research overview</span>${stats()}</div>` : ''}
  </section>
  ${!state.projects.length ? html`<section class="studio-start">
    <button class="start-example" type="button" data-action="demo">
      <span class="starter-illustration" aria-hidden="true"><i></i><i></i><i></i></span>
      <span><strong>${deskText('Explore a sample project','翻阅示例项目')}</strong><small>${deskText('Open the idea board, benchmark checklist and algorithm notebook.', '查看想法看板、基准评测清单和算法笔记。')}</small></span>
      <span aria-hidden="true">↗</span>
    </button>
    <button class="start-restore" type="button" data-action="settings">
      <span class="backup-illustration" aria-hidden="true"><i>↓</i></span>
      <span><strong>${deskText('Restore a workspace','恢复工作区')}</strong><small>${deskText('Bring back the projects and PDFs in a safetywork backup.', '从 safetywork 备份中恢复项目与 PDF。')}</small></span>
      <span aria-hidden="true">↗</span>
    </button>
  </section>` : ''}
  <div class="desk-columns" ${!state.projects.length ? 'hidden' : ''}>
    <section class="project-archive">
      <div class="archive-heading"><h2>Project archive</h2></div>
      <div class="toolbar">
        <input class="search" id="project-search" type="search" value="${esc(search)}" placeholder="Search projects, goals, directions…" aria-label="Search projects">
        <select id="project-filter" aria-label="Project status">
          <option value="all" ${filter==='all'?'selected':''}>Active projects</option>
          <option value="archived" ${filter==='archived'?'selected':''}>Archived projects</option>
          <option value="everything" ${filter==='everything'?'selected':''}>All projects</option>
        </select>
      </div>
      <div class="project-grid" id="project-results">${projectCards()}</div>
      ${activity.length ? html`<section class="recent-records desk-activity">
        <div class="panel-title"><h2>Recent activity</h2></div>
        ${activity.map(update => html`<a class="record-preview" href="#project/${update.projectId}/updates">
          <strong>${esc(update.manual ? update.title : t(update.title))}</strong>
          <small>${esc(ids.get(update.projectId).title)}</small><time>${stamp(update.at)}</time>
        </a>`).join('')}
      </section>` : ''}
    </section>
    <div class="desk-side">
      <section class="deadline-panel desk-deadlines">
        <div class="panel-title"><h2>Deadlines</h2><a class="desk-calendar-link" href="#calendar">${t('Calendar')} <span aria-hidden="true">↗</span></a></div>
        ${upcoming.map(item => html`<a class="deadline-row ${item.due < today() ? 'late' : ''}" href="${linkProject(item.project,item.stage)}">
          <div><strong>${esc(item.stage ? stageLabel(item.stage) : t('project deadline'))}</strong><small>${esc(item.project.title)}</small></div>
          <time datetime="${item.due}">${item.due < today() ? deskText('Overdue','已逾期')+' · ' : ''}${date(item.due)}</time>
        </a>`).join('') || html`<p class="desk-empty-caption">${deskText('Upcoming project and milestone dates appear here.', '设置截止日期后，可在这里查看项目与阶段安排。')}</p>`}
      </section>
      <aside class="studio-index">
        <div class="panel-title"><h2>Stage progress</h2>${workflow.length ? html`<small>${deskText('Done / total','完成 / 总数')}</small>` : ''}</div>
        ${workflow.slice(0,3).map(workflowRow).join('') || html`<p class="desk-empty-caption">${deskText('Create a milestone to start tracking progress.', '在项目中添加里程碑，即可追踪阶段进度。')}</p>`}
        ${workflow.length > 3 ? html`<details class="desk-more-stages"><summary>${deskText('More stages', '其他阶段')} (${workflow.length - 3})</summary>${workflow.slice(3).map(workflowRow).join('')}</details>` : ''}
      </aside>
    </div>
  </div>`;
}

function projectCards() {
  const query = search.trim().toLocaleLowerCase(locale());
  const list = state.projects.filter(project => {
    const matchesFilter = filter === 'everything' || (filter === 'archived' ? project.archived : !project.archived);
    return matchesFilter && [project.title, project.goal, project.direction].some(value => value.toLocaleLowerCase(locale()).includes(query));
  });
  if (!list.length) {
    let heading = t('No projects yet');
    let detail = deskText('Set a research question, then choose the milestones you want to track.', '写下研究问题，选择需要追踪的阶段。');
    let action = btn('new-project','＋ Create a project','','primary');
    if (state.projects.length) {
      heading = query ? deskText('No matching projects', '没有匹配的项目') : deskText('No projects in this view', '此视图暂无项目');
      detail = deskText('Try a different search or choose another project status.', '试试其他关键词，或切换项目状态。');
      action = '';
    }
    return html`<div class="desk-project-empty"><span class="desk-icon icon-folder" aria-hidden="true"><i></i></span><h3>${heading}</h3><p>${detail}</p>${action}</div>`;
  }
  return list.map(project => {
    const next = project.stages.filter(item => item.due && pending(item)).sort((a,b) => a.due.localeCompare(b.due))[0];
    const done = project.stages.filter(item => !pending(item)).length;
    const finished = project.stages.length > 0 && done === project.stages.length;
    const overdue = !finished && project.due && project.due < today();
    const status = project.archived ? 'ARCHIVED' : finished ? 'Completed' : overdue ? 'PAST DEADLINE' : 'IN PROGRESS';
    return html`<article class="project-card desk-project">
      <div class="desk-project-tags"><span class="project-direction">${esc(project.direction || t('Research'))}</span><div>${project.demo ? tag('EXAMPLE') : ''} ${tag(status, overdue && !project.archived ? 'orange' : 'green')}</div></div>
      <h3><a href="${linkProject(project)}">${esc(project.title)}</a></h3>
      ${project.goal ? html`<p>${esc(project.goal)}</p>` : ''}
      <div class="desk-project-foot">
        <div class="desk-project-progress"><span class="stage-segments" aria-hidden="true">${project.stages.map(item => html`<span class="${item.status==='done' ? 'complete' : item.status==='in progress' ? 'running' : item.status==='blocked' ? 'blocked' : ''}" title="${esc(stageLabel(item))} · ${t(item.status)}"></span>`).join('')}</span><small>${done} / ${project.stages.length} ${t('milestones')}</small></div>
        ${next ? html`<a class="desk-next" href="${linkProject(project,next)}"><span>${deskText('Next milestone', '下个里程碑')}</span><strong>${esc(stageLabel(next))} <span aria-hidden="true">→</span></strong><time>${date(next.due)}</time></a>` : html`<a class="desk-text-link" href="${linkProject(project)}">Open project ↗</a>`}
      </div>
    </article>`;
  }).join('');
}
function mobileRoadmap(project) {
  const options = project.stages.map(item => html`<option value="${linkProject(project,item)}"
    ${tab === 'stage' && stage?.id === item.id ? 'selected' : ''}>${esc(stageLabel(item))}</option>`);
  if (!options.length && tab !== 'updates') options.push(html`<option disabled selected>No milestones yet</option>`);
  options.push(html`<option value="#project/${project.id}/updates" ${tab === 'updates' ? 'selected' : ''}>Update journal</option>`);
  return html`<div class="mobile-roadmap"><label><span>Project milestones</span>
    <select id="stage-picker">${options.join('')}</select></label>
    </div>`;
}
document.addEventListener('change', event => {
  if (event.target.id === 'stage-picker') location.hash = event.target.value;
});
function project() {
  if (!current) return empty('Project not found', 'This project may have been removed.', literal('<a class="btn" href="#studio">Back to studio</a>'));
  const p = current;
  const completion = progress(p);
  const completedStages = p.stages.filter(item => item.status === 'done').length;
  const stageCounts = {'planned': 0, 'in progress': 0, 'done': 0, 'blocked': 0};
  for (const milestone of p.stages) stageCounts[milestone.status] += 1;
  const presentStates = Object.entries(stageCounts).filter(([, count]) => count > 0);
  const mix = presentStates.map(([status, count]) =>
    html`<i data-state="${status}" style="flex-grow:${count}"></i>`).join('');
  const key = presentStates.map(([status, count]) =>
    html`<span data-state="${status}">${t(status)} <b>${count}</b></span>`).join('');
  const updateCount = state.updates.filter(update => update.projectId === p.id).length;
  const roadmap = p.stages.map((item, index) => {
    const active = tab === 'stage' && item.id === stage?.id;
    const ordinal = item.status === 'done' ? '✓' : String(index + 1).padStart(2, '0');
    return html`<a class="stage-link ${active ? 'active' : ''}" data-state="${esc(item.status)}" data-stage-kind="${esc(item.type)}"
        aria-current="${active ? 'step' : 'false'}" href="${linkProject(p,item)}">
      <div class="row"><span class="stage-num" aria-hidden="true">${ordinal}</span>${esc(stageLabel(item))}</div>
      <small>${item.due ? date(item.due) : t('Set a sub-deadline')} · ${t(item.status)}</small>
    </a>`;
  }).join('');
  const stageSummary = p.stages.length
    ? html`${completedStages} of ${p.stages.length} milestones complete`
    : t('No milestones yet');
  return html`<div class="breadcrumbs"><a href="#studio"><span aria-hidden="true">← </span>Design studio</a></div>
    <div class="project-summary project-folio">
      <div class="project-intro">
        <div class="row project-subject"><span class="project-subject-name">${esc(p.direction || t('Research'))}</span>
          ${p.demo ? tag('EXAMPLE') : ''}${p.archived ? tag('ARCHIVED') : ''}</div>
        <h1>${esc(p.title)}</h1>${p.goal ? html`<p>${esc(p.goal)}</p>` : ''}
        <div class="actions">${btn('edit-project','Edit project')}${btn('archive',p.archived?'Unarchive':'Archive')}${btn('delete-project','Delete project','','text-btn attention')}</div>
      </div>
      <aside class="project-dates">
        <div class="folio-progress">
          <div class="folio-dial" aria-hidden="true" style="--completion:${completion}%"><b>${completion}<small>%</small></b></div>
          <div><strong>${isChinese() ? '项目进度' : 'Project progress'}</strong>
          <span>${stageSummary}<span class="qs-sr-only"> · ${completion}%</span></span></div>
        </div>
        ${p.stages.length ? html`<div class="folio-distribution"><div class="folio-status-meter" aria-hidden="true">${mix}</div><div class="folio-status-labels">${key}</div></div>` : ''}
        <div class="folio-date"><span class="small-label">START DATE</span><strong>${date(p.start)}</strong></div>
        <div class="folio-date"><span class="small-label">EXPECTED DEADLINE</span><strong>${date(p.due)}</strong></div>
      </aside>
    </div>
    <div class="workspace project-workspace"><aside>${mobileRoadmap(p)}
      <div class="eyebrow roadmap-caption">PROJECT ROADMAP</div>
      <nav class="stage-nav" aria-label="Project milestones">${roadmap}
        <a class="stage-link stage-journal ${tab==='updates' ? 'active' : ''}" aria-current="${tab==='updates' ? 'page' : 'false'}" href="#project/${p.id}/updates">
          <div class="row"><span class="stage-num" aria-hidden="true">↺</span>Update journal</div><small>${updateCount} entries</small>
        </a></nav>${p.stages.length || tab === 'updates' ? btn('new-stage','＋ Add milestone','','roadmap-add') : ''}
      </aside><section class="tool-panel" tabindex="-1">${tab === 'updates' ? journal() : stage ? stageTool() : empty('No milestones yet','Add a milestone and choose a tool to get started.',btn('new-stage','＋ Add milestone','','primary'))}</section>
    </div>`;
}
function stageTool() {
  const s = stage;
  const tools = {papers:paperTool, ideas:ideaTool, algorithm:algorithmTool, experiments:tableTool, bench:benchTool, writing:writingTool, custom:customTool};
  const statusOptions = ['planned','in progress','done','blocked'].map(value =>
    html`<option value="${value}" ${s.status===value ? 'selected' : ''}>${t(value)}</option>`
  ).join('');
  return html`<div class="tool-header stage-tool-header" data-stage-kind="${esc(s.type)}">
    <div class="stage-name"><div class="eyebrow">${t(toolsLabel[s.type])}</div>
      <h2>${esc(stageLabel(s))}</h2><p>${esc(s.goal || t(descriptions[s.type]))}</p>
    </div>
    <div class="actions">${btn('edit-stage','Edit plan')}${btn('delete-stage','Remove','','text-btn attention')}</div>
    <div class="stage-meta"><span class="stage-schedule">${date(s.start)} <span aria-hidden="true">→</span> ${date(s.due)}</span>
      <label class="stage-status-label" data-state="${esc(s.status)}">Status <select id="stage-status" aria-label="Milestone status">${statusOptions}</select></label>
    </div></div>
    <div class="stage-tool-body" data-tool="${esc(s.type)}">${(tools[s.type] || customTool)()}</div>`;
}
function paperTool(){return html`<div class="toolbar"><p class="chart-free">PDFs are also collected in the central <a href="#library"><u>paper library ↗</u></a>.</p>${btn('new-paper','＋ Add paper','','primary')}</div><div class="paper-grid">${paperCards(state.papers.filter(p=>p.projectId===current.id&&p.stageId===stage.id))}</div>`;}
function paperCards(list){return list.length?list.map(p=>html`<article class="paper-card"><div class="row between"><div class="paper-symbol">PDF</div>${tag(t(p.status||'To read'),p.status==='Read'?'green':'')}</div><h3>${esc(p.title)}</h3><span class="paper-authors muted">${esc(p.authors||'Author not specified')}${p.year?' · '+esc(p.year):''}</span><p style="margin-top:8px;margin-bottom:0"><span class="project-chip">↳ ${esc(state.projects.find(x=>x.id===p.projectId)?.title||'Unassigned')}</span></p>${p.feelings?html`<div class="reading"><span class="small-label">READING REFLECTION</span><p>${esc(p.feelings)}</p></div>`:''}${p.findings?html`<div class="reading"><span class="small-label">FINDINGS & QUESTIONS</span><p>${esc(p.findings)}</p></div>`:''}<div class="actions">${p.hasPdf?btn('open-pdf','Read PDF ↗',p.id):literal('<span class="muted" style="font-size:12px">No PDF attached</span>')}${btn('edit-paper','Edit notes',p.id)}${btn('delete-paper','Remove',p.id,'text-btn attention')}</div></article>`).join(''):empty('No papers yet','Upload your first PDF and capture how you read it: the useful parts, the doubts, and the ideas it opens up.');}
function ideaTool(){return html`<div class="actions">${btn('new-node','＋ Add node','','primary')}${btn('edit-node','Edit selected')}${btn('connect','Connect nodes')}${btn('delete-node','Remove node','','text-btn attention')}${btn('export-board','Export SVG ↗')}</div><div class="board-help">Drag a card to move it. Click to select; use Edit selected for text or precise X/Y placement. Connect any two cards.</div><div class="board-scroll"><div class="board" id="idea-board"><svg viewBox="0 0 1050 620" aria-hidden="true"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10" fill="#6f8a5e"/></marker></defs>${edgesSVG()}</svg>${stage.nodes.map(n=>html`<button class="board-node" data-node="${n.id}" style="left:${n.x}px;top:${n.y}px" aria-label="Select ${esc(n.title)}"><span class="node-handle">${esc(t(n.kind||'IDEA'))} / ↔</span><strong>${esc(n.title)}</strong><span class="node-detail">${esc(n.detail)}</span></button>`).join('')}</div></div>${stage.nodes.length?'':literal('<p class="chart-free">An open canvas. Add a question, a hypothesis, a method, or an evaluation step.</p>')}<div class="connections">${stage.edges.map(e=>html`<span class="connection">${esc(stage.nodes.find(n=>n.id===e.from)?.title)} → ${esc(stage.nodes.find(n=>n.id===e.to)?.title)} ${btn('delete-edge','×',e.id)}</span>`).join('')}</div>`;}
function edgesSVG(){return stage.edges.map(e=>{const a=stage.nodes.find(n=>n.id===e.from),b=stage.nodes.find(n=>n.id===e.to);if(!a||!b)return '';return html`<path d="M${a.x+93} ${a.y+50} L${b.x+93} ${b.y+20}" fill="none" stroke="#6f8a5e" stroke-width="2" marker-end="url(#arrow)"/>`;}).join('');}
function algorithmTool(){const v=stage.versions.find(v=>v.id===stage.activeVersion)||stage.versions.at(-1);return html`<div class="toolbar"><p class="chart-free">A new version copies the current notebook. Earlier versions stay available.</p>${btn('new-version','＋ New version','','primary')}</div>${v?html`<div class="version-layout"><aside class="version-list">${stage.versions.map(x=>html`<button data-action="select-version" data-id="${x.id}" class="${x.id===v.id?'active':''}">${esc(x.name)}<small>${stamp(x.at)}</small></button>`).join('')}</aside><form class="notebook" id="version-form"><label>Version name<input name="name" value="${esc(v.name)}" required maxlength="100"></label><label>Code flow / pseudocode<textarea name="code" class="code" spellcheck="false">${esc(v.code)}</textarea></label><label>Reasoning, assumptions & changes<textarea name="notes">${esc(v.notes)}</textarea></label><div class="actions"><button class="primary" type="submit">Save notebook</button>${btn('download-code','Download .txt ↗',v.id)}${btn('delete-version','Delete version',v.id,'text-btn attention')}</div></form></div>`:empty('No algorithm versions','Create v1 to capture the algorithm, pseudocode, assumptions, and implementation decisions.',btn('new-version','Create v1','','primary'))}`;}
function tableTool(){const t=stage.table;return html`<div class="toolbar"><div class="actions">${btn('add-row','＋ Add experiment','','primary')}${btn('add-column','＋ Add column')}${btn('export-csv','Export CSV ↗')}</div><span class="chart-free">${t.rows.length} runs · edits save on leaving a cell</span></div><div class="table-scroll"><table><thead><tr>${t.columns.map((c,i)=>html`<th>${esc(columnLabel(c))} ${btn('edit-column','✎',String(i))} ${btn('delete-column','×',String(i))}</th>`).join('')}<th>Actions</th></tr></thead><tbody>${t.rows.map(r=>html`<tr>${t.columns.map((c,i)=>html`<td><input data-row="${r.id}" data-col="${i}" aria-label="${esc(c)} for experiment ${esc(r.id)}" value="${esc(r.cells[i]||'')}" placeholder="—"></td>`).join('')}<td>${btn('delete-row','Remove',r.id,'text-btn attention')}</td></tr>`).join('')}</tbody></table></div>${!t.rows.length?literal('<div class="empty" style="margin-top:15px"><h3>No experiment runs</h3><p>Add a run. Customize columns for your metric, dataset, seed, hardware, or observation.</p></div>'):''}<p class="table-note">Tip: log seeds, model versions, and negative results to make each run reproducible.</p>`;}
function checklist(){return html`<div class="toolbar"><h3 style="margin:0">Checklist</h3>${btn('add-check','＋ Add item')}</div>${stage.checks.map(c=>html`<label class="check-row ${c.done?'done':''}"><input type="checkbox" data-check="${c.id}" ${c.done?'checked':''}><span>${esc(c.text)}</span>${btn('delete-check','×',c.id,'text-btn')}</label>`).join('')||literal('<p class="chart-free">No checklist items yet. Add your next concrete step.</p>')}`;}
function benchTool(){return html`${checklist()}<div class="section-top"><h3>Evaluation runs</h3><span class="eyebrow">BASELINES · METRICS · EVIDENCE</span></div>${tableTool()}`;}
function writingTool(){const url=safeURL(stage.overleaf);return html`<div class="writing-card"><div class="eyebrow">YOUR MANUSCRIPT</div><h3 style="margin-top:16px">Overleaf manuscript</h3><p>Keep your Overleaf project a click away. Track each revision below.</p><div class="actions">${url?html`<a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open in Overleaf ↗</a>`:''}${btn('set-overleaf',url?'Edit Overleaf link':'＋ Add Overleaf link')}</div>${url?html`<p style="font-size:10px;margin-top:12px;overflow-wrap:anywhere">${esc(url)}</p>`:''}</div>${checklist()}<form class="notebook" id="notes-form"><label>Writing & revision notes<textarea name="notes" placeholder="What changed in this draft? What still needs work?">${esc(stage.notes)}</textarea></label><button class="primary">Save revision notes</button></form>`;}
function customTool(){return html`${checklist()}<form class="notebook" id="notes-form"><label>Research notebook<textarea name="notes" style="min-height:230px" placeholder="Plans, observations, next steps…">${esc(stage.notes)}</textarea></label><button class="primary">Save notes</button></form>`;}
function journal(){const list=state.updates.filter(u=>u.projectId===current.id);return html`<div class="tool-header"><div><div class="eyebrow">RECORDS</div><h2>Project journal</h2><p>A useful trail of decisions, discoveries, blockers, and next steps.</p></div>${btn('new-update','＋ Write update','','primary')}</div><ol class="journal">${list.map(u=>html`<li><div><time>${stamp(u.at)}</time><br>${tag(u.manual?'REFLECTION':'ACTIVITY')}</div><div><div class="row between"><h3>${esc(u.manual?u.title:t(u.title))}</h3>${u.manual?html`<div class="actions">${btn('edit-update','Edit',u.id,'text-btn')}${btn('delete-update','×',u.id,'text-btn')}</div>`:''}</div><p>${esc(u.body)}</p></div></li>`).join('')||literal('<p>No entries yet.</p>')}</ol>`;}
function events(){return state.projects.filter(p=>!p.archived).flatMap(p=>[...(p.due?[{id:p.id,project:p,title:p.title+' · project deadline',due:p.due,done:progress(p)===100}]:[]),...p.stages.filter(s=>s.due).map(s=>({id:s.id,project:p,stage:s,title:s.title,due:s.due,done:s.status==='done'}))]);}
function calendar() {
  const year = calendarMonth.getFullYear(), month = calendarMonth.getMonth();
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const weeks = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7);
  const monthKey = localDate(calendarMonth).slice(0, 7);
  const monthName = calendarMonth.toLocaleDateString(locale(), {month:'long', year:'numeric'});
  const scheduled = events().filter(e => filter === 'all' || e.project.id === filter);
  const byDate = new Map();
  for (const event of scheduled) {
    if (!byDate.has(event.due)) byDate.set(event.due, []);
    byDate.get(event.due).push(event);
  }
  const currentMonth = scheduled.filter(e => e.due.startsWith(monthKey)).sort((a,b) => a.due.localeCompare(b.due));
  const thisDay = today();
  const cell = (_, index) => {
    const day = new Date(year, month, 1 - offset + index);
    const key = localDate(day), items = byDate.get(key) || [], first = items[0];
    return html`<div data-load="${Math.min(items.length,3)}" class="day ${day.getMonth() !== month ? 'outside' : ''} ${key === thisDay ? 'today' : ''}">
      <button class="day-number" data-action="day-details" data-id="${key}" aria-label="${date(key)}" ${key === thisDay ? 'aria-current="date"' : ''}>${day.getDate()}</button>
      ${first ? html`<a class="event ${first.done ? 'completed' : first.due < thisDay ? 'overdue' : ''}" href="${linkProject(first.project, first.stage)}" title="${esc(first.project.title)} · ${esc(eventLabel(first))}">${first.done ? '✓ ' : ''}${esc(eventLabel(first))}</a>` : ''}
      ${items.length > 1 ? html`<button class="more-events" data-action="day-details" data-id="${key}">+${items.length - 1} ${t('More deadlines')}</button>` : ''}
    </div>`;
  };
  const agendaItem = event => {
    const day = new Date(event.due + 'T12:00:00');
    return html`<a class="agenda-item schedule-entry" href="${linkProject(event.project, event.stage)}">
      <time datetime="${event.due}" aria-label="${date(event.due)}"><b>${day.getDate()}</b><span>${day.toLocaleDateString(locale(), {weekday:'short'})}</span></time>
      <div><h3>${esc(eventLabel(event))}</h3><p>${esc(event.project.title)}</p>
      ${event.done ? tag('Completed','green') : event.due < thisDay ? tag('PAST DEADLINE','orange') : ''}</div></a>`;
  };
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const loads = Array.from({length:daysInMonth}, (_, i) =>
    byDate.get(monthKey + '-' + String(i+1).padStart(2,'0'))?.length || 0);
  const busiest = Math.max(1, ...loads);
  const spread = loads.filter(Boolean).length;
  const summary = deskText(
    currentMonth.length + (currentMonth.length === 1 ? ' deadline' : ' deadlines') +
      ' across ' + spread + (spread === 1 ? ' day' : ' days'),
    currentMonth.length + ' 项截止，分布在 ' + spread + ' 天'
  );
  const profile = html`<div class="agenda-profile">
    <span>${summary}</span>
    <div class="month-profile" aria-hidden="true">${loads.map((count,i) =>
      html`<i data-mark="${count ? 'on' : 'off'}" style="--height:${count/busiest}" title="${i+1} · ${count}"></i>`).join('')}</div>
    <div class="profile-scale" aria-hidden="true"><span>1</span><span>${daysInMonth}</span></div>
  </div>`;
  function emptyAgenda() {
    const months = [...new Set(scheduled.map(event => event.due.slice(0,7)))].sort();
    const target = months.find(value => value > monthKey) || months.at(-1);
    const targetName = target && new Date(target+'-01T12:00:00').toLocaleDateString(locale(), {month:'long',year:'numeric'});
    let action = target
      ? btn('scheduled-month',deskText('View '+targetName,'查看'+targetName)+' →',target)
      : html`<a href="#studio">${t('Design studio')} →</a>`;
    if (!state.projects.length) action = btn('new-project','＋ New project');
    return html`<div class="agenda-empty"><p>No deadlines this month.</p>${action}</div>`;
  }
  return html`<div class="head-row calendar-heading"><div class="calendar-name"><span class="date-stamp" aria-hidden="true"><b>${calendarMonth.toLocaleDateString(locale(),{month:'short'})}</b><i>${String(month+1).padStart(2,'0')}</i></span><h1>Research calendar</h1></div>${btn('export-ics','Export calendar .ics ↗')}</div>
    <div class="calendar-layout" data-view="${calendarView}"><section class="month-panel">
    <div class="toolbar"><div class="row">
      <button data-action="month-prev" aria-label="Previous month">←</button>
      <h2><button class="month-jump" data-action="month-jump" title="Jump to month">${monthName}</button></h2>
      <button data-action="month-next" aria-label="Next month">→</button>${btn('month-today','Today')}
    </div><div class="calendar-choices"><select id="calendar-filter" aria-label="Filter calendar by project"><option value="all">All active projects</option>
    ${state.projects.filter(p => !p.archived).map(p => html`<option value="${p.id}" ${p.id === filter ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}</select>
    <div class="calendar-switch" role="group" aria-label="Calendar view">
      <button data-action="calendar-view" data-id="grid" aria-pressed="${calendarView==='grid'}">Month grid</button>
      <button data-action="calendar-view" data-id="list" aria-pressed="${calendarView==='list'}">List</button>
    </div></div></div>
    <div class="calendar-grid" style="--weeks:${weeks}">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => html`<div class="weekday">${t(d)}</div>`).join('')}
    ${Array.from({length:weeks * 7}, cell).join('')}</div></section>
    <aside class="calendar-agenda"><div class="panel-title"><h2>Month agenda</h2></div>${currentMonth.length ? profile : ''}<div class="agenda">
      ${currentMonth.map(agendaItem).join('') || emptyAgenda()}
    </div></aside></div>`;
}
function jumpToMonth() {
  dialog('Jump to month', html`<div class="form-grid">${field('Month','month',localDate(calendarMonth).slice(0,7),'month','required min="1000-01" max="9999-12"')}</div>`, fields => {
    const selected = fields.get('month');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(selected)) throw new Error(t('Choose a valid month.'));
    calendarMonth = new Date(selected + '-01T12:00:00');
  }, 'Go to month');
}
document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault();
  document.querySelector('#content').focus();
});
document.addEventListener('keydown', event => {
  const button = event.target.closest?.('.calendar-grid .day-number');
  if (!button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const steps = {ArrowDown:7, ArrowUp:-7, ArrowLeft:-1, ArrowRight:1};
  if (!Object.hasOwn(steps, event.key)) return;
  event.preventDefault();
  const day = new Date(button.dataset.id + 'T12:00:00');
  day.setDate(day.getDate() + steps[event.key]);
  if (calendarMonth.getMonth() !== day.getMonth() || calendarMonth.getFullYear() !== day.getFullYear()) {
    calendarMonth = new Date(day.getFullYear(), day.getMonth(), 1);
    render();
  }
  document.querySelector('.day-number[data-id="' + localDate(day) + '"]')?.focus();
});
const paperLibrary = createPaperLibrary({ getState: () => state, esc, btn });
function library() { return paperLibrary.render(); }
function safeURL(s){try{const u=new URL(s);return /^https?:$/.test(u.protocol)?u.href:'';}catch{return '';}}

// Dialogs use native validation and keep the user's focus inside the active editor.
function dialog(title,body,onSubmit=null,label='Save'){const el=$('#modal');$('#modal-content').innerHTML=html`<div class="modal-head"><h2 id="modal-heading">${t(title)}</h2><button type="button" data-action="close-modal" aria-label="Close dialog">×</button></div><div class="modal-body">${onSubmit?literal('<form id="dialog-form">'):''}${body}${onSubmit?html`<div class="form-error" role="alert"></div><div class="modal-actions"><button type="button" data-action="close-modal">Cancel</button><button type="submit" class="primary">${t(label)}</button></div></form>`:''}</div>`;if(!el.open)el.showModal();if(onSubmit)$('#dialog-form').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget;if(!form.reportValidity())return;const submit=$('[type=submit]',form);submit.disabled=true;try{await onSubmit(new FormData(form),form);el.close();render();}catch(err){$('.form-error',form).textContent=t(err.message);}finally{submit.disabled=false;}});}
const field=(label,name,value='',type='text',extra='')=>html`<label>${t(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const area=(label,name,value='',extra='')=>html`<label class="full">${t(label)}<textarea name="${name}" ${extra}>${esc(value)}</textarea></label>`;
function confirmAction(title,text,callback){dialog(title,html`<p>${text}</p>`,callback,'Confirm');}
function validateDates(start,due,p=null){if(start&&due&&due<start)throw new Error('Deadline must be on or after the start date.');if(p&&((start&&p.start&&start<p.start)||(due&&p.due&&due>p.due)))throw new Error('Milestone dates must fit within the project start and deadline.');}
function projectDialog(edit=false){const p=edit?current:null;dialog(edit?'Edit project':'New project',html`<p>Give the work a direction. You can refine every milestone later.</p><div class="form-grid">${field('Project title *','title',p?.title||'','text','required maxlength="160"')}${field('Research direction','direction',p?.direction||'AI Safety')}${field('Start date *','start',p?.start||today(),'date','required')}${field('Expected deadline *','due',p?.due||'','date','required')}${area('Research goal / question *','goal',p?.goal||'','required')}${!p?html`<div class="full"><span class="small-label">START WITH A WORKFLOW</span>${Object.entries(types).filter(([k])=>k!=='custom').map(([k,v])=>html`<label class="checkbox"><input name="types" type="checkbox" value="${k}" checked>${t(v)}</label>`).join('')}<small>Use the default stages or uncheck any. Add custom milestones anytime.</small></div>`:''}</div>`,async f=>{validateDates(f.get('start'),f.get('due'));if(p&&p.stages.some(s=>(s.start&&s.start<f.get('start'))||(s.due&&s.due>f.get('due'))))throw new Error('Adjust milestone dates first: existing milestones fall outside these new project dates.');const values={title:f.get('title').trim(),direction:f.get('direction').trim(),start:f.get('start'),due:f.get('due'),goal:f.get('goal').trim()};if(!values.title||!values.goal)throw new Error('Please enter a title and research goal.');if(p){Object.assign(p,values);log(p.id,'Project plan updated');}else{const id=uid(),stages=f.getAll('types').map((t,i,all)=>{const a=new Date(values.start+'T12:00:00'),b=new Date(values.due+'T12:00:00'),days=Math.round((b-a)/86400000);return stageInit(t,types[t],localDate(new Date(+a+Math.floor(i*days/all.length)*86400000)),localDate(new Date(+a+Math.floor((i+1)*days/all.length)*86400000)));});const obj={id,...values,createdAt:new Date().toISOString(),archived:false,stages};state.projects.unshift(obj);log(id,'Project created',values.goal);current=obj;location.hash=linkProject(obj);}await save();notify(p?'Project updated':'Your workspace is ready');},edit?'Save project':'Create project ↗');}
function stageDialog(edit=false){const s=edit?stage:null;dialog(edit?'Edit milestone':'New milestone',html`<div class="form-grid">${field('Milestone title *','title',s?.title||'','text','required')}<label>Tool / stage type<select name="type" ${s?'disabled':''}>${Object.entries(types).map(([k,v])=>html`<option value="${k}" ${s?.type===k?'selected':''}>${t(v)}</option>`).join('')}</select></label>${field('Start date','start',s?.start||current.start,'date')}${field('Sub-deadline','due',s?.due||current.due,'date')}${area('Goal, deliverables & time arrangement','goal',s?.goal||'')}</div>`,async f=>{validateDates(f.get('start'),f.get('due'),current);const title=f.get('title').trim();if(!title)throw new Error('Enter a milestone title.');const x=s||stageInit(f.get('type'),title);Object.assign(x,{title,start:f.get('start'),due:f.get('due'),goal:f.get('goal')});if(!s)current.stages.push(x);log(current.id,s?'Milestone updated':'Milestone added',title);await save();location.hash=linkProject(current,x);});}
function paperDialog(id=null,fromLibrary=false){const p=state.papers.find(p=>p.id===id);if(!state.projects.length){notify('Create a project before adding papers.');return;}const collection = fromLibrary && state.projects.find(project => project.id === $('#library-filter')?.value);
  const pid=p?.projectId||collection?.id||current?.id||state.projects[0].id;dialog(p?'Paper notes':'Add paper',html`<p>Upload a PDF, then keep your own reflections and findings alongside it.</p><div class="form-grid">${field('Paper title *','title',p?.title||'','text','required')}${field('Authors','authors',p?.authors||'')}${field('Year','year',p?.year||'','number','min="1900" max="2200"')}<label>Reading status<select name="status">${['To read','Reading','Read'].map(v=>html`<option value="${v}" ${p?.status===v?'selected':''}>${t(v)}</option>`).join('')}</select></label><label>Project<select name="projectId" id="paper-project">${state.projects.map(x=>html`<option value="${x.id}" ${x.id===pid?'selected':''}>${esc(x.title)}</option>`).join('')}</select></label><label>Literature milestone<select name="stageId" id="paper-stage"></select></label><label class="full">PDF ${p?.hasPdf?t('(leave blank to keep existing)'):'*'}<input type="file" name="pdf" accept="application/pdf,.pdf" ${!p?'required':''}><small>${p?.filename?esc(p.filename)+' · ':''}Up to 30 MB per PDF. Stored in this browser, not uploaded to GitHub.</small></label>${area('Reading reflection','feelings',p?.feelings||'')}${area('Findings & questions','findings',p?.findings||'')}</div>`,async f=>{const file=f.get('pdf');let hasPdf=p?.hasPdf||false;const changes=[];const id=p?.id||uid();if(file.size){if(file.size>30*1024*1024)throw new Error('Please use a PDF under 30 MB.');const magic=new TextDecoder().decode(await file.slice(0,1024).arrayBuffer());if(!magic.includes('%PDF-'))throw new Error('This file is not a valid PDF.');hasPdf=true;changes.push({id,blob:file});}if(!p&&!hasPdf)throw new Error('Choose a PDF file.');const projectId=f.get('projectId'),project=state.projects.find(x=>x.id===projectId);let stageId=f.get('stageId');if(!project.stages.some(x=>x.id===stageId)){const newStage=stageInit('papers');project.stages.push(newStage);stageId=newStage.id;}const title=f.get('title').trim();if(!title)throw new Error('Enter a paper title.');const data={id,projectId,stageId,title,authors:f.get('authors'),year:f.get('year'),status:f.get('status'),feelings:f.get('feelings'),findings:f.get('findings'),filename:file.size?file.name:p?.filename||'',size:file.size||p?.size||0,hasPdf,addedAt:p?.addedAt||new Date().toISOString()};if(p)Object.assign(p,data);else state.papers.unshift(data);log(projectId,p?'Reading notes updated':'Paper added',data.title);await save(changes);
  if (fromLibrary) history.replaceState(history.state, '', '#library/' + encodeURIComponent(id));
  notify('Paper and reading notes saved');});const update=()=>{const pr=state.projects.find(x=>x.id===$('#paper-project').value);$('#paper-stage').innerHTML=pr.stages.filter(s=>s.type==='papers').map(s=>html`<option value="${s.id}" ${s.id===(p?.stageId||stage?.id)?'selected':''}>${esc(stageLabel(s))}</option>`).join('')||literal('<option value="new">Create a literature review milestone</option>');};$('#paper-project').onchange=update;update();}
function nodeDialog(edit=false){const n=edit?stage.nodes.find(n=>n.id===selectedNode):null;if(edit&&!n){notify('Select a card on the board first.');return;}dialog(edit?'Edit node':'New node',html`<div class="form-grid">${field('Title *','title',n?.title||'','text','required maxlength="120"')}<label>Kind<select name="kind">${['QUESTION','HYPOTHESIS','METHOD','EVALUATION','FINDING','IDEA'].map(k=>html`<option value="${k}" ${n?.kind===k?'selected':''}>${t(k)}</option>`).join('')}</select></label>${area('Details','detail',n?.detail||'','maxlength="600"')}${field('X position','x',n?.x??30+stage.nodes.length%4*230,'number','min="0" max="850" required')}${field('Y position','y',n?.y??40+Math.floor(stage.nodes.length/4)*170,'number','min="0" max="400" required')}</div>`,async f=>{const values={title:f.get('title').trim(),kind:f.get('kind'),detail:f.get('detail'),x:+f.get('x'),y:+f.get('y')};if(!values.title)throw new Error('Enter a node title.');if(n)Object.assign(n,values);else stage.nodes.push({id:uid(),...values});log(current.id,'Idea board updated',values.title);await save();});}
function bindBoard(){let drag=null;document.querySelectorAll('[data-node]').forEach(el=>{el.addEventListener('click',()=>{selectedNode=el.dataset.node;document.querySelectorAll('[data-node]').forEach(n=>n.classList.toggle('selected',n===el));});el.addEventListener('dblclick',()=>{selectedNode=el.dataset.node;nodeDialog(true);});el.addEventListener('pointerdown',e=>{if(e.button!==0)return;const node=stage.nodes.find(n=>n.id===el.dataset.node);drag={node,dx:e.clientX,dy:e.clientY,x:node.x,y:node.y};el.setPointerCapture(e.pointerId);});el.addEventListener('pointermove',e=>{if(!drag||drag.node.id!==el.dataset.node)return;drag.node.x=Math.max(0,Math.min(850,drag.x+e.clientX-drag.dx));drag.node.y=Math.max(0,Math.min(400,drag.y+e.clientY-drag.dy));el.style.left=drag.node.x+'px';el.style.top=drag.node.y+'px';$('#idea-board svg').innerHTML=literal('<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10" fill="#6f8a5e"/></marker></defs>')+edgesSVG();});el.addEventListener('pointerup',async()=>{if(drag){const moved=drag.node.x!==drag.x||drag.node.y!==drag.y;drag=null;if(moved)try{await save();}catch(e){notify(e.message);render();}}});el.addEventListener('pointercancel',()=>{if(drag){drag.node.x=drag.x;drag.node.y=drag.y;drag=null;render();}});});}
function download(data,name,type='text/plain'){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function csvCell(v){v=String(v??'');if(/^[=+@\-\t\r]/.test(v))v="'"+v;return '"'+v.replaceAll('"','""')+'"';}
function exportCSV(){const t=stage.table;download('\uFEFF'+[t.columns,...t.rows.map(r=>r.cells)].map(r=>r.map(csvCell).join(',')).join('\r\n'),'safetywork-experiments.csv','text/csv;charset=utf-8');}
function exportICS(){const escape=s=>s.replaceAll('\\','\\\\').replaceAll('\n','\\n').replaceAll(',','\\,').replaceAll(';','\\;');const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//safetywork//Research calendar//EN'];events().forEach(e=>{const end=new Date(e.due+'T12:00:00');end.setDate(end.getDate()+1);lines.push('BEGIN:VEVENT','UID:'+e.id+'@safetywork','DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').split('.')[0]+'Z','DTSTART;VALUE=DATE:'+e.due.replaceAll('-',''),'DTEND;VALUE=DATE:'+localDate(end).replaceAll('-',''),'SUMMARY:'+escape(e.title),'DESCRIPTION:'+escape(e.project.title),'END:VEVENT');});lines.push('END:VCALENDAR');download(lines.join('\r\n'),'safetywork-deadlines.ics','text/calendar');}
async function exportBackup(){notify('Preparing a complete backup, including PDFs…');const pdfs=[];for(const p of state.papers.filter(p=>p.hasPdf)){const blob=await read(db,'pdfs',p.id);if(!blob)throw new Error('Missing PDF for '+p.title+'. Backup stopped to avoid an incomplete archive.');const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});pdfs.push({id:p.id,data});}download(JSON.stringify({format:'safetywork-backup',version:1,exportedAt:new Date().toISOString(),state,pdfs}),html`safetywork-backup-${today()}.json`,'application/json');notify('Complete backup downloaded. Keep it somewhere safe.');}
function validateBackup(b){if(b.format!=='safetywork-backup'||b.version!==1||!b.state||!Array.isArray(b.pdfs))throw new Error('Unsupported safetywork backup.');const s=b.state;if(s.version!==1||!['projects','papers','updates'].every(k=>Array.isArray(s[k])))throw new Error('Backup structure is invalid.');const ids=new Set();for(const p of s.projects){if(typeof p.id!=='string'||ids.has(p.id)||typeof p.title!=='string'||!Array.isArray(p.stages))throw new Error('Invalid project.');ids.add(p.id);for(const x of p.stages){if(!types[x.type]||!Array.isArray(x.nodes)||!Array.isArray(x.edges)||!Array.isArray(x.versions)||!Array.isArray(x.checks)||!x.table||!Array.isArray(x.table.columns)||!Array.isArray(x.table.rows))throw new Error('Invalid milestone data.');if(x.nodes.some(n=>typeof n.x!=='number'||typeof n.y!=='number'||!Number.isFinite(n.x)||!Number.isFinite(n.y)||n.x<0||n.x>850||n.y<0||n.y>400))throw new Error('Invalid board coordinates.');}}
  const pdfIds=new Set(b.pdfs.map(p=>p.id));for(const p of s.papers){if(!ids.has(p.projectId)||!s.projects.find(x=>x.id===p.projectId).stages.some(x=>x.id===p.stageId)||p.hasPdf&&!pdfIds.has(p.id))throw new Error('A paper or PDF is missing its project or file.');}for(const u of s.updates)if(!ids.has(u.projectId))throw new Error('An update is missing its project.');return s;}
async function importFile(file){if(file.size>300*1024*1024)throw new Error('Backup is too large for this importer (300 MB limit).');const b=JSON.parse(await file.text());validateSchema(b);validateBackup(b);const changes=[];for(const p of b.pdfs){if(typeof p.data!=='string'||!p.data.startsWith('data:')||!p.data.includes(';base64,'))throw new Error('Invalid PDF data.');const binary=atob(p.data.split(',')[1]),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));if(!new TextDecoder().decode(bytes.slice(0,1024)).includes('%PDF-'))throw new Error('Invalid PDF in backup.');changes.push({id:p.id,blob:new Blob([bytes],{type:'application/pdf'})});}const old=state;state=b.state;try{await save([...old.papers.filter(p=>p.hasPdf).map(p=>({id:p.id,remove:true})),...changes]);}catch(e){state=old;throw e;}location.hash='#studio';route();notify('Workspace restored, including PDF files.');}
async function settings(){const estimate=await navigator.storage?.estimate?.();dialog('Data & backup',html`<p>This is a local-first research workspace hosted on GitHub Pages. The website is public; your project records and PDFs are stored only in this browser’s IndexedDB. They are not uploaded to the public repository.</p><div class="storage-summary"><strong>${state.projects.length} projects · ${state.papers.length} papers</strong><br>${estimate?html`Browser origin storage: ${(estimate.usage/1024/1024).toFixed(1)} MB used / ${(estimate.quota/1024/1024).toFixed(0)} MB available.`:'Browser storage available.'}<br>One browser at a time. Back up before clearing site data or switching devices.</div><div class="actions">${btn('export-backup','↓ Export full backup','','primary')}${btn('import-backup','↑ Restore backup')}${btn('persist-storage','Request persistent storage')}</div><ul class="help-list"><li>Backups include all projects, stages, notes, board nodes, experiments, updates, and the original PDF files. Restore replaces the workspace after confirmation.</li><li>For cross-device use, export here and restore on the other device. Automatic cloud sync and shared accounts are not part of this release.</li><li>Data belongs to this browser profile and this exact website address. A future custom domain will need a backup transfer.</li><li>Experiment cells save when you leave a cell. Notebooks have a Save button. Ctrl+S saves an open notebook.</li><li>Idea cards support dragging, text editing, connectors, and SVG export. Dates can be exported as an .ics calendar.</li></ul>`);}
async function demo(){if(state.projects.some(p=>p.demo)){location.hash=linkProject(state.projects.find(p=>p.demo));return;}const start=today(),due=localDate(new Date(Date.now()+30*86400000));const p={id:uid(),title:'Mapping reliable agent behavior',direction:'Agent safety',goal:'EXAMPLE PROJECT · Explore how task context affects agent reliability, and keep the evidence reproducible. This is sample content, not a research finding.',start,due,demo:true,archived:false,createdAt:new Date().toISOString(),stages:Object.keys(types).filter(k=>k!=='custom').map((k,i)=>stageInit(k,types[k],start,localDate(new Date(Date.now()+(i+1)*5*86400000))))};p.stages[1].nodes=[{id:uid(),title:'Research question',detail:'Which context changes matter?',kind:'QUESTION',x:40,y:80},{id:uid(),title:'Controlled evaluation',detail:'Hold the task and seeds fixed.',kind:'METHOD',x:350,y:80},{id:uid(),title:'Compare & reflect',detail:'Record failure modes, not only scores.',kind:'EVALUATION',x:660,y:80}];p.stages[1].edges=[{id:uid(),from:p.stages[1].nodes[0].id,to:p.stages[1].nodes[1].id},{id:uid(),from:p.stages[1].nodes[1].id,to:p.stages[1].nodes[2].id}];p.stages[3].versions=[{id:uid(),name:'v1 · Baseline outline',at:new Date().toISOString(),code:'for task in evaluation_set:\n    context = prepare_context(task)\n    outcome = run_agent(context, seed=42)\n    record(task, outcome)\n\n# Example pseudocode — replace with your method.',notes:'Record model version, seed, and environment before comparing results.'}];p.stages[2].checks=[{id:uid(),text:'Record dataset version and evaluation settings',done:false},{id:uid(),text:'Run a baseline and save reproducibility details',done:false}];p.stages[5].checks=[{id:uid(),text:'Write the problem statement',done:false},{id:uid(),text:'Audit claims against experimental evidence',done:false}];state.projects.unshift(p);log(p.id,'Example workspace created','Sample content to explore the tools. Delete or edit freely.');await save();location.hash=linkProject(p);}

// Interaction routing; every mutation passes through the same transactional save.
const actions={
  'calendar-view': mode => {
    calendarView = mode;
    render();
    document.querySelector('.calendar-switch [aria-pressed="true"]')?.focus({preventScroll:true});
  },
  'month-jump': jumpToMonth,
  'scheduled-month': key => {
    calendarMonth = new Date(key+'-01T12:00:00');
    render();
    document.querySelector('.month-jump')?.focus({preventScroll:true});
  },
  'close-modal':()=>$('#modal').close(), 'settings':settings,'new-project':()=>projectDialog(),'edit-project':()=>projectDialog(true),'new-stage':()=>stageDialog(),'edit-stage':()=>stageDialog(true),
  'demo':demo,'new-paper':()=>paperDialog(),'library-paper':()=>paperDialog(null,true),'edit-paper':id=>paperDialog(id),
  'archive':async()=>{current.archived=!current.archived;log(current.id,current.archived?'Project archived':'Project unarchived');await save();render();},
  'delete-project':()=>confirmAction('Delete this project?',html`This removes the project, all its milestones, reading notes, attached PDFs, and update journal. Export a backup first if you want to keep a copy.`,async()=>{const id=current.id,files=state.papers.filter(p=>p.projectId===id).map(p=>({id:p.id,remove:true}));state.projects=state.projects.filter(p=>p.id!==id);state.papers=state.papers.filter(p=>p.projectId!==id);state.updates=state.updates.filter(u=>u.projectId!==id);await save(files);location.hash='#studio';}),
  'delete-stage':()=>confirmAction('Remove this milestone?','The tool data will be removed. Attached paper cards will be moved to a literature review milestone and remain in the library.',async()=>{const s=stage;current.stages=current.stages.filter(x=>x.id!==s.id);const papers=state.papers.filter(p=>p.stageId===s.id);if(papers.length){let target=current.stages.find(s=>s.type==='papers');if(!target){target=stageInit('papers');current.stages.push(target);}papers.forEach(p=>p.stageId=target.id);}log(current.id,'Milestone removed',s.title);await save();location.hash=linkProject(current);route();}),
  'delete-paper':id=>{const p=state.papers.find(p=>p.id===id);confirmAction('Remove this paper?','This removes the PDF and reading notes from both this project and the library.',async()=>{state.papers=state.papers.filter(p=>p.id!==id);log(p.projectId,'Paper removed',p.title);await save([{id,remove:true}]);
    if (location.hash === '#library/' + encodeURIComponent(id)) history.replaceState(history.state, '', '#library');});},
  'open-pdf': async id => {
    const paper = state.papers.find(entry => entry.id === id);
    const blob = await read(db, 'pdfs', id);
    if (!paper || !blob) throw new Error('This PDF is missing. Attach it again through Edit notes.');
    const url = URL.createObjectURL(blob);
    transientUrls.push(url);
    dialog('', paperLibrary.reader(paper, url));
    $('#modal .modal-head h2').textContent = paper.title;
    $('#modal').addEventListener('close', () => {
      URL.revokeObjectURL(url);
      transientUrls = transientUrls.filter(item => item !== url);
      const frame = $('#modal .library-reader iframe');
      if (!$('#modal').open && frame?.getAttribute('src') === url) frame.closest('.library-reader').remove();
    }, { once: true });
  },
  'new-node':()=>nodeDialog(),'edit-node':()=>nodeDialog(true),
  'delete-node':()=>{if(!selectedNode)return notify('Select a card first.');confirmAction('Remove this idea?','The selected card and its connections will be removed.',async()=>{stage.nodes=stage.nodes.filter(n=>n.id!==selectedNode);stage.edges=stage.edges.filter(e=>e.from!==selectedNode&&e.to!==selectedNode);selectedNode=null;log(current.id,'Idea card removed');await save();});},
  'connect':()=>{if(stage.nodes.length<2)return notify('Add at least two nodes to connect them.');dialog('Connect nodes',html`<div class="form-grid"><label>From<select name="from">${stage.nodes.map(n=>html`<option value="${n.id}" ${selectedNode===n.id?'selected':''}>${esc(n.title)}</option>`).join('')}</select></label><label>To<select name="to">${stage.nodes.map((n,i)=>html`<option value="${n.id}" ${i===1?'selected':''}>${esc(n.title)}</option>`).join('')}</select></label></div>`,async f=>{if(f.get('from')===f.get('to'))throw new Error('Choose two different nodes.');if(stage.edges.some(e=>e.from===f.get('from')&&e.to===f.get('to')))throw new Error('This connection already exists.');stage.edges.push({id:uid(),from:f.get('from'),to:f.get('to')});log(current.id,'Ideas connected');await save();});},
  'delete-edge':async id=>{stage.edges=stage.edges.filter(e=>e.id!==id);log(current.id,'Board connection removed');await save();render();},
  'export-board':()=>{const nodes=stage.nodes.map(n=>html`<g transform="translate(${n.x},${n.y})"><rect width="186" height="130" rx="7" fill="#fdfdf5" stroke="#9db48e"/><text x="12" y="22" font-size="10" fill="#155b45">${esc(n.kind)}</text><text x="12" y="45" font-size="12">${esc(n.title.slice(0,25))}</text><foreignObject x="12" y="56" width="162" height="65"><div xmlns="http://www.w3.org/1999/xhtml" style="font:11px sans-serif;white-space:pre-wrap;overflow-wrap:anywhere">${esc(n.detail)}</div></foreignObject></g>`).join('');download(html`<svg xmlns="http://www.w3.org/2000/svg" width="1050" height="620"><rect width="1050" height="620" fill="#f6f7f0"/>${$('#idea-board svg').innerHTML}${nodes}</svg>`,'safetywork-idea-board.svg','image/svg+xml');},
  'new-version':async()=>{const old=stage.versions.find(v=>v.id===stage.activeVersion)||stage.versions.at(-1),v={id:uid(),name:'v'+(stage.versions.length+1),at:new Date().toISOString(),code:old?.code||'',notes:old?.notes||''};stage.versions.push(v);stage.activeVersion=v.id;log(current.id,'Algorithm version created',v.name);await save();render();},
  'select-version':async id=>{stage.activeVersion=id;await save();render();},
  'delete-version':id=>confirmAction('Delete this version?','Only this saved notebook version will be removed.',async()=>{stage.versions=stage.versions.filter(v=>v.id!==id);stage.activeVersion=stage.versions.at(-1)?.id;log(current.id,'Algorithm version removed');await save();}),
  'download-code':id=>{const v=stage.versions.find(v=>v.id===id);download(v.name+'\n\n'+v.code+'\n\n'+v.notes,'safetywork-algorithm.txt');},
  'add-row':async()=>{stage.table.rows.push({id:uid(),cells:stage.table.columns.map(()=>''),at:new Date().toISOString()});log(current.id,'Experiment run added',stage.title);await save();render();},
  'add-column':()=>dialog('New column',html`<div class="form-grid">${field('Column name *','name','','text','required maxlength="100"')}</div>`,async f=>{const n=f.get('name').trim();if(!n)throw new Error('Enter a column name.');stage.table.columns.push(n);stage.table.rows.forEach(r=>r.cells.push(''));log(current.id,'Experiment column added',n);await save();}),
  'edit-column':id=>dialog('Rename column',html`<div class="form-grid">${field('Column name *','name',stage.table.columns[+id],'text','required')}</div>`,async f=>{const n=f.get('name').trim();if(!n)throw new Error('Enter a column name.');stage.table.columns[+id]=n;log(current.id,'Experiment column renamed',n);await save();}),
  'delete-column':id=>{if(stage.table.columns.length<=1)return notify('Keep at least one column.');confirmAction('Remove this column?','All cells under this column will also be removed.',async()=>{stage.table.columns.splice(+id,1);stage.table.rows.forEach(r=>r.cells.splice(+id,1));log(current.id,'Experiment column removed');await save();});},
  'delete-row':id=>confirmAction('Remove this run?','This experiment row will be permanently removed.',async()=>{stage.table.rows=stage.table.rows.filter(r=>r.id!==id);log(current.id,'Experiment run removed');await save();}),
  'export-csv':exportCSV,'export-ics':exportICS,
  'add-check':()=>dialog('New checklist item',html`<div class="form-grid">${area('Checklist item *','text','','required')}</div>`,async f=>{if(!f.get('text').trim())throw new Error('Enter a checklist item.');stage.checks.push({id:uid(),text:f.get('text'),done:false});log(current.id,'Checklist item added',f.get('text'));await save();}),
  'delete-check':id=>confirmAction('Remove this checklist item?','The item will be removed from this milestone.',async()=>{stage.checks=stage.checks.filter(c=>c.id!==id);log(current.id,'Checklist item removed');await save();}),
  'set-overleaf':()=>dialog('Overleaf link',html`<div class="form-grid">${field('Overleaf project URL *','url',stage.overleaf,'url','required placeholder="https://www.overleaf.com/project/…"')}</div>`,async f=>{const url=safeURL(f.get('url'));if(!url||!['overleaf.com','www.overleaf.com'].includes(new URL(url).hostname))throw new Error('Use an https://www.overleaf.com project or share link.');if(!url.startsWith('https:'))throw new Error('Use an HTTPS Overleaf link.');stage.overleaf=url;log(current.id,'Overleaf manuscript linked');await save();}),
  'new-update':()=>updateDialog(),'edit-update':id=>updateDialog(id),
  'delete-update':id=>confirmAction('Remove this reflection?','This written update will be removed from the journal.',async()=>{state.updates=state.updates.filter(u=>u.id!==id);await save();}),
  'day-details':id=>{const list=events().filter(e=>e.due===id&&(filter==='all'||e.project.id===filter));dialog(t('Deadlines on this day')+' · '+date(id),html`<div class="day-detail-list">${list.map(e=>html`<a class="agenda-item" href="${linkProject(e.project,e.stage)}" data-close-dialog><time>${t(e.done?'Completed':e.due<today()?'PAST DEADLINE':'Planned')}</time><h3>${esc(eventLabel(e))}</h3><p>${esc(e.project.title)}</p></a>`).join('')||html`<p>No deadlines for this day.</p>`}</div>`);},
  'month-prev':()=>{calendarMonth.setMonth(calendarMonth.getMonth()-1);render();},'month-next':()=>{calendarMonth.setMonth(calendarMonth.getMonth()+1);render();},'month-today':()=>{calendarMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1);render();},
  'export-backup':exportBackup,'import-backup':()=>{confirmAction('Restore a workspace?','Restoring a backup REPLACES all current records and PDFs. Export a backup first if you want to keep this workspace. You will choose the backup file next.',()=>{$('#backup-input').value='';$('#backup-input').click();});},
  'persist-storage':async()=>{const ok=await navigator.storage?.persist?.();notify(ok?'Persistent storage granted. Keep making regular backups.':'Browser did not grant persistence. Regular backups keep your work safe.');}
};
function updateDialog(id){const u=state.updates.find(u=>u.id===id);dialog(u?'Edit journal entry':'New journal entry',html`<div class="form-grid">${field('Update title *','title',u?.title||'','text','required')}${area('What changed? Findings, blockers, next steps *','body',u?.body||'','required')}</div>`,async f=>{if(!f.get('title').trim()||!f.get('body').trim())throw new Error('Enter a title and update content.');if(u)Object.assign(u,{title:f.get('title'),body:f.get('body')});else log(current.id,f.get('title'),f.get('body'),true);await save();});}
document.addEventListener('click',async e=>{if(e.target.closest('[data-close-dialog]'))$('#modal').close();if(e.target.closest('[data-lang]')){setLanguage(e.target.closest('[data-lang]').dataset.lang);render();return;}const b=e.target.closest('[data-action]');if(!b)return;if(b.closest('form')&&b.type==='submit')return;e.preventDefault();try{await actions[b.dataset.action]?.(b.dataset.id);}catch(err){console.error(err);notify(err.message);}});
document.addEventListener('input',e=>{if(e.target.id==='project-search'){search=e.target.value;$('#project-results').innerHTML=projectCards();}});
document.addEventListener('change',async e=>{const el=e.target;try{if(el.id==='project-filter'){filter=el.value;$('#project-results').innerHTML=projectCards();}if(el.id==='calendar-filter'){filter=el.value;render();}if(el.id==='stage-status'){stage.status=el.value;log(current.id,'Milestone status updated',stage.title+' → '+stage.status);await save();render();}if(el.dataset.check){stage.checks.find(c=>c.id===el.dataset.check).done=el.checked;log(current.id,'Checklist updated',stage.title);await save();render();}if(el.dataset.row){const r=stage.table.rows.find(r=>r.id===el.dataset.row);r.cells[+el.dataset.col]=el.value;log(current.id,'Experiment result updated',stage.title+' · '+stage.table.columns[+el.dataset.col]+': '+el.value);await save();}if(el.id==='backup-input'&&el.files[0]){try{await importFile(el.files[0]);}catch(err){notify('Restore failed: '+err.message);}}}catch(err){notify(err.message);}});
document.addEventListener('submit',async e=>{if(!['version-form','notes-form'].includes(e.target.id))return;e.preventDefault();const f=new FormData(e.target);try{if(e.target.id==='version-form'){const v=stage.versions.find(v=>v.id===stage.activeVersion)||stage.versions.at(-1);Object.assign(v,{name:f.get('name').trim(),code:f.get('code'),notes:f.get('notes'),at:new Date().toISOString()});log(current.id,'Algorithm notebook saved',v.name);}else{stage.notes=f.get('notes');log(current.id,'Research notes saved',stage.title);}await save();notify('Saved to your project');}catch(err){notify(err.message);}});
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='s'){const form=$('#version-form')||$('#notes-form');if(form){e.preventDefault();form.requestSubmit();}}});
window.addEventListener('hashchange',route);
document.addEventListener('input',async e=>{const form=e.target.closest('#version-form,#notes-form');if(!form)return;const f=new FormData(form);if(form.id==='version-form'){const v=stage.versions.find(v=>v.id===stage.activeVersion)||stage.versions.at(-1);Object.assign(v,{name:f.get('name').trim()||v.name,code:f.get('code'),notes:f.get('notes')});}else stage.notes=f.get('notes');try{await save();}catch(err){notify(err.message);}});
try {
  db = await openDB();
  state = await read(db,'workspace','state') || {version:1,projects:[],papers:[],updates:[]};
  initQuickSearch({getWorkspace:() => state, stageLabel, openPaper:id => {
    const destination = '#library/' + id;
    if (location.hash === destination) route();
    else location.hash = destination;
  }});
  route();
}
catch(e){$('#content').innerHTML=html`<div class="wrap">${empty('Workspace unavailable','Enable browser site storage and reload. '+esc(e.message),literal('<button onclick="location.reload()">Reload</button>'))}</div>`;}
