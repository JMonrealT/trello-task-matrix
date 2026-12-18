'use strict';

const M = window.MatrixModel;
const $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
const demo = query.get('demo') === '1';
const settingsKey = 'matrixSettings';
const demoColorsKey = 'trello-task-matrix-demo-list-colors';
const {apiKeyStorage, validKey} = MatrixTrelloData;
const validColor = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
const cardFields = 'id,name,shortLink,idList,labels,due,dueComplete,closed,pos';
const categories = [...M.priorities, ...M.efforts];
const timeZone = 'Europe/Madrid';
const initialLanguage = MatrixLocale.language(query.get('lang') || navigator.language);
const staticText = [...document.querySelectorAll('[data-text]')].map(element => [element, element.textContent]);
const shortEffort = ['<1 h', '1–2 h', '2–6 h', '>6 h', M.invalidEffort];
const markerEncodings = {
  urgency: {field: 'effort', categories: M.efforts, weights: [0.08, 0.32, 0.64, 1], legend: 'Punto mayor · más esfuerzo'},
  effort: {field: 'urgency', categories: M.urgency, weights: [1, 0.77, 0.51, 0.29, 0.12, 0], legend: 'Punto mayor · más urgencia'},
};

let t, lists = [], cards = [], selection = new Set(), mode = 'urgency', loaded = false;
let apiKey = '', restApi;
let settings = readSettings();
let compactDateFormat;
let defaultListColors = new Map();
let previewListColors;
let numeric = false, groupByList = false;
let lanes = [], detail, hideTimer;
let scatter = null, fitScatterToData = true;
let legendPosition, legendDrag;
let showScatterLabels = false;

const tr = text => MatrixLocale.translate(settings.lang, text);
const count = (n, singular, plural) => n + ' ' + tr(n === 1 ? singular : plural);
const titleEffort = card => card.coordinates ? Number(card.coordinates.x) : Infinity;

function relativeWeights(values, smallest = 0) {
  const ranks = [...new Set(values.filter(Number.isFinite))].sort((a, b) => a - b);
  return new Map(ranks.map((value, i) => [
    value, ranks.length === 1 ? 1 : smallest + (1 - smallest) * i / (ranks.length - 1),
  ]));
}

function numericPriority(value) {
  const priority = Number(value);
  return priority >= 7 ? 0 : priority >= 5 ? 1 : priority >= 3 ? 2 : 3;
}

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
  const listColors = Object.fromEntries(Object.entries(saved?.listColors ?? {})
    .filter(([, color]) => validColor(color)));
  return {
    lang: ['es', 'en'].includes(saved?.lang) ? saved.lang : initialLanguage,
    labels,
    hidden: Array.isArray(saved?.hidden) ? saved.hidden.filter(name => typeof name === 'string' && name.trim()) : [],
    listColors,
    groupByList: saved?.groupByList === true,
  };
}

function defaultListColor(index) {
  // Convert the HSL palette to hex for native color inputs.
  const hue = ((217 + index * 137.5) % 360) / 30;
  const lightness = 0.43;
  const amplitude = 0.67 * lightness;
  const channel = offset => {
    const position = (offset + hue) % 12;
    const value = lightness - amplitude * Math.max(-1, Math.min(position - 3, 9 - position, 1));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  };
  return '#' + [0, 8, 4].map(channel).join('');
}

function customListColor(id) {
  return (previewListColors ?? settings.listColors)[id];
}

function listColor(id) {
  return customListColor(id) ?? defaultListColors.get(id);
}

