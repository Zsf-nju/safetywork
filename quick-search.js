const translations = {
  en: {
    open: 'Search workspace', short: 'Search', placeholder: 'Search projects, milestones, papers…',
    all: 'All', project: 'Projects', milestone: 'Milestones', paper: 'Papers', page: 'Pages',
    categories: 'Search in', results: 'Search results', close: 'Close search', none: 'No matches',
    retry: 'Try a different term or search all categories.', more: 'Show more',
    archived: 'Archived', navigate: 'Navigate', select: 'Open', recent: 'Recently active projects',
    studio: 'Design studio', calendar: 'Research calendar', library: 'Paper library'
  },
  'zh-CN': {
    open: '搜索工作区', short: '搜索', placeholder: '搜索项目、里程碑、论文…',
    all: '全部', project: '项目', milestone: '里程碑', paper: '论文', page: '页面',
    categories: '搜索范围', results: '搜索结果', close: '关闭搜索', none: '未找到匹配结果',
    retry: '换个关键词，或选择「全部」扩大范围。', more: '显示更多',
    archived: '已归档', navigate: '选择', select: '打开', recent: '最近活跃项目',
    studio: '设计工作台', calendar: '研究日历', library: '论文库'
  }
};

const localized = () => translations[document.documentElement.lang] || translations.en;
const scopes = ['all', 'project', 'milestone', 'paper'];
const batchSize = 30;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function fold(text) {
  return String(text ?? '').normalize('NFKC').toLowerCase();
}

function makeEntry(kind, title, detail, fields, target, archived = false, notes = []) {
  const name = fold(title);
  return {kind, title, detail, target, archived, name, notes, keywords: [name, ...fields.map(fold)].join('\n')};
}

function buildIndex(workspace, stageLabel, words) {
  const entries = ['studio','calendar','library'].map(page =>
    makeEntry('page', words[page], '', [translations.en[page], translations['zh-CN'][page]], '#' + page)
  );
  const projects = new Map(workspace.projects.map(project => [project.id, project]));
  const recent = new Map();
  for (const update of workspace.updates) {
    if (!recent.has(update.projectId)) recent.set(update.projectId, update.at);
  }
  const ordered = [...workspace.projects].sort((a,b) =>
    (recent.get(b.id) || b.createdAt || '').localeCompare(recent.get(a.id) || a.createdAt || '')
  );
  for (const project of ordered) {
    const { id, title, direction, goal, archived } = project;
    const path = '#project/' + id;
    const context = [direction, archived && words.archived].filter(Boolean).join(' · ');
    entries.push(makeEntry('project', title, context, [direction,goal], path, archived));
    for (const stage of project.stages) {
      const detail = [title, archived && words.archived].filter(Boolean).join(' · ');
      entries.push(makeEntry('milestone', stageLabel(stage), detail, [stage.title,stage.goal,title], path + '/' + stage.id, archived));
    }
  }
  for (const paper of workspace.papers) {
    const project = projects.get(paper.projectId);
    const detail = [paper.authors, paper.year, project?.title, project?.archived && words.archived].filter(Boolean).join(' · ');
    const notes = [paper.feelings, paper.findings].filter(Boolean);
    entries.push(makeEntry('paper', paper.title, detail, [detail, ...notes], paper.id, project?.archived, notes));
  }
  return entries;
}

function matchedPassage(item, query) {
  if (!query || item.name.includes(query)) return '';
  for (const note of item.notes) {
    const text = note.replace(/\s+/gu,' ').trim().normalize('NFKC');
    const hit = text.toLowerCase().indexOf(query);
    if (hit < 0) continue;
    const start = Math.max(0, hit - 22);
    const end = Math.min(text.length, hit + query.length + 55);
    return (start ? '…' : '') + text.slice(start,end) + (end < text.length ? '…' : '');
  }
  return '';
}

function matchingEntries(index, scope, query) {
  const candidates = index.filter(item => scope === 'all' || item.kind === scope);
  if (!query && scope === 'all') {
    const pages = candidates.filter(item => item.kind === 'page');
    const projects = candidates.filter(item => item.kind === 'project' && !item.archived);
    return [...pages,...projects.slice(0,5)];
  }
  const tokens = query.split(/\s+/u).filter(Boolean);
  return candidates.filter(item => tokens.every(token => item.keywords.includes(token)))
    .map(item => {
      let score = tokens.reduce((value, token) => value + Number(item.name.includes(token)), 0);
      if (query && item.name.startsWith(query)) score += 10;
      if (item.name === query) score += 10;
      return {item, score};
    }).sort((a,b) => b.score - a.score || Number(a.item.archived) - Number(b.item.archived))
    .map(result => result.item);
}

