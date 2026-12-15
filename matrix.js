'use strict';

const M = window.MatrixModel;
const $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
const demo = query.get('demo') === '1';
const settingsKey = 'matrixSettings';
const apiKeyStorage = 'trello-task-matrix-public-api-key';
const validKey = value => /^[a-f0-9]{32}$/i.test(value ?? '');
const cardFields = 'id,name,idList,labels,due,dueComplete,closed,pos';
const cardPageSize = 1000;
const categories = [...M.priorities, ...M.efforts];
const initialLanguage = MatrixLocale.language(query.get('lang') || navigator.language);
const staticText = [...document.querySelectorAll('[data-text]')].map(element => [element, element.textContent]);
const shortEffort = ['<1 h', '1–2 h', '2–6 h', '>6 h', M.invalidEffort];

let t, lists = [], cards = [], selection = new Set(), mode = 'urgency', loaded = false;
let apiKey = '', restApi;
let settings = { lang: initialLanguage, labels: {}, hidden: [] };
let numeric = false;
let labelAxis = 'urgency', titleAxis = 'coordinate';
const pages = {row: 0, column: 0};
const pageSize = {row: 12, column: 8};

const tr = text => MatrixLocale.translate(settings.lang, text);
const count = (n, singular, plural) => n + ' ' + tr(n === 1 ? singular : plural);

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function readSettings(saved) {
  const labels = {};
  for (const category of categories) {
    const label = saved?.labels?.[category];
    if (typeof label === 'string' && label.trim()) labels[category] = label.trim();
  }
  return {
    lang: ['es', 'en'].includes(saved?.lang) ? saved.lang : initialLanguage,
    labels,
    hidden: Array.isArray(saved?.hidden) ? saved.hidden.filter(name => typeof name === 'string' && name.trim()) : [],
  };
}

function localize() {
  document.documentElement.lang = settings.lang;
  document.title = tr('Matriz de tareas');
  for (const [element, text] of staticText) element.textContent = tr(text);
  $('axis').setAttribute('aria-label', tr('Eje horizontal'));
  $('classification').setAttribute('aria-label', tr('Modo de clasificación'));
  $('search').placeholder = tr('Buscar tarjeta');
  $('matrix').setAttribute('aria-label', tr('Matriz de tareas'));
  if (!loaded) $('stats').textContent = tr('Cargando…');
}

function updateSettingsForm() {
  $('language').value = settings.lang;
  $('hidden-lists').value = settings.hidden.join('\n');
  const fields = categories.map(category => {
    const label = node('label');
    const input = node('input');
    const i = M.efforts.indexOf(category);
    input.value = settings.labels[category] || '';
    input.maxLength = 100;
    label.append(node('span', '', i < 0 ? tr(category) : tr('Esfuerzo') + ' ' + shortEffort[i]), input);
    return label;
  });
  $('label-options').replaceChildren(...fields);
  $('settings').hidden = false;
}

async function saveSettings(event) {
  event.preventDefault();
  if ($('refresh').disabled) return;
  const button = $('save-settings');
  button.disabled = true;
  settings = readSettings({
    lang: $('language').value,
    labels: Object.fromEntries([...$('label-options').querySelectorAll('input')].map((input, i) => [categories[i], input.value])),
    hidden: $('hidden-lists').value.split('\n'),
  });
  localize();
  try {
    if (!demo) await t.set('board', 'private', settingsKey, settings);
    $('settings-status').textContent = tr('Configuración guardada.');
  } catch {
    $('settings-status').textContent = tr('En esta sesión se aplicarán los cambios, pero Trello no los ha guardado.');
  } finally {
    button.disabled = false;
  }
  updateSettingsForm();
  await load();
}

