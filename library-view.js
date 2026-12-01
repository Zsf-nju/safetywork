import { isChinese, locale, t } from './i18n.js';

const say = (en, zh) => isChinese() ? zh : en;
const readingStates = ['To read', 'Reading', 'Read'];
const defaultFilters = { query: '', project: 'all', status: 'all', sort: 'added' };
const normalize = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const statusOf = paper => readingStates.includes(paper.status) ? paper.status : 'To read';
const paperHash = id => '#library/' + encodeURIComponent(id);
const paperCount = n => isChinese() ? n + ' 篇论文' : n + (n === 1 ? ' paper' : ' papers');
const pageSize = 30;

// A folded, clipped manuscript, drawn locally so empty libraries load offline.
const manuscript = `<div class="library-manuscript" aria-hidden="true">
  <div class="manuscript-underlay"></div><div class="manuscript-page">
    <i class="manuscript-clip"></i><i class="manuscript-title"></i><i class="manuscript-figure"></i><i class="manuscript-copy"></i>
  </div><i class="manuscript-pencil"></i>
</div>`;

export function createPaperLibrary({ getState, esc, btn }) {
  const filters = { ...defaultFilters };
  let selected = '';
  let limit = pageSize;

  function options(entries, current) {
    return entries.map(([value, label]) =>
      `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(label)}</option>`
    ).join('');
  }

  function results(projects) {
    const tokens = normalize(filters.query).trim().split(/\s+/).filter(Boolean);
    const papers = getState().papers.filter(paper => {
      if (filters.project !== 'all' && paper.projectId !== filters.project) return false;
      if (filters.status !== 'all' && statusOf(paper) !== filters.status) return false;
      if (!tokens.length) return true;
      const text = normalize([paper.title, paper.authors, paper.year, paper.feelings, paper.findings,
        paper.filename, projects.get(paper.projectId)?.title].join(' '));
      return tokens.every(token => text.includes(token));
    });
    const collator = new Intl.Collator(locale(), { numeric: true, sensitivity: 'base' });
    return papers.sort((a, b) => {
      if (filters.sort === 'title') return collator.compare(a.title, b.title);
      if (filters.sort === 'year') return Number(b.year || 0) - Number(a.year || 0) || collator.compare(a.title, b.title);
      return String(b.addedAt || '').localeCompare(String(a.addedAt || ''));
    });
  }

  function resultCount(count) {
    const total = getState().papers.length;
    if (count === total) return paperCount(total);
    return isChinese() ? `显示 ${count} 篇，共 ${total} 篇` : `${count} of ${paperCount(total)}`;
  }

  function row(paper) {
    const active = paper.id === selected;
    const status = statusOf(paper);
    return `<article class="paper-card library-entry${active ? ' selected' : ''}">
      <h3><a href="${esc(paperHash(paper.id))}" data-library-select="${esc(paper.id)}"
        ${active ? 'aria-current="true"' : ''}>${esc(paper.title)}</a></h3>
      <div class="library-byline">${esc([paper.authors, paper.year].filter(Boolean).join(' · ') || t('Author not specified'))}</div>
      <span class="library-status" data-reading="${readingStates.indexOf(status)}">${t(status)}</span>
    </article>`;
  }

  function noteSections(paper) {
    const notes = [
      [t('Reading reflection'), paper.feelings],
      [t('Findings & questions'), paper.findings]
    ].filter(([, body]) => body?.trim());
    if (!notes.length) return `<p class="library-no-notes">${say('No reading notes yet.', '暂无阅读笔记。')}</p>`;
    return notes.map(([label, body]) =>
      `<section class="reading"><h3>${label}</h3><p>${esc(body)}</p></section>`
    ).join('');
  }

  function reader(paper, url) {
    return `<div class="library-reader">
      <div class="actions"><a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener">${t('Open PDF in new tab ↗')}</a>
        <a class="btn" href="${esc(url)}" download="${esc(paper.filename || 'paper.pdf')}">${t('Download PDF')}</a>
        ${btn('edit-paper', 'Edit notes', paper.id)}</div>
      <div class="library-reader-body">
        <iframe class="pdf-frame" src="${esc(url)}" title="${t('Paper PDF preview')}"></iframe>
        <details class="library-reader-notes"${paper.feelings || paper.findings ? ' open' : ''}>
          <summary>${say('Reading notes', '阅读笔记')}</summary>
          <div class="library-notes">${noteSections(paper)}</div>
        </details>
      </div>
    </div>`;
  }

  function inspector(paper, project) {
    const projectLink = project && `<a class="library-project-link" href="#project/${esc(encodeURIComponent(project.id))}/${esc(encodeURIComponent(paper.stageId))}">${esc(project.title)} ↗</a>`;
    return `<aside class="library-inspector" aria-labelledby="library-detail-title">
      <button type="button" class="library-back" data-library-back>← ${say('Papers', '论文列表')}</button>
      <div class="library-sheet">
        <div class="library-detail-head">
          <span class="library-section-label">${say('Paper details', '论文详情')}</span>
          <h2 id="library-detail-title" tabindex="-1">${esc(paper.title)}</h2>
          <p>${esc([paper.authors, paper.year].filter(Boolean).join(' · ') || t('Author not specified'))}</p>
          ${projectLink || ''}
          <div class="actions library-paper-actions">${paper.hasPdf ? btn('open-pdf', 'Read PDF ↗', paper.id, 'primary') : ''}
            ${btn('edit-paper', 'Edit notes', paper.id)}</div>
        </div>
        <div class="library-notes">${noteSections(paper)}</div>
        <div class="library-detail-foot">
          <span>${paper.hasPdf ? esc(paper.filename || 'PDF') : t('No PDF attached')}</span>
          ${btn('delete-paper', 'Remove', paper.id, 'text-btn attention')}
        </div>
      </div>
    </aside>`;
  }

  function resultsMarkup(papers, projects) {
    const chosen = papers.find(paper => paper.id === selected) || papers[0];
    if (!chosen) {
      selected = '';
      return `<div class="library-blank"><h2>${say('No matching papers', '没有匹配的论文')}</h2>
        <p>${say('Try a different keyword or clear the filters.', '试试其他关键词，或清除当前筛选条件。')}</p>
        <button type="button" data-library-reset>${say('Clear filters', '清除筛选')}</button></div>`;
    }
    selected = chosen.id;
    limit = Math.max(limit, papers.indexOf(chosen) + 1);
    const shown = papers.slice(0, limit);
    return `<div class="library-split">
      <div class="library-list" aria-label="${say('Papers', '论文列表')}">
        ${shown.map(row).join('')}
        ${shown.length < papers.length ? `<button class="library-more" type="button" data-library-more>${say('Show more', '显示更多')} (${papers.length - shown.length})</button>` : ''}
      </div>
      ${inspector(chosen, projects.get(chosen.projectId))}
    </div>`;
  }

  function mapProjects() {
    return new Map(getState().projects.map(project => [project.id, project]));
  }

  function render() {
    const { papers, projects } = getState();
    const projectMap = mapProjects();
    if (!projectMap.has(filters.project)) filters.project = 'all';
    const direct = papers.find(paper => location.hash === paperHash(paper.id));
    let matches = results(projectMap);
    if (direct) {
      selected = direct.id;
      if (!matches.some(paper => paper.id === direct.id)) {
        Object.assign(filters, { query: '', project: 'all', status: 'all' });
        matches = results(projectMap);
      }
    }
    const action = projects.length ? btn('library-paper', '＋ Add paper', '', 'primary') : btn('new-project', '＋ New project', '', 'primary');
    const counts = papers.reduce((totals, paper) => {
      totals[readingStates.indexOf(statusOf(paper))] += 1;
      return totals;
    }, [0, 0, 0]);
    const summary = readingStates.map((status, index) =>
      `<span class="library-tally" data-reading="${index}"><b>${counts[index]}</b> ${t(status)}</span>`
    ).join('');
    const shelf = counts.map((count, index) => count
      ? `<i data-reading="${index}" style="flex-grow:${count}"></i>`
      : '').join('');
    const header = `<div class="library-masthead">
      <h1>${t('Paper library')}</h1>
      ${papers.length ? `<div class="library-distribution"><div class="shelf-ratio" aria-hidden="true">${shelf}</div><div class="library-tallies">${summary}</div></div>${action}` : ''}
    </div>`;
    if (!direct && location.hash.startsWith('#library/')) {
      return `<section id="paper-library">${header}<div class="library-blank">
        <h2>${say('Paper unavailable', '未找到这篇论文')}</h2>
        <p>${say('This paper is missing from the library in this browser.', '当前浏览器的论文库中没有这条记录。')}</p>
        <a class="btn" href="#library">${say('Back to library', '返回论文库')}</a>
      </div></section>`;
    }
    if (!papers.length) return `<section id="paper-library">
      <div class="library-blank library-first">${manuscript}
        <div class="library-welcome"><h1>${t('Paper library')}</h1><h2>${t('No papers yet')}</h2><p>${projects.length ?
          say('Add a PDF to keep the paper and your reading notes together.', '添加 PDF，在同一处整理论文和阅读笔记。') :
          say('Create a project to start collecting papers and reading notes.', '先创建项目，再收录论文和阅读笔记。')}</p>
          ${action}${projects.length ? '' : btn('import-backup', '↑ Restore backup', '', 'library-restore')}</div></div></section>`;

    const projectOptions = [['all', t('All projects')], ...projects.map(project => [project.id, project.title])];
    const stateOptions = [['all', t('All reading states')], ...readingStates.map(status => [status, t(status)])];
    const sorts = [['added', say('Recently added', '最近添加')], ['year', say('Newest year', '发表年份从新到旧')],
      ['title', say('Title A–Z', '按标题排序')]];
    return `<section id="paper-library">${header}
      <div class="library-controls">
        <label class="library-query"><span class="library-glass" aria-hidden="true"></span>
          <input id="paper-search" type="search" aria-label="${t('Search papers')}"
            placeholder="${say('Search titles, authors, years or notes', '搜索标题、作者、年份或笔记')}" value="${esc(filters.query)}"></label>
        <label>${say('Project', '项目')}<select id="library-filter">${options(projectOptions, filters.project)}</select></label>
        <label>${t('Reading status')}<select id="reading-filter">${options(stateOptions, filters.status)}</select></label>
      </div>
      <div class="library-results-head">
        <span id="paper-count" role="status" aria-live="polite">${resultCount(matches.length)}</span>
        <label>${say('Sort by', '排序')} <select id="paper-sort">${options(sorts, filters.sort)}</select></label>
      </div>
      <div id="paper-results">${resultsMarkup(matches, projectMap)}</div>
    </section>`;
  }

  function bind() {
    const root = document.getElementById('paper-library');
    if (!root) return;
    const search = root.querySelector('#paper-search');
    if (!search) return;
    const project = root.querySelector('#library-filter');
    const status = root.querySelector('#reading-filter');
    const sort = root.querySelector('#paper-sort');
    const focusDetail = () => {
      const heading = root.querySelector('#library-detail-title');
      if (!heading) return;
      const narrow = window.matchMedia('(max-width: 760px)').matches;
      heading.focus({ preventScroll: true });
      if (narrow) root.querySelector('.library-inspector').scrollIntoView({ block: 'start' });
    };
    const refresh = () => {
      const projects = mapProjects();
      const matches = results(projects);
      root.querySelector('#paper-results').innerHTML = resultsMarkup(matches, projects);
      root.querySelector('#paper-count').textContent = resultCount(matches.length);
    };
    const applyFilters = () => {
      Object.assign(filters, { query: search.value, project: project.value, status: status.value, sort: sort.value });
      limit = pageSize;
      selected = '';
      if (location.hash.startsWith('#library/')) history.replaceState(history.state, '', '#library');
      refresh();
    };
    search.addEventListener('input', applyFilters);
    [project, status].forEach(control => control.addEventListener('change', applyFilters));
    sort.addEventListener('change', () => {
      filters.sort = sort.value;
      refresh();
    });
    root.addEventListener('click', event => {
      const anchor = event.target.closest('[data-library-select]');
      if (anchor) {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        selected = anchor.dataset.librarySelect;
        history.replaceState(history.state, '', paperHash(selected));
        refresh();
        focusDetail();
      } else if (event.target.closest('[data-library-reset]')) {
        search.value = '';
        project.value = status.value = 'all';
        applyFilters();
        search.focus();
      } else if (event.target.closest('[data-library-more]')) {
        const previousCount = root.querySelectorAll('[data-library-select]').length;
        limit += pageSize;
        refresh();
        root.querySelectorAll('[data-library-select]')[previousCount]?.focus();
      } else if (event.target.closest('[data-library-back]')) {
        root.querySelector('[aria-current="true"]')?.focus();
      }
    });
    if (location.hash === paperHash(selected)) requestAnimationFrame(focusDetail);
  }
  return { render, bind, reader };
}