function localize() {
  document.documentElement.lang = settings.lang;
  compactDateFormat = new Intl.DateTimeFormat(settings.lang, {
    timeZone, day: 'numeric', month: 'numeric',
  });
  document.title = tr('Matriz de tareas');
  for (const [element, text] of staticText) element.textContent = tr(text);
  $('axis').setAttribute('aria-label', tr('Eje horizontal'));
  $('classification').setAttribute('aria-label', tr('Modo de clasificación'));
  $('search').placeholder = tr('Buscar tarjeta');
  $('matrix').setAttribute('aria-label', tr('Matriz de tareas'));
  $('scatter-chart').setAttribute('aria-label', tr('Dispersión de tarjetas'));
  $('detail-close').setAttribute('aria-label', tr('Cerrar detalle'));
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

function updateListColorFields() {
  previewListColors = undefined;
  $('list-color-settings').hidden = !lists.length;
  const fields = lists.map(list => {
    const field = node('div', 'list-color-field');
    const picker = node('input');
    const hex = node('input', 'list-color-hex');
    picker.type = 'color';
    picker.name = list.id;
    picker.value = listColor(list.id);
    picker.setAttribute('aria-label', list.name);
    hex.type = 'text';
    hex.value = picker.value;
    hex.pattern = '#[A-Fa-f0-9]{6}';
    hex.required = true;
    hex.maxLength = 7;
    hex.spellcheck = false;
    hex.setAttribute('aria-label', tr('Color hexadecimal') + ' · ' + list.name);
    picker.addEventListener('input', () => { hex.value = picker.value; });
    hex.addEventListener('input', () => {
      if (validColor(hex.value)) picker.value = hex.value.toLowerCase();
    });
    field.append(node('span', '', list.name), picker, hex);
    return field;
  });
  $('list-color-options').replaceChildren(...fields);
}

function readListColorFields() {
  const listColors = {...settings.listColors};
  for (const input of $('list-color-options').querySelectorAll('input[type=color]')) {
    if (input.value === defaultListColors.get(input.name)) delete listColors[input.name];
    else listColors[input.name] = input.value;
  }
  return listColors;
}

async function saveSettings(event) {
  event.preventDefault();
  if ($('refresh').disabled) return;
  const button = $('save-settings');
  button.disabled = true;
  const listColors = readListColorFields();
  previewListColors = undefined;
  settings = readSettings({
    lang: $('language').value,
    labels: Object.fromEntries([...$('label-options').querySelectorAll('input')].map((input, i) => [categories[i], input.value])),
    hidden: $('hidden-lists').value.split('\n'),
    listColors,
    groupByList,
  });
  localize();
  render();
  try {
    if (demo) localStorage.setItem(demoColorsKey, JSON.stringify(settings.listColors));
    else await t.set('board', 'private', settingsKey, settings);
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
  $('effort').setAttribute('aria-pressed', String(mode === 'effort'));
  $('urgency').setAttribute('aria-pressed', String(mode === 'urgency'));
  render();
}

function setClassification(useCoordinates) {
  numeric = useCoordinates;
  $('labels-mode').setAttribute('aria-pressed', String(!numeric));
  $('coordinates-mode').setAttribute('aria-pressed', String(numeric));
  render();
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
    await restApi.authorize({scope: 'read', expiration: 'never', returnUrl});
    await load();
  } catch {
    notice('No se completó la autorización de lectura.');
  } finally {
    button.disabled = false;
  }
}

function positionDetail() {
  if (!detail) return;
  const panel = $('card-detail');
  const box = detail.anchor.getBoundingClientRect();
  const gap = 8;
  const left = box.right + gap + panel.offsetWidth <= window.innerWidth
    ? box.right + gap
    : box.left - panel.offsetWidth - gap;
  panel.style.left = Math.max(gap, Math.min(left, window.innerWidth - panel.offsetWidth - gap)) + 'px';
  panel.style.top = Math.max(gap, Math.min(box.top, window.innerHeight - panel.offsetHeight - gap)) + 'px';
}

function closeDetail(restoreFocus = false) {
  clearTimeout(hideTimer);
  const old = detail;
  if (!old) return;
  detail = undefined;
  old.anchor.setAttribute('aria-expanded', 'false');
  if (restoreFocus && old.anchor.isConnected) old.anchor.focus({preventScroll: true});
  // Restoring focus may have triggered a temporary preview.
  if (detail) detail.anchor.setAttribute('aria-expanded', 'false');
  detail = undefined;
  $('card-detail').hidden = true;
}

function hideTemporaryDetail() {
  clearTimeout(hideTimer);
  if (detail && !detail.pinned) hideTimer = setTimeout(() => closeDetail(), 160);
}

function cardUrl(card) {
  const key = card?.shortLink;
  if (!demo && typeof key === 'string' && /^[a-z0-9]{8}$/i.test(key)) {
    return 'https://trello.com/c/' + key;
  }
  return '';
}

function cardControl(card, className, label) {
  const url = cardUrl(card);
  const control = node(url ? 'a' : 'button', className, label);
  if (url) {
    control.href = url;
    control.target = '_blank';
    control.rel = 'noopener noreferrer';
  } else {
    control.type = 'button';
  }
  return control;
}

function orderedCards(cards) {
  const scale = markerEncodings[mode];
  const rank = card => {
    const index = scale.categories.indexOf(card[scale.field]);
    return index < 0 ? scale.categories.length : index;
  };
  return [...cards].sort((a, b) => rank(a) - rank(b));
}

function splitByList(cards) {
  const groups = new Map();
  for (const card of cards) {
    if (!groups.has(card.listId)) groups.set(card.listId, {id: card.listId, name: card.list, cards: []});
    groups.get(card.listId).cards.push(card);
  }
  return [...groups.values()];
}

function showDetail(anchor, card, formatDate, pinned, group = null, groupName = null) {
  clearTimeout(hideTimer);
  if (detail?.pinned && !pinned) return;
  closeDetail();
  detail = {anchor, pinned};
  anchor.setAttribute('aria-expanded', String(pinned));
  $('detail-close').hidden = !pinned;
  const editor = $('detail-open');
  const editUrl = cardUrl(card);
  editor.hidden = !pinned || !card || (!demo && !editUrl);
  editor.href = editUrl || '#card-detail';

  const body = $('detail-body');
  if (card) {
    $('detail-title').textContent = card.name;
    const deadline = card.due && Number.isFinite(Date.parse(card.due))
      ? formatDate.format(new Date(card.due))
      : tr('Sin fecha');
    const effort = numeric ? card.coordinates?.x ?? tr('Sin código válido')
      : card.effort === M.invalidEffort ? tr(card.effort) : shortEffort[M.efforts.indexOf(card.effort)];
    const priority = numeric ? card.coordinates?.y ?? tr('Sin código válido') : tr(card.priority);
    const fields = node('dl', 'detail-fields');
    for (const [label, value] of [
      ['Lista', card.list], ['Prioridad', priority], ['Vencimiento', deadline], ['Esfuerzo', effort],
    ]) fields.append(node('dt', '', tr(label)), node('dd', '', value));
    body.replaceChildren(fields);
  } else {
    $('detail-title').textContent = groupName ?? tr(numeric ? 'Tarjetas en este punto' : 'Tarjetas de esta celda');
    const sections = groupByList && !groupName ? splitByList(group) : [{cards: group}];
    body.replaceChildren();
    for (const section of sections) {
      if (section.name) body.append(node('h3', 'detail-list-title', section.name));
      const list = node('ul', 'detail-list');
      for (const item of section.cards) {
        const row = node('li');
        const link = cardControl(item, 'detail-choice', item.name);
        link.addEventListener('click', () => {
          setTimeout(() => {
            if (detail?.anchor === anchor) showDetail(anchor, item, formatDate, true);
          }, 0);
        });
        row.append(link);
        list.append(row);
      }
      body.append(list);
    }
  }
  $('card-detail').hidden = false;
  positionDetail();
}

function cardButton(card, formatDate) {
  const button = cardControl(card, 'task');
  const color = groupByList ? listColor(card.listId) : numeric ? undefined : customListColor(card.listId);
  if (color) button.style.setProperty('--list-color', color);
  button.setAttribute('aria-label', card.name);
  button.setAttribute('aria-controls', 'card-detail');
  button.setAttribute('aria-expanded', 'false');
  const priority = numeric
    ? card.coordinates && numericPriority(card.coordinates.y)
    : M.priorities.indexOf(card.priority);
  if (priority != null) button.setAttribute('data-priority', String(priority));
  if (!numeric) {
    const encoding = markerEncodings[mode];
    const category = card[encoding.field];
    const weight = encoding.weights[encoding.categories.indexOf(category)];
    button.style.setProperty('--marker-weight', weight ?? 0);
    if (weight == null || category === 'Sin fecha') {
      button.setAttribute('data-marker-unclassified', '');
    }
    const due = Date.parse(card.due);
    if (Number.isFinite(due)) {
      const deadline = node('time', 'task-deadline', compactDateFormat.format(due));
      deadline.setAttribute('datetime', new Date(due).toISOString());
      button.setAttribute('aria-description', tr('Vencimiento') + ': ' + formatDate.format(due));
      button.append(deadline);
    }
  }
  button.append(node('span', 'task-name', M.compactTitle(card.name)));
  button.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') showDetail(button, card, formatDate, false);
  });
  button.addEventListener('pointerleave', hideTemporaryDetail);
  button.addEventListener('focus', () => showDetail(button, card, formatDate, false));
  button.addEventListener('blur', hideTemporaryDetail);
  button.addEventListener('click', event => {
    showDetail(button, card, formatDate, true);
    if (event.detail === 0) $('detail-close').focus({preventScroll: true});
  });
  return button;
}