function demoData() {
  const names = settings.lang === 'en'
    ? ['Planning', 'Projects', 'Support', 'Documentation', 'Purchasing', 'Training', 'Administration']
    : ['Planificación', 'Proyectos', 'Soporte', 'Documentación', 'Compras', 'Formación', 'Administración'];
  const lists = [...names, 'CREDENCIALES', 'HECHO', 'PANEL DE CONTROL'].map((name, i) => ({name, id: 'l' + i}));
  const now = Date.now();
  const due = days => new Date(now + days * 86400000).toISOString();
  const samples = [
    ['Revisar informe de un proyecto', 'Review project report', 1, 0, 2, due(-1)],
    ['Preparar entrega técnica', 'Prepare technical delivery', 1, 0, 3, due(1)],
    ['Actualizar el calendario', 'Update the calendar', 0, 1, 1, due(1)],
    ['Responder correo', 'Reply to email', 4, 1, 0, due(0.1)],
    ['Preparar un borrador', 'Prepare a draft', 3, 1, 3, due(15)],
    ['Revisar documentación', 'Review documentation', 2, 2, 1, due(3)],
    ['Preparar una consulta', 'Prepare a request', 2, 2, 2, due(20)],
    ['Comparar presupuestos', 'Compare quotes', 4, 3, 0, null],
    ['Revisión de agenda', 'Review the agenda', 6, 2, 0, null],
    ['Valorar un curso', 'Evaluate a course', 5, 3, 0, due(30)],
    ['Tarjeta excluida', 'Excluded card', 7, 0, 1, due(-1)],
  ];
  const codes = ['(8.5,120.25) ', '(9,400) ', '(8.5,120.25) ', '(6,52) ', '(6,400) ',
    '(4.75,52) ', '(4.75,120.25) ', '(2,0) ', '(2,52) '];
  return [lists, samples.map(([es, en, list, priority, effort, due], i) => ({
    id: 'c' + i, name: (codes[i] ?? '') + (settings.lang === 'en' ? en : es), idList: 'l' + list,
    labels: [{name: M.priorities[priority]}, {name: M.efforts[effort]}], due, pos: i,
  }))];
}

function updateLists() {
  const holder = $('list-options');
  holder.replaceChildren();
  for (const list of lists) {
    const label = node('label', 'list-option');
    const input = node('input');
    input.type = 'checkbox';
    input.checked = selection.has(list.id);
    input.addEventListener('change', () => {
      if (input.checked) selection.add(list.id);
      else selection.delete(list.id);
      render();
    });
    label.append(input, document.createTextNode(list.name));
    holder.append(label);
  }
}

function selectAll(value) {
  selection = new Set(value ? lists.map(list => list.id) : []);
  updateLists();
  render();
}

function setMode(value) {
  mode = value;
  if (numeric) titleAxis = mode;
  else labelAxis = mode;
  pages.column = 0;
  $('coordinate-x').setAttribute('aria-pressed', String(mode === 'coordinate'));
  $('effort').setAttribute('aria-pressed', String(mode === 'effort'));
  $('urgency').setAttribute('aria-pressed', String(mode === 'urgency'));
  render();
}

function setClassification(useCoordinates) {
  numeric = useCoordinates;
  $('labels-mode').setAttribute('aria-pressed', String(!numeric));
  $('coordinates-mode').setAttribute('aria-pressed', String(numeric));
  $('coordinate-x').hidden = !numeric;
  $('coordinate-help').hidden = !numeric;
  pages.row = pages.column = 0;
  setMode(numeric ? titleAxis : labelAxis);
}

function pageOf(values, axis) {
  const size = pageSize[axis];
  const last = Math.max(0, Math.ceil(values.length / size) - 1);
  pages[axis] = Math.min(last, Math.max(0, pages[axis]));
  const start = pages[axis] * size;
  const end = Math.min(start + size, values.length);
  $(axis + '-page').hidden = last === 0;
  $('prev-' + axis).disabled = pages[axis] === 0;
  $('next-' + axis).disabled = pages[axis] === last;
  $(axis + '-range').textContent = tr(axis === 'row' ? 'Filas' : 'Columnas') + ' ' + (start + 1) + '–' + end + ' ' + tr('de') + ' ' + values.length;
  return values.slice(start, end);
}

