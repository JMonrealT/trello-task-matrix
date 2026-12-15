const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

const site = 'http://trello-matrix.test';
const files = new Set(['index.html', 'matrix.html', 'matrix.css', 'locale.js', 'connector.js', 'model.js', 'matrix.js']);
const sdk = `
  let savedSettings;
  window.TrelloPowerUp = {
    initialize: capabilities => { window.capabilities = capabilities; },
    iframe: () => ({
      lists: async () => [
        {id:'1',name:'Planning'}, {id:'2',name:'Credentials'},
        {id:'3',name:'Support'}, {id:'4',name:'Hecho'}, {id:'5',name:'Panel de control'},
      ],
      cards: async () => [
        {id:'C1',name:'Visible card',idList:'1',labels:[{name:'PRIORITARIO'},{name:'Tarea (<1h)'}]},
        {id:'C2',name:'Hidden credentials',idList:'2',labels:[]},
        {id:'C3',name:'Custom priority card',idList:'3',labels:[{name:'High impact'}]},
        {id:'C4',name:'Hidden completed card',idList:'4',labels:[]},
        {id:'C5',name:'Hidden control card',idList:'5',labels:[]},
      ],
      get: async () => savedSettings,
      set: async (scope, visibility, key, value) => {
        if (scope !== 'board' || visibility !== 'private' || key !== 'matrixSettings') {
          throw new Error('Unexpected storage location');
        }
        localStorage.setItem(key, JSON.stringify(value));
        savedSettings = value;
      },
      showCard: async id => { window.opened = id; },
      closeModal: async () => { window.modalClosed = true; },
    }),
  };
  savedSettings = JSON.parse(localStorage.getItem('matrixSettings') ?? 'null');
`;

async function serve(context, sdkBody) {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    const filename = url.pathname.slice(1);
    if (url.origin === site && files.has(filename)) {
      return route.fulfill({ path: path.join(__dirname, '..', filename) });
    }
    if (url.origin === 'https://p.trellocdn.com' && sdkBody) {
      return route.fulfill({ contentType: 'application/javascript', body: sdkBody });
    }
    return route.abort();
  });
}

(async () => {
  const options = process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {};
  const browser = await chromium.launch({ ...options, headless: true });
  const errors = [];
  try {
    const demo = await browser.newContext({ viewport: {width: 1440, height: 1000}, colorScheme: 'light', locale: 'es-ES' });
    await serve(demo);
    const page = await demo.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(site + '/matrix.html?demo=1');
    await page.locator('.task').first().waitFor();
    assert.equal(await page.locator('.task').count(), 10);
    assert.equal(await page.locator('thead th').count(), 7);

    const counts = async selector => (await page.locator(selector).allTextContents())
      .reduce((sum, text) => sum + parseInt(text, 10), 0);
    for (const selector of ['.cell-count', '.row-count', '.column-count']) assert.equal(await counts(selector), 10);
    await page.getByRole('button', {name: 'Esfuerzo'}).click();
    assert.equal(await page.locator('thead th').count(), 5);
    for (const selector of ['.cell-count', '.row-count', '.column-count']) assert.equal(await counts(selector), 10);

    await page.locator('#filter-summary').click();
    await page.getByRole('button', {name: 'Ninguna'}).click();
    assert.equal(await page.locator('.task').count(), 0);
    await page.getByLabel('Planificación', {exact: true}).check();
    await page.getByLabel('Proyectos', {exact: true}).check();
    assert.equal(await page.locator('.task').count(), 3);
    await page.getByRole('searchbox').fill('tecnica');
    assert.equal(await page.locator('.task').count(), 1);
    for (const selector of ['.cell-count', '.row-count', '.column-count']) assert.equal(await counts(selector), 1);
    await page.getByRole('searchbox').fill('sin coincidencia');
    assert.equal(await page.locator('.task').count(), 0);
    await page.getByRole('searchbox').fill('');
    await page.locator('.task').first().click();
    assert.match(await page.locator('#notice').textContent(), /Ejemplo/);
    await page.locator('#filter-summary').click();
    await page.getByRole('button', {name: 'Todas', exact: true}).click();
    await page.getByRole('button', {name: 'Código en título'}).click();
    assert.equal(await page.getByRole('button', {name: 'Esfuerzo'}).isVisible(), false);
    assert.equal(await page.locator('.task').count(), 10);
    assert.equal(await page.locator('.cell').filter({hasText: /Revisar informe/}).locator('.task').count(), 2);
    for (const selector of ['.cell-count', '.row-count', '.column-count']) assert.equal(await counts(selector), 10);
    assert.match(await page.locator('.row-label').first().innerText(), /^9/);
    assert.match(await page.locator('thead th').nth(1).innerText(), /^0/);
    await page.getByRole('button', {name: 'Etiquetas', exact: true}).click();
    assert.equal(await page.getByRole('button', {name: 'Esfuerzo'}).getAttribute('aria-pressed'), 'true');

    if (process.env.MATRIX_SCREENSHOT) {
      await page.goto(site + '/matrix.html?demo=1');
      await page.locator('.task').first().waitFor();
      await page.screenshot({path: process.env.MATRIX_SCREENSHOT, fullPage: true});
    }

    const integration = await browser.newContext({ locale: 'en-US' });
    await serve(integration, sdk);
    const live = await integration.newPage();
    live.on('pageerror', error => errors.push(error.message));
    await live.goto(site + '/index.html');
    const result = await live.evaluate(async () => {
      const t = {getContext: () => ({locale: 'en-US'}), modal: async options => options};
      const [button] = window.capabilities['board-buttons'](t);
      return {text: button.text, modal: await button.callback(t)};
    });
    assert.equal(result.text, 'Matrix');
    assert.deepEqual(result.modal, {url: './matrix.html', title: 'Task matrix', fullscreen: true});

    await live.goto(site + '/matrix.html');
    await live.locator('.task').first().waitFor();
    assert.equal(await live.locator('html').getAttribute('lang'), 'en');
    assert.equal(await live.locator('.task').count(), 2);

    await live.getByText('Settings', {exact: true}).click();
    await live.getByLabel('Important', {exact: true}).fill('High impact');
    await live.getByRole('button', {name: 'Save', exact: true}).click();
    await live.getByText('Settings saved.', {exact: true}).waitFor();
    await live.locator('.row-label').filter({hasText: 'Check priority'}).waitFor({state: 'detached'});
    assert.match(await live.locator('tr').filter({hasText: 'Custom priority card'}).innerText(), /^Important/);

    await live.getByLabel('Additional lists to exclude, one per line').fill('Support');
    await live.getByLabel('Language', {exact: true}).selectOption('es');
    await live.getByRole('button', {name: 'Save', exact: true}).click();
    await live.getByText('Configuración guardada.', {exact: true}).waitFor();
    await live.reload();
    await live.getByRole('button', {name: /Visible card/}).waitFor();
    assert.equal(await live.locator('html').getAttribute('lang'), 'es');
    assert.equal(await live.locator('.task').count(), 1);
    await live.locator('.task').click();
    await live.waitForFunction(() => window.opened === 'C1' && window.modalClosed === true);
    assert.deepEqual(errors, []);
    console.log('OK: Chrome, prueba local sin red, conector, ambos ejes, recuentos, filtros, búsqueda, idioma, configuración y navegación con SDK simulado.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