function cardStack(cards, formatDate) {
  const stack = node('div', 'cell-stack');
  for (const card of cards) {
    const slot = node('div', 'card-slot');
    slot.append(cardButton(card, formatDate));
    stack.append(slot);
  }
  return stack;
}

function clusterButton(cards, formatDate) {
  const button = node('button', 'task-cluster', String(cards.length));
  button.type = 'button';
  button.hidden = true;
  button.setAttribute('aria-controls', 'card-detail');
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', event => {
    showDetail(button, null, formatDate, true, cards);
    if (event.detail === 0) $('detail-close').focus({preventScroll: true});
  });
  return button;
}

function listGroups(cards, formatDate) {
  const container = node('div', 'list-groups');
  const groups = splitByList(cards).map(({id, name, cards}) => {
    const element = node('div', 'list-group');
    element.setAttribute('role', 'group');
    element.setAttribute('aria-label', name);
    element.style.setProperty('--list-color', listColor(id));
    const title = name + ' · ' + cards.length;
    const label = node('span', 'list-group-label', title);
    label.title = name;
    const stack = cardStack(cards, formatDate);
    element.append(label, stack);
    container.append(element);
    return {element, stack, count: cards.length};
  });
  return {container, groups};
}

const groupHeaderHeight = 22;
const groupGap = 4;
const cardRowsHeight = (count, columns, cardHeight) => Math.ceil(count / columns) * cardHeight;
function groupSizes(groups, columns, cardHeight) {
  return groups.map(g => groupHeaderHeight + cardRowsHeight(g.count, columns, cardHeight));
}