function changePage(axis, step) {
  pages[axis] += step;
  render();
  $('table-wrap').scrollTo(0, 0);
}

function notice(message) {
  $('notice').textContent = tr(message);
  $('notice').hidden = false;
}

function showAccessPrompt() {
  $('trello-access').hidden = false;
  $('trello-key-form').hidden = Boolean(apiKey);
  $('trello-authorize').hidden = !apiKey;
  $('trello-replace-key').hidden = !apiKey;
}

function saveApiKey(event) {
  event.preventDefault();
  const key = $('trello-api-key').value.trim();
  if (!validKey(key)) return;
  try {
    localStorage.setItem(apiKeyStorage, key);
    location.reload();
  } catch {
    notice('No se pudo guardar la clave pública en este navegador.');
  }
}

async function authorizeReading() {
  const button = $('trello-authorize');
  button.disabled = true;
  notice('Confirma el permiso de solo lectura en la ventana de Trello.');
  try {
    const returnUrl = new URL('./trello-auth.html', location.href).href;
    await restApi.authorize({scope: 'read', expiration: '1day', returnUrl});
    await load();
  } catch {
    notice('No se completó la autorización de lectura.');
  } finally {
    button.disabled = false;
  }
}

async function listCards(listId, token) {
  if (!/^[a-f0-9]{24}$/i.test(listId) || !/^[a-z0-9._~-]+$/i.test(token)) {
    throw new Error('Invalid Trello list or authorization');
  }
  const url = new URL('https://api.trello.com/1/lists/' + listId + '/cards');
  url.search = new URLSearchParams({filter: 'open', fields: cardFields, limit: cardPageSize, sort: '-id'});
  const result = [];
  let page;
  do {
    const response = await fetch(url, {
      method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: {Accept: 'application/json', Authorization: 'OAuth oauth_consumer_key="' + apiKey + '", oauth_token="' + token + '"'},
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) showAccessPrompt();
      throw new Error('Trello rejected the list request');
    }
    page = await response.json();
    if (!Array.isArray(page) || page.some(card => card?.idList !== listId)) {
      throw new Error('Unexpected cards in the list response');
    }
    result.push(...page);
    if (page.length < cardPageSize) break;
    const cursor = page.at(-1)?.id;
    if (!/^[a-f0-9]{24}$/i.test(cursor ?? '') || cursor === url.searchParams.get('before')) {
      throw new Error('Invalid card pagination cursor');
    }
    url.searchParams.set('before', cursor);
  } while (true);
  return result;
}