export function initQuickSearch({getWorkspace, stageLabel, openPaper}) {
  const trigger = document.getElementById('workspace-search-trigger');
  const dialog = element('dialog','workspace-search');
  dialog.id = 'workspace-search';
  dialog.setAttribute('aria-labelledby','workspace-search-title');
  // All workspace content below is inserted through textContent.
  dialog.innerHTML = `
    <h2 id="workspace-search-title" class="qs-sr-only"></h2>
    <div class="qs-query">
      <i class="qs-lens" aria-hidden="true"></i>
      <input type="text" role="combobox" aria-autocomplete="list" aria-controls="qs-options"
        aria-expanded="true" autocomplete="off" spellcheck="false" autofocus>
      <button type="button" class="qs-close">×</button>
    </div>
    <div class="qs-scopes" role="group"></div>
    <div class="qs-scroll"><div id="qs-options" role="listbox"></div>
      <div class="qs-empty" hidden></div><button type="button" class="qs-more" hidden></button>
    </div>
    <div class="qs-footer"><span class="qs-count" role="status"></span><span class="qs-keys"></span></div>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  const input = find('input');
  const options = find('#qs-options');
  const more = find('.qs-more');
  const empty = find('.qs-empty');
  let index = [], matches = [], scope = 'all', selected = 0, limit = batchSize;
  const shortcut = /Mac|iPad|iPhone/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
  const refreshTrigger = () => {
    const words = localized();
    const lens = element('i','qs-lens');
    lens.setAttribute('aria-hidden','true');
    trigger.replaceChildren(lens, element('span','qs-trigger-label',words.short), element('kbd','',shortcut));
    trigger.setAttribute('aria-label',words.open);
    trigger.setAttribute('aria-controls',dialog.id);
    trigger.setAttribute('aria-keyshortcuts','Control+k Meta+k /');
    trigger.title = words.open + ' (' + shortcut + ')';
  };
  refreshTrigger();
  new MutationObserver(refreshTrigger).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});

  function focusRow(position, scroll = true) {
    const rows = options.querySelectorAll('[role=option]');
    rows[selected]?.setAttribute('aria-selected','false');
    selected = position;
    const active = rows[selected];
    if (!active) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    active.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',active.id);
    if (scroll) active.scrollIntoView({block:'nearest'});
  }

  function renderResults() {
    const words = localized();
    const query = fold(input.value.trim());
    const suggestions = !query && scope === 'all';
    const fragment = document.createDocumentFragment();
    let previousKind;
    matches.slice(0,limit).forEach((item, position) => {
      if (suggestions && previousKind !== item.kind) {
        const label = element('div','qs-group',item.kind === 'project' ? words.recent : words.page);
        label.setAttribute('role','presentation');
        fragment.append(label);
      }
      previousKind = item.kind;
      const row = element('div','qs-option');
      row.id = 'qs-option-' + position;
      row.setAttribute('role','option');
      row.setAttribute('aria-selected','false');
      row.dataset.position = String(position);
      const icon = element('i','qs-icon qs-' + item.kind);
      icon.setAttribute('aria-hidden','true');
      const body = element('span','qs-item');
      body.append(element('strong','',item.title));
      if (item.detail) body.append(element('small','',item.detail));
      const passage = matchedPassage(item,query);
      if (passage) body.append(element('small','qs-passage','“' + passage + '”'));
      row.append(icon,body);
      if (!suggestions) row.append(element('span','qs-kind',words[item.kind]));
      fragment.append(row);
    });
    options.replaceChildren(fragment);
    focusRow(selected,false);
    empty.hidden = matches.length > 0;
    empty.replaceChildren(element('strong','',words.none),element('p','',words.retry));
    more.hidden = matches.length <= limit;
    more.textContent = words.more;
    const count = matches.length;
    find('.qs-count').textContent = suggestions ? '' : document.documentElement.lang === 'zh-CN'
      ? count + ' 条结果' : count + (count === 1 ? ' result' : ' results');
  }

  function refresh() {
    selected = 0;
    limit = batchSize;
    matches = matchingEntries(index,scope,fold(input.value.trim()));
    for (const button of find('.qs-scopes').children) button.setAttribute('aria-pressed',String(button.dataset.scope === scope));
    renderResults();
    find('.qs-scroll').scrollTop = 0;
  }

  function openSearch() {
    if (document.querySelector('dialog[open]')) return;
    const words = localized();
    index = buildIndex(getWorkspace(),stageLabel,words);
    scope = 'all';
    input.value = '';
    input.placeholder = words.placeholder;
    input.setAttribute('aria-label',words.open);
    options.setAttribute('aria-label',words.results);
    find('h2').textContent = words.open;
    find('.qs-close').setAttribute('aria-label',words.close);
    find('.qs-scopes').setAttribute('aria-label',words.categories);
    find('.qs-scopes').replaceChildren(...scopes.map(value => {
      const button = element('button','',words[value]);
      button.type = 'button';
      button.dataset.scope = value;
      return button;
    }));
    find('.qs-keys').replaceChildren(element('kbd','','↑ ↓'), words.navigate, element('kbd','','↵'), words.select);
    refresh();
    dialog.showModal();
    input.focus({preventScroll:true});
  }

  function activate(position) {
    const item = matches[position];
    if (!item) return;
    dialog.close();
    if (item.kind === 'paper') openPaper(item.target);
    else location.hash = item.target;
  }

  trigger.addEventListener('click',openSearch);
  find('.qs-close').addEventListener('click',() => dialog.close());
  find('.qs-scopes').addEventListener('click', event => {
    const button = event.target.closest('button[data-scope]');
    if (!button) return;
    scope = button.dataset.scope;
    refresh();
    input.focus();
  });
  input.addEventListener('input',refresh);
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      activate(selected);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!matches.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const position = Math.max(0,Math.min(matches.length - 1,selected + step));
      if (position >= limit) {limit += batchSize; renderResults();}
      focusRow(position);
    }
  });
  options.addEventListener('click', event => {
    const row = event.target.closest('[role=option]');
    if (row) activate(Number(row.dataset.position));
  });
  more.addEventListener('click',() => {
    const firstNew = limit;
    limit += batchSize;
    renderResults();
    input.focus({preventScroll:true});
    focusRow(firstNew);
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const {left,right,top,bottom} = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
  });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
    const command = event.ctrlKey || event.metaKey;
    const editable = event.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])');
    const quick = !command && event.key === '/' && !editable;
    if (!(command && event.key.toLowerCase() === 'k') && !quick) return;
    if (!dialog.open && document.querySelector('dialog[open]')) return;
    event.preventDefault();
    if (!event.repeat && !dialog.open) openSearch();
  });
}