function fitStack(stack, count, columns, width, height, cardHeight, aspect) {
  const rows = Math.max(1, Math.floor(height / cardHeight));
  const balanced = Math.round(Math.sqrt(count * Math.max(1, width) / (Math.max(1, height) * aspect)));
  const fitted = Math.min(count, columns, Math.max(Math.ceil(count / rows), balanced));
  stack.style.setProperty('--cell-columns', fitted);
  return count <= columns * rows;
}

function fitMatrix() {
  if (scatter) {
    drawScatter();
    return;
  }
  const stage = $('matrix-wrap');
  const map = $('matrix');
  if (!stage.clientHeight || !lanes.length || !lanes[0].cells.length) return;
  const cells = lanes[0].cells.length;
  const axis = map.firstElementChild.firstElementChild.offsetWidth;
  const width = (stage.clientWidth - axis) / cells - (groupByList ? 16 : 8);
  const budget = stage.clientHeight - map.firstElementChild.offsetHeight - 3 * lanes.length;
  const cellHeaderHeight = groupByList ? 22 : 20;
  const total = sizes => sizes.reduce((sum, size) => sum + size, 0);
  const rowSizes = (columns, height) => lanes.map(lane => Math.max(34, cellHeaderHeight + Math.max(...lane.cells.map(cell =>
    cell.groups
      ? total(groupSizes(cell.groups, columns, height)) + groupGap * (cell.groups.length - 1)
      : cardRowsHeight(cell.count, columns, height)))));

  const labelColumns = Math.max(1, Math.floor(width / 110));
  const labelHeight = 51;
  const labelsFit = width >= 92 && total(rowSizes(labelColumns, labelHeight)) <= budget;
  const markerColumns = Math.max(1, Math.floor(width / 50));
  const markerHeight = 60;
  const roomyMarkers = (groupByList && width >= 50) || total(rowSizes(markerColumns, markerHeight)) <= budget;
  const columns = labelsFit ? labelColumns : roomyMarkers ? markerColumns : Math.max(1, Math.floor(width / 35));
  const cardHeight = labelsFit ? labelHeight : roomyMarkers ? markerHeight : 38;
  const sizes = rowSizes(columns, cardHeight);
  // Grouped rows can grow inside the scrollable matrix to keep their cards visible.
  const clustered = !groupByList && total(sizes) > budget;
  const rowHeight = Math.max(34, Math.floor(budget / lanes.length));
  const aspect = labelsFit ? 2 : 1;

  map.setAttribute('data-density', labelsFit ? 'titles' : 'markers');
  map.toggleAttribute('data-compact-markers', !labelsFit && !roomyMarkers);
  lanes.forEach((lane, i) => {
    lane.element.style.setProperty('--lane-height', (clustered ? rowHeight : sizes[i]) + 'px');
  });
  const laneHeights = lanes.map(lane => clustered ? rowHeight : lane.element.clientHeight);

  lanes.forEach((lane, i) => {
    const height = Math.max(cardHeight, laneHeights[i] - cellHeaderHeight);
    for (const cell of lane.cells) {
      if (cell.stack) {
        const fits = fitStack(cell.stack, cell.count, columns, width, height, cardHeight, aspect);
        if (cell.cluster) {
          cell.stack.hidden = clustered && !fits;
          cell.cluster.hidden = !cell.stack.hidden;
        }
      } else if (cell.groups) {
        const sizes = groupSizes(cell.groups, columns, cardHeight);
        const gaps = groupGap * (sizes.length - 1);
        const spare = Math.max(0, height - total(sizes) - gaps);
        cell.groups.forEach((g, index) => {
          g.element.style.setProperty('--list-height', sizes[index] + 'px');
          const space = sizes[index] - groupHeaderHeight + spare / sizes.length;
          fitStack(g.stack, g.count, columns, width, space, cardHeight, aspect);
        });
      }
    }
  });
  positionDetail();
}