function cardButton(card, formatDate) {
  const button = node('button', 'task');
  button.type = 'button';
  button.append(node('span', 'task-name', card.name), node('span', 'meta', card.list));
  const deadline = card.due && Number.isFinite(Date.parse(card.due))
    ? formatDate.format(new Date(card.due))
    : tr('Sin fecha');
  const effort = card.effort === M.invalidEffort ? tr(card.effort) : shortEffort[M.efforts.indexOf(card.effort)];
  button.append(node('span', 'meta' + (card.urgency === 'Vencidas' ? ' overdue' : ''),
    mode === 'urgency' ? effort + ' · ' + deadline : deadline));
  button.addEventListener('click', async () => {
    if (demo) {
      notice('Ejemplo: en Trello esta tarjeta se abriría directamente.');
      return;
    }
    button.disabled = true;
    try {
      await t.showCard(card.id);
      await t.closeModal();
    } catch {
      notice('No se pudo abrir la tarjeta. Actualiza la matriz e inténtalo de nuevo.');
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

function render() {
  if (!loaded) return;
  const summary = selection.size === lists.length ? tr('Todas las listas') : count(selection.size, 'lista', 'listas');
  $('filter-summary').textContent = selection.size === 1 && lists.length > 1
    ? lists.find(list => selection.has(list.id)).name
    : summary;
  const subtitle = {
    coordinate: 'Coordenadas del título',
    effort: numeric ? 'Y del título × esfuerzo' : 'Prioridad × esfuerzo',
    urgency: numeric ? 'Y del título × urgencia' : 'Prioridad × urgencia',
  };
  $('subtitle').textContent = tr(subtitle[mode]);

  const search = M.norm($('search').value);
  const items = M.tasks(cards, lists, new Date(), settings)
    .filter(card => selection.has(card.listId) && M.norm(card.name).includes(search));
  if (numeric) for (const card of items) card.coordinates = M.coordinates(card.name);
  const stats = $('stats');
  stats.replaceChildren();
  const totals = [
    [items.length, items.length === 1 ? 'tarjeta' : 'tarjetas'],
  ];
  if (numeric) {
    totals.push([items.filter(card => !card.coordinates).length, 'Sin código válido']);
  } else {
    totals.push(
      [items.filter(card => card.priority === M.priorities[0]).length, 'prioritarias'],
      [items.filter(card => card.urgency === 'Vencidas').length, 'vencidas'],
      [items.filter(card => card.urgency === 'Sin fecha').length, 'sin fecha'],
      [items.filter(card => card.priority === M.invalidPriority || card.effort === M.invalidEffort).length, 'con etiquetas por revisar'],
    );
  }
  for (const [total, label] of totals) {
    const stat = node('span');
    stat.append(node('strong', '', String(total)), document.createTextNode(' ' + tr(label)));
    stats.append(stat);
  }

  const grid = numeric ? M.coordinateMatrix(items, mode) : M.matrix(items, mode);
  const rows = numeric ? pageOf(grid.rows, 'row') : grid.rows;
  const cols = numeric ? pageOf(grid.cols, 'column') : grid.cols;
  $('coordinate-pages').hidden = !numeric || (grid.rows.length <= pageSize.row && grid.cols.length <= pageSize.column);
  const table = $('matrix');
  table.replaceChildren();
  table.className = numeric ? 'coordinates' : mode;
  const formatDate = new Intl.DateTimeFormat(settings.lang, {
    timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', year: 'numeric',
  });
  const group = (row, col) => grid.groups.get(row + '|' + col) ?? [];
  const head = node('thead');
  const header = node('tr');
  const corner = node('th', 'corner', numeric ? 'Y ↓ / X →' : tr('PRIORIDAD'));
  corner.scope = 'col';
  header.append(corner);
  cols.forEach((col, i) => {
    const th = node('th', '', tr(mode === 'effort' ? shortEffort[i] : col));
    th.scope = 'col';
    const total = numeric ? grid.columnTotals.get(col) ?? 0 : rows.reduce((sum, row) => sum + group(row, col).length, 0);
    th.append(node('span', 'column-count', count(total, 'tarjeta', 'tarjetas')));
    header.append(th);
  });
  head.append(header);
  table.append(head);

  const body = node('tbody');
  rows.forEach((row, i) => {
    const line = node('tr');
    const th = node('th', 'row-label');
    th.scope = 'row';
    const name = node('span', numeric ? '' : 'priority-' + i, numeric ? tr(row) : undefined);
    if (!numeric) name.append(node('i', 'dot'), document.createTextNode(tr(row)));
    const total = numeric ? grid.rowTotals.get(row) : cols.reduce((sum, col) => sum + group(row, col).length, 0);
    th.append(name, node('span', 'row-count', count(total, 'tarjeta', 'tarjetas')));
    line.append(th);
    cols.forEach((col, j) => {
      const cell = node('td', 'cell' + (!numeric && mode === 'urgency' && j < 2 && i < 2 ? ' urgent' : ''));
      const cards = group(row, col);
      cell.append(node('span', 'cell-count', count(cards.length, 'tarjeta', 'tarjetas')));
      if (cards.length) {
        const stack = node('div', 'cell-stack');
        for (const card of cards) stack.append(cardButton(card, formatDate));
        cell.append(stack);
      }
      line.append(cell);
    });
    body.append(line);
  });
  table.append(body);
}

async function load() {
  const button = $('refresh');
  if (button.disabled) return;
  button.disabled = true;
  $('notice').hidden = true;
  try {
    let active, boardCards;
    if (demo) {
      const [boardLists, demoCards] = demoData();
      active = M.activeLists(boardLists, settings.hidden);
      const allowed = new Set(active.map(list => list.id));
      boardCards = demoCards.filter(card => allowed.has(card.idList));
      notice('Vista de demostración · datos ficticios.');
    } else {
      if (!t) {
        try {
          const stored = localStorage.getItem(apiKeyStorage);
          if (validKey(stored)) apiKey = stored;
        } catch { /* Trello access remains disabled if browser storage is unavailable. */ }
        t = apiKey
          ? window.TrelloPowerUp.iframe({appKey: apiKey, appName: 'Trello Task Matrix', appAuthor: 'JMonrealT'})
          : window.TrelloPowerUp.iframe();
        if (apiKey) restApi = t.getRestApi();
        if (typeof t.get === 'function') {
          const saved = await t.get('board', 'private', settingsKey).catch(() => undefined);
          if (saved) {
            settings = readSettings(saved);
            localize();
          }
        }
      }
      const boardLists = await t.lists('id', 'name');
      if (!Array.isArray(boardLists) || boardLists.some(list => typeof list?.name !== 'string')) {
        throw new Error('Missing Trello list metadata');
      }
      active = M.activeLists(boardLists, settings.hidden);
      $('trello-access').hidden = true;
      const token = active.length ? await restApi?.getToken() : null;
      boardCards = [];
      if (active.length && !token) {
        showAccessPrompt();
        notice('Configura el acceso de solo lectura para ver las tarjetas de las listas permitidas.');
      } else {
        for (const list of active) boardCards.push(...await listCards(list.id, token));
      }
    }
    const previousIds = new Set(lists.map(list => list.id));
    const allowed = new Set(active.map(list => list.id));
    const allSelected = selection.size === previousIds.size;
    selection = loaded && !allSelected
      ? new Set([...allowed].filter(id => selection.has(id)))
      : new Set(allowed);
    lists = active;
    cards = boardCards;
    if (!loaded) updateSettingsForm();
    loaded = true;
    updateLists();
    render();
  } catch {
    cards = [];
    render();
    notice(!demo && !$('trello-access').hidden
      ? 'Trello rechazó el acceso de lectura. Vuelve a autorizarlo.'
      : 'No se han podido leer las tarjetas. Abre la matriz desde el botón de Trello y pulsa Actualizar.');
    if (!loaded) $('stats').textContent = tr('Sin datos');
  } finally {
    button.disabled = false;
  }
}

$('urgency').addEventListener('click', () => setMode('urgency'));
$('effort').addEventListener('click', () => setMode('effort'));
$('coordinate-x').addEventListener('click', () => setMode('coordinate'));
$('labels-mode').addEventListener('click', () => setClassification(false));
$('coordinates-mode').addEventListener('click', () => setClassification(true));
for (const axis of ['row', 'column']) {
  $('prev-' + axis).addEventListener('click', () => changePage(axis, -1));
  $('next-' + axis).addEventListener('click', () => changePage(axis, 1));
}
$('all').addEventListener('click', () => selectAll(true));
$('none').addEventListener('click', () => selectAll(false));
$('search').addEventListener('input', render);
$('refresh').addEventListener('click', load);
$('trello-key-form').addEventListener('submit', saveApiKey);
$('trello-authorize').addEventListener('click', authorizeReading);
$('trello-replace-key').addEventListener('click', () => {
  $('trello-key-form').hidden = false;
  $('trello-api-key').focus();
});
$('settings-form').addEventListener('submit', saveSettings);
function closeFilterOutside(event) {
  const filter = document.querySelector('.filter');
  if (filter.open && !filter.contains(event.target)) filter.open = false;
}
document.addEventListener('click', closeFilterOutside);
document.addEventListener('focusin', closeFilterOutside);
localize();
load();
