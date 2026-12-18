'use strict';

const $ = id => document.getElementById(id);
const model = window.MatrixModel;
const data = MatrixTrelloData;
const apiKey = data.publicKey();
const cardFields = 'id,idList,labels,due,dueComplete,closed';
const refreshInterval = 90_000;
const t = apiKey && window.TrelloPowerUp?.iframe({
  appKey: apiKey, appName: 'Trello Task Matrix', appAuthor: 'JMonrealT',
});
const rest = t && t.getRestApi();
const refresh = $('dashboard-refresh');
const authorize = $('dashboard-authorize');
const status = $('dashboard-status');
const texts = [...document.querySelectorAll('[data-text]')].map(element => [element, element.textContent]);
let lang = MatrixLocale.language(navigator.language), lastRead, loading = false;
const tr = text => MatrixLocale.translate(lang, text);
const countIds = ['overdue', 'today', 'this-week', 'high-priority', 'undated'];

function localize() {
  document.documentElement.lang = lang;
  document.title = tr('Panel de control');
  for (const [element, text] of texts) element.textContent = tr(text);
  $('dashboard-metrics').setAttribute('aria-label', tr('Recuentos de las listas permitidas'));
}

function displayCounts(tasks) {
  const counts = [
    tasks.filter(card => card.urgency === 'Vencidas').length,
    tasks.filter(card => card.urgency === 'Hoy').length,
    tasks.filter(card => card.urgency === 'Esta semana').length,
    tasks.filter(card => card.priority === model.priorities[0]).length,
    tasks.filter(card => card.urgency === 'Sin fecha').length,
  ];
  const format = new Intl.NumberFormat(lang);
  countIds.forEach((id, index) => { $(id).textContent = format.format(counts[index]); });
}

function updateStatus(message) {
  const stamp = lastRead && new Intl.DateTimeFormat(lang, {timeStyle: 'short'}).format(lastRead);
  const updated = stamp ? tr('Última actualización') + ' · ' + stamp : '';
  status.textContent = [message && tr(message), updated].filter(Boolean).join(' · ');
}

function needsAccess() {
  lastRead = undefined;
  countIds.forEach(id => { $(id).textContent = '—'; });
  authorize.hidden = false;
  updateStatus('Configura el acceso de solo lectura para ver las tarjetas de las listas permitidas.');
}

async function loadCounts() {
  if (!t || loading) return;
  loading = true;
  refresh.disabled = true;
  try {
    const settings = await t.get('board', 'private', 'matrixSettings') ?? {};
    if (['es', 'en'].includes(settings.lang) && settings.lang !== lang) {
      lang = settings.lang;
      localize();
    }
    const lists = await data.boardLists(t);
    const hidden = Array.isArray(settings.hidden) ? settings.hidden.filter(name => typeof name === 'string') : [];
    const active = model.activeLists(lists, hidden);
    const token = active.length ? await rest.getToken() : null;
    if (active.length && !token) {
      needsAccess();
      return;
    }
    authorize.hidden = true;
    const cards = [];
    for (const list of active) cards.push(...await data.listCards(list.id, apiKey, token, cardFields));
    lastRead = new Date();
    displayCounts(model.tasks(cards, active, lastRead, {labels: settings.labels ?? {}}));
    updateStatus();
  } catch (error) {
    if (error?.status === 401) await rest.clearToken().catch(() => undefined);
    if (error?.status === 401 || error?.status === 403) needsAccess();
    else updateStatus('No se pudieron actualizar los recuentos.');
  } finally {
    loading = false;
    refresh.disabled = false;
  }
}

authorize.addEventListener('click', async () => {
  authorize.disabled = true;
  try {
    const returnUrl = new URL('./trello-auth.html', location.href).href;
    await rest.authorize({scope: 'read', expiration: 'never', returnUrl});
    await loadCounts();
  } catch {
    updateStatus('No se completó la autorización de lectura.');
  } finally {
    authorize.disabled = false;
  }
});
refresh.addEventListener('click', loadCounts);
localize();
if (t) {
  loadCounts();
  setInterval(() => {
    if (!document.hidden) loadCounts();
  }, refreshInterval);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (!lastRead || Date.now() - lastRead >= refreshInterval)) loadCounts();
  });
} else {
  refresh.hidden = true;
  updateStatus('Configura una vez la clave pública desde Matriz.');
}