function renderScatter(items, formatDate) {
  lanes = [];
  $('matrix').hidden = true;
  $('scatter-chart').hidden = false;
  const valid = items.filter(card => card.coordinates);
  const invalid = items.filter(card => !card.coordinates);
  const bands = mode === 'urgency' ? M.categoryColumns(valid, mode) : [];
  scatter = {valid, invalid, bands, formatDate, width: 0, height: 0};
  $('scatter-chart').toggleAttribute('data-bands', Boolean(bands.length));
  const headings = $('scatter-bands');
  headings.style.setProperty('--band-count', bands.length);
  headings.replaceChildren(...bands.map(category => {
    const band = node('div', 'scatter-band');
    const total = valid.filter(card => card.urgency === category).length;
    const label = node('span', 'scatter-band-label', tr(category));
    const badge = node('span', 'column-count', String(total));
    badge.setAttribute('aria-label', count(total, 'tarjeta', 'tarjetas'));
    label.append(badge);
    band.append(label);
    return band;
  }));
  $('scatter-empty').hidden = Boolean(valid.length);
  $('scatter-fit').hidden = false;
  $('scatter-fit').disabled = !valid.length;
  $('scatter-fit').setAttribute('aria-pressed', String(fitScatterToData));
  $('scatter-labels-toggle').hidden = false;
  $('scatter-labels-toggle').disabled = !valid.length;
  const review = $('scatter-review');
  review.hidden = !invalid.length;
  review.textContent = tr('Sin código válido') + ' · ' + count(invalid.length, 'tarjeta', 'tarjetas');
  const key = $('scatter-key');
  key.hidden = !valid.length;
  const symbols = groupByList
    ? splitByList(valid).map(group => [group.name, listColor(group.id)])
    : ['7–9', '5–<7', '3–<5', '0–<3'].map((range, index) => [
      tr('Prioridad') + ' ' + range, 'var(--' + ['red', 'orange', 'yellow', 'green'][index] + ')',
    ]);
  $('scatter-key-items').replaceChildren(...symbols.map(([name, color]) => {
    const item = node('li', 'scatter-key-item');
    item.style.setProperty('--list-color', color);
    const text = node('span', '', name);
    text.title = name;
    item.append(text);
    return item;
  }));
  $('scatter-review').parentElement.hidden = !invalid.length;
  drawScatter();
}

function drawScatter() {
  const plane = $('scatter-plane');
  const width = plane.clientWidth, height = plane.clientHeight;
  if (!width || !height || (scatter.width === width && scatter.height === height)) return;
  scatter.width = width;
  scatter.height = height;
  closeDetail();
  const categoric = Boolean(scatter.bands.length);
  const maxDiameter = Math.min(80, Math.max(40, Math.min(width, height) * 0.18));
  const projection = categoric
    ? MatrixScatter.projectUrgency(scatter.valid, scatter.bands, width, height, fitScatterToData, Math.min(34, maxDiameter))
    : MatrixScatter.project(scatter.valid, width, height, fitScatterToData);
  const {marks, xTicks, yTicks} = projection;
  const format = new Intl.NumberFormat(settings.lang, {maximumFractionDigits: 3, useGrouping: false});
  const makeTick = (axis, tick) => {
    const mark = node('div', 'scatter-tick scatter-tick-' + axis);
    mark.style[axis === 'x' ? 'left' : 'bottom'] = (tick.position * 100) + '%';
    mark.append(node('span', '', format.format(tick.value)));
    return mark;
  };
  $('scatter-ticks').replaceChildren(
    ...xTicks.map(tick => makeTick('x', tick)), ...yTicks.map(tick => makeTick('y', tick)),
  );
  const diameter = card => categoric
    ? Math.sqrt(18 ** 2 + (maxDiameter ** 2 - 18 ** 2) * card.markerWeight)
    : 18 + (maxDiameter - 18) * card.markerWeight;
  const hitSize = card => Math.max(24, diameter(card) + 4);
  scatter.anchors = [];
  const scatterCard = (card, x, y, scale = 1) => {
    const control = cardButton(card, scatter.formatDate);
    const hit = hitSize(card) * scale;
    control.style.setProperty('--marker-diameter', (diameter(card) * scale) + 'px');
    control.style.setProperty('--scatter-hit', hit + 'px');
    control.style.setProperty('--scatter-layer', String(Math.round(100 - diameter(card))));
    const label = node('span', 'scatter-task-label');
    const due = Date.parse(card.due);
    const deadline = Number.isFinite(due) ? compactDateFormat.format(due) : tr('Sin fecha');
    const meta = tr('Esfuerzo') + ' ' + format.format(Number(card.coordinates.x)) + ' · ' + deadline;
    label.append(control.querySelector('.task-name'), node('span', 'scatter-task-meta', meta));
    const line = node('span', 'scatter-label-line');
    control.setAttribute('aria-description', meta);
    control.append(label);
    scatter.anchors.push({x, y, radius: hit / 2, control, label, line});
    return control;
  };
  const points = marks.map(({x, y, cards, scale}) => {
    if (cards.length === 1) {
      const control = scatterCard(cards[0], x * width, (1 - y) * height, Math.sqrt(scale ?? 1));
      control.style.left = (x * 100) + '%';
      control.style.bottom = (y * 100) + '%';
      return control;
    }

    const anchorX = x * width, anchorY = (1 - y) * height;
    const orbit = MatrixScatter.orbit(cards.length, width, height, anchorX, anchorY, Math.max(...cards.map(hitSize)));
    const point = node('div', 'scatter-origin');
    point.style.left = anchorX + 'px';
    point.style.top = anchorY + 'px';
    point.setAttribute('role', 'group');
    const coordinates = cards[0].coordinates;
    point.setAttribute('aria-label', tr('Tarjetas en este punto') + ' (' + coordinates.y + ', ' + coordinates.x + ')');

    const dx = orbit.x - anchorX, dy = orbit.y - anchorY;
    if (dx || dy) {
      const tether = node('span', 'scatter-tether');
      tether.setAttribute('aria-hidden', 'true');
      tether.style.width = Math.hypot(dx, dy) + 'px';
      tether.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)';
      point.append(tether);
    }
    for (const radius of orbit.radii) {
      const ring = node('span', 'scatter-ring');
      ring.setAttribute('aria-hidden', 'true');
      ring.style.left = dx + 'px';
      ring.style.top = dy + 'px';
      ring.style.width = ring.style.height = (radius * 2) + 'px';
      point.append(ring);
    }
    cards.forEach((card, index) => {
      const offsetX = dx + orbit.offsets[index].x, offsetY = dy + orbit.offsets[index].y;
      const control = scatterCard(card, anchorX + offsetX, anchorY + offsetY, orbit.scale);
      control.style.left = offsetX + 'px';
      control.style.top = offsetY + 'px';
      point.append(control);
    });
    return point;
  });
  $('scatter-lines').replaceChildren(...scatter.anchors.map(anchor => anchor.line));
  $('scatter-points').replaceChildren(...points);
  positionScatterLegend();
  positionScatterLabels();
}

function positionScatterLegend(x = legendPosition?.x, y = legendPosition?.y) {
  const key = $('scatter-key');
  if (key.hidden) return;
  const plane = $('scatter-plane');
  const maxX = Math.max(0, plane.clientWidth - key.offsetWidth - 4);
  const maxY = Math.max(0, plane.clientHeight - key.offsetHeight - 4);
  const left = Math.min(maxX, Math.max(4, x ?? 8));
  const top = Math.min(maxY, Math.max(4, y ?? maxY - 4));
  key.style.left = left + 'px';
  key.style.top = top + 'px';
  key.style.bottom = 'auto';
  return {x: left, y: top};
}

function positionScatterLabels() {
  if (!showScatterLabels) return;
  const {anchors, width, height} = scatter;
  const key = $('scatter-key');
  const legend = key.hidden ? null : {x: key.offsetLeft, y: key.offsetTop, w: key.offsetWidth, h: key.offsetHeight};
  for (const {control} of anchors) {
    control.style.setProperty('--label-width', Math.min(124, Math.max(82, width * 0.32)) + 'px');
  }
  const metrics = anchors.map(({x, y, radius, label}) => ({
    x, y, radius, labelWidth: label.offsetWidth, labelHeight: label.offsetHeight,
  }));
  MatrixScatter.placeLabels(metrics, width, height, legend).forEach(({x, y, w, h}, index) => {
    const anchor = anchors[index];
    const dx = Math.max(x, Math.min(x + w, anchor.x)) - anchor.x;
    const dy = Math.max(y, Math.min(y + h, anchor.y)) - anchor.y;
    const style = anchor.control.style;
    style.setProperty('--label-x', (x - anchor.x) + 'px');
    style.setProperty('--label-y', (y - anchor.y) + 'px');
    const line = anchor.line.style;
    line.left = anchor.x + 'px';
    line.top = anchor.y + 'px';
    line.width = Math.max(0, Math.hypot(dx, dy) - anchor.radius) + 'px';
    line.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad) translateX(' + anchor.radius + 'px)';
  });
}

function render() {
  if (!loaded) return;
  const summary = selection.size === lists.length ? tr('Todas las listas') : count(selection.size, 'lista', 'listas');
  $('filter-summary').textContent = selection.size === 1 && lists.length > 1
    ? lists.find(list => selection.has(list.id)).name
    : summary;
  $('subtitle').textContent = tr(mode === 'effort' ? 'Prioridad × esfuerzo' : 'Prioridad × urgencia');

  const search = M.norm($('search').value);
  const items = M.tasks(cards, lists, new Date(), settings)
    .filter(card => selection.has(card.listId) && M.norm(card.name).includes(search));
  if (numeric) {
    for (const card of items) card.coordinates = M.coordinates(card.name);
    const valid = items.filter(card => card.coordinates);
    if (mode === 'urgency') {
      const highestEffort = valid.reduce((maximum, card) => Math.max(maximum, titleEffort(card)), 0);
      for (const card of valid) card.markerWeight = highestEffort ? titleEffort(card) / highestEffort : 0;
    } else {
      const urgencyValue = card => -Date.parse(card.due);
      const weights = relativeWeights(valid.map(urgencyValue), 0.18);
      for (const card of valid) card.markerWeight = weights.get(urgencyValue(card)) ?? 0;
    }
  }
  const stats = $('stats');
  stats.replaceChildren();
  const totals = [
    [items.length, items.length === 1 ? 'tarjeta' : 'tarjetas'],
  ];
  if (!numeric) {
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
  stats.append(node('span', 'size-legend', tr(markerEncodings[mode].legend)));

  closeDetail();
  const formatDate = new Intl.DateTimeFormat(settings.lang, {
    timeZone, day: 'numeric', month: 'short', year: 'numeric',
  });
  if (numeric) {
    renderScatter(items, formatDate);
    return;
  }

  scatter = null;
  $('scatter-chart').hidden = true;
  $('scatter-fit').hidden = true;
  $('scatter-labels-toggle').hidden = true;
  const {rows, cols, groups} = M.matrix(items, mode);
  const map = $('matrix');
  map.hidden = false;
  map.replaceChildren();
  map.className = 'matrix';
  map.style.setProperty('--columns', Math.max(1, cols.length));
  const group = (row, col) => groups.get(row + '|' + col) ?? [];
  const countNode = (className, total) => {
    const badge = node('span', className, String(total));
    badge.setAttribute('aria-label', count(total, 'tarjeta', 'tarjetas'));
    return badge;
  };
  const header = node('div', 'matrix-head');
  header.setAttribute('role', 'row');
  const corner = node('div', 'matrix-heading corner', tr('PRIORIDAD'));
  corner.setAttribute('role', 'columnheader');
  header.append(corner);
  cols.forEach((col, i) => {
    const heading = node('div', 'matrix-heading', tr(mode === 'effort' ? shortEffort[i] : col));
    heading.setAttribute('role', 'columnheader');
    const total = rows.reduce((sum, row) => sum + group(row, col).length, 0);
    heading.append(countNode('column-count', total));
    header.append(heading);
  });
  map.append(header);

  lanes = rows.map((row, i) => {
    const lane = node('div', 'matrix-row');
    lane.setAttribute('role', 'row');
    const heading = node('div', 'row-label');
    heading.setAttribute('role', 'rowheader');
    const name = node('span', 'priority-' + i);
    name.append(node('i', 'dot'));
    name.append(document.createTextNode(tr(row)));
    const total = cols.reduce((sum, col) => sum + group(row, col).length, 0);
    heading.append(name, countNode('row-count', total));
    lane.append(heading);
    const cells = cols.map((col, j) => {
      const cell = node('div', 'matrix-cell' + (mode === 'urgency' && j < 2 && i < 2 ? ' urgent' : ''));
      cell.setAttribute('role', 'cell');
      const cards = orderedCards(group(row, col));
      const badge = countNode('cell-count' + (cards.length ? '' : ' sr-only'), cards.length);
      cell.append(badge);
      const contents = {count: cards.length};
      if (cards.length) {
        if (groupByList) {
          Object.assign(contents, listGroups(cards, formatDate));
          cell.append(contents.container);
        } else {
          contents.stack = cardStack(cards, formatDate);
          cell.append(contents.stack);
        }
      }
      if (!groupByList && cards.length > 1) {
        const cluster = clusterButton(cards, formatDate);
        cluster.setAttribute('aria-label', count(cards.length, 'tarjeta', 'tarjetas') + ' · ' + tr(row) + ' · ' + tr(col));
        contents.cluster = cluster;
        cell.append(cluster);
      }
      lane.append(cell);
      return contents;
    });
    map.append(lane);
    return {element: lane, cells};
  });
  fitMatrix();
}

async function load() {
  const button = $('refresh');
  if (button.disabled) return;
  button.disabled = true;
  $('notice').hidden = true;
  try {
    let active, boardLists, boardCards;
    if (demo) {
      if (!loaded) {
        try {
          const listColors = JSON.parse(localStorage.getItem(demoColorsKey));
          settings = readSettings({...settings, listColors});
        } catch { /* The demo can run without browser storage. */ }
      }
      const [demoLists, demoCards] = demoData();
      boardLists = demoLists;
      active = M.activeLists(boardLists, settings.hidden);
      const allowed = new Set(active.map(list => list.id));
      boardCards = demoCards.filter(card => allowed.has(card.idList));
      notice('Vista de demostración · datos ficticios.');
    } else {
      if (!t) {
        apiKey = MatrixTrelloData.publicKey();
        t = apiKey
          ? window.TrelloPowerUp.iframe({appKey: apiKey, appName: 'Trello Task Matrix', appAuthor: 'JMonrealT'})
          : window.TrelloPowerUp.iframe();
        if (apiKey) restApi = t.getRestApi();
        if (typeof t.get === 'function') {
          const saved = await t.get('board', 'private', settingsKey).catch(() => undefined);
          if (saved) {
            settings = readSettings(saved);
            setGrouping(settings.groupByList);
            localize();
          }
        }
      }
      boardLists = await MatrixTrelloData.boardLists(t);
      active = M.activeLists(boardLists, settings.hidden);
      $('trello-access').hidden = true;
      const token = active.length ? await restApi?.getToken() : null;
      boardCards = [];
      if (active.length && !token) {
        showAccessPrompt();
        notice('Configura el acceso de solo lectura para ver las tarjetas de las listas permitidas.');
      } else {
        for (const list of active) {
          boardCards.push(...await MatrixTrelloData.listCards(list.id, apiKey, token, cardFields));
        }
      }
    }
    const previousIds = new Set(lists.map(list => list.id));
    const allowed = new Set(active.map(list => list.id));
    const allSelected = selection.size === previousIds.size;
    selection = loaded && !allSelected
      ? new Set([...allowed].filter(id => selection.has(id)))
      : new Set(allowed);
    lists = active;
    defaultListColors = new Map(M.activeLists(boardLists).map((list, index) => [list.id, defaultListColor(index)]));
    cards = boardCards;
    if (!loaded) updateSettingsForm();
    updateListColorFields();
    loaded = true;
    updateLists();
    render();
  } catch (error) {
    if (!demo && error.status === 401) {
      // The SDK reuses a stored token during authorization, even after Trello rejects it.
      await restApi.clearToken().catch(() => undefined);
    }
    if (!demo && (error.status === 401 || error.status === 403)) showAccessPrompt();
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
const legendHandle = $('scatter-key-handle');
legendHandle.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  const key = $('scatter-key');
  legendDrag = {id: event.pointerId, x: event.clientX - key.offsetLeft, y: event.clientY - key.offsetTop};
  legendHandle.setPointerCapture(event.pointerId);
});
legendHandle.addEventListener('pointermove', event => {
  if (legendDrag?.id !== event.pointerId) return;
  legendPosition = positionScatterLegend(event.clientX - legendDrag.x, event.clientY - legendDrag.y);
});
legendHandle.addEventListener('lostpointercapture', event => {
  if (legendDrag?.id !== event.pointerId) return;
  legendDrag = null;
  if (scatter) positionScatterLabels();
});
legendHandle.addEventListener('keydown', event => {
  const step = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key];
  if (!step) return;
  event.preventDefault();
  const key = $('scatter-key');
  legendPosition = positionScatterLegend(key.offsetLeft + step[0] * 16, key.offsetTop + step[1] * 16);
  positionScatterLabels();
});
$('scatter-labels-toggle').addEventListener('click', event => {
  showScatterLabels = !showScatterLabels;
  event.currentTarget.setAttribute('aria-pressed', String(showScatterLabels));
  $('scatter-points').toggleAttribute('data-show-labels', showScatterLabels);
  $('scatter-lines').hidden = !showScatterLabels;
  positionScatterLabels();
});
$('scatter-fit').addEventListener('click', () => {
  fitScatterToData = !fitScatterToData;
  render();
});
$('scatter-review').addEventListener('click', event => {
  if (!scatter?.invalid.length) return;
  showDetail($('scatter-review'), null, scatter.formatDate, true, scatter.invalid, tr('Sin código válido'));
  if (event.detail === 0) $('detail-close').focus({preventScroll: true});
});
function setGrouping(value) {
  groupByList = value;
  $('group-lists').setAttribute('aria-pressed', String(value));
}

$('group-lists').addEventListener('click', () => {
  setGrouping(!groupByList);
  render();
});
$('labels-mode').addEventListener('click', () => setClassification(false));
const codeButton = $('coordinates-mode');
const codeControl = $('code-control');
codeButton.addEventListener('click', () => setClassification(true));
codeControl.addEventListener('pointerenter', () => codeControl.removeAttribute('data-help-dismissed'));
codeControl.addEventListener('pointerleave', () => {
  if (document.activeElement !== codeButton) codeControl.removeAttribute('data-pointer-focus');
});
codeButton.addEventListener('focus', () => {
  codeControl.removeAttribute('data-help-dismissed');
  codeControl.setAttribute('data-help-focused', '');
});
codeButton.addEventListener('pointerdown', () => codeControl.setAttribute('data-pointer-focus', ''));
codeButton.addEventListener('blur', () => {
  codeControl.removeAttribute('data-help-focused');
  codeControl.removeAttribute('data-pointer-focus');
});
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
$('list-color-options').addEventListener('input', event => {
  if (event.target.type === 'text' && !validColor(event.target.value)) return;
  previewListColors = readListColorFields();
  render();
});
$('settings').addEventListener('toggle', () => {
  if ($('settings').open || !previewListColors) return;
  updateListColorFields();
  render();
});

function closeFilterOutside(event) {
  const filter = document.querySelector('.filter');
  if (filter.open && !filter.contains(event.target)) filter.open = false;
}
document.addEventListener('click', closeFilterOutside);
document.addEventListener('focusin', closeFilterOutside);
$('detail-open').addEventListener('click', event => {
  if (demo) {
    event.preventDefault();
    notice('Ejemplo: en Trello esta tarjeta se abriría directamente.');
  }
});
$('detail-close').addEventListener('click', () => closeDetail(true));
$('card-detail').addEventListener('pointerenter', () => clearTimeout(hideTimer));
$('card-detail').addEventListener('pointerleave', hideTemporaryDetail);
$('matrix-wrap').addEventListener('scroll', positionDetail);
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  codeControl.setAttribute('data-help-dismissed', '');
  if (detail) {
    event.stopPropagation();
    closeDetail(detail.pinned);
  }
});
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(fitMatrix).observe($('matrix-wrap'));
}

localize();
load();
