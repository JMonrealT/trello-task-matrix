const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

const site = 'http://trello-matrix.test';
const files = new Set(['index.html', 'matrix.html', 'matrix.css', 'locale.js', 'connector.js', 'model.js', 'scatter.js', 'matrix.js', 'trello-auth.html', 'trello-auth.js', 'trello-data.js', 'dashboard.html', 'dashboard.js']);
const listId = n => String(n).padStart(24, '0');
const publicKey = 'a'.repeat(32);
const apiRequests = [];
let dashboardDue;
let dashboardFailure = false;
let invalidMatrixToken = false;
const sdk = `
  let savedSettings;
  window.TrelloPowerUp = {
    initialize: capabilities => { window.capabilities = capabilities; },
    iframe: () => ({
      lists: async (...fields) => {
        if (fields.join(',') !== 'id,name') throw new Error('List metadata must omit cards');
        return [
          {id:'${listId(1)}',name:'Planning'}, {id:'${listId(2)}',name:'CREDENCIALES'},
          {id:'${listId(3)}',name:'Support'}, {id:'${listId(4)}',name:'HECHO'}, {id:'${listId(5)}',name:'PANEL DE CONTROL'},
        ];
      },
      getRestApi: () => ({
        getToken: async () => sessionStorage.getItem('mock-authorization'),
        clearToken: async () => sessionStorage.removeItem('mock-authorization'),
        authorize: async options => {
          if (options.scope !== 'read' || options.expiration !== 'never') throw new Error('Unexpected authorization');
          if (options.returnUrl !== new URL('./trello-auth.html', location.href).href) throw new Error('Unexpected callback');
          const popup = window.open(options.returnUrl + '#token=mock-token', 'mock-authorization');
          await new Promise((resolve,reject) => {
            function receive(event) {
              if (event.source !== popup || event.origin !== location.origin) return;
              window.removeEventListener('message', receive);
              if (event.data !== 'mock-token') return reject(new Error('Missing callback token'));
              sessionStorage.setItem('mock-authorization', event.data);
              resolve();
            }
            window.addEventListener('message', receive);
          });
        },
      }),
      get: async () => savedSettings,
      set: async (scope, visibility, key, value) => {
        if (scope !== 'board' || visibility !== 'private' || key !== 'matrixSettings') {
          throw new Error('Unexpected storage location');
        }
        localStorage.setItem(key, JSON.stringify(value));
        savedSettings = value;
      },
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
    if (url.origin === 'https://api.trello.com') {
      apiRequests.push({path:url.pathname, method:route.request().method(), fields:url.searchParams.get('fields'),
        search:url.search, authorization:route.request().headers().authorization});
      const cards = {
        [listId(1)]: {id:'C1',shortLink:'Card0001',name:'Visible card',idList:listId(1),labels:[{name:'PRIORITARIO'},{name:'Tarea (<1h)'}]},
        [listId(3)]: {id:'C3',shortLink:'Card0003',name:'Custom priority card',idList:listId(3),labels:[{name:'High impact'}]},
      };
      const card = cards[filename.split('/')[2]];
      if (!card || url.pathname !== '/1/lists/' + card.idList + '/cards') return route.abort();
      if (url.searchParams.get('fields') === 'id,idList,labels,due,dueComplete,closed') {
        if (dashboardFailure) return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':site}});
        card.due = dashboardDue;
      } else if (invalidMatrixToken) {
        return route.fulfill({status:401,headers:{'Access-Control-Allow-Origin':site}});
      }
      return route.fulfill({ json:[card], headers:{'Access-Control-Allow-Origin':site} });
    }
    if (url.origin === 'https://trello.com' && url.pathname === '/c/Card0001') {
      return route.fulfill({ contentType:'text/html', body:'<title>Editable Trello card</title><textarea aria-label="Description"></textarea>' });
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
    assert.equal(await page.locator('.matrix-head .matrix-heading').count(), 7);
    const layout = await demo.newPage();
    await layout.setViewportSize({width:1680,height:1000});
    await layout.goto(site + '/matrix.html?demo=1');
    await layout.locator('.task').first().waitFor();
    const code = layout.getByRole('button',{name:'Código',exact:true});
    const codeHelp = layout.locator('#coordinate-help');
    assert.equal(await codeHelp.isVisible(),false);
    await code.hover();
    await codeHelp.waitFor();
    assert.match(await codeHelp.textContent(), /\(8\.5,120\.25\) Preparar informe/);
    assert.equal(await code.getAttribute('aria-pressed'),'false');
    await layout.mouse.move(0,0);
    await codeHelp.waitFor({state:'hidden'});
    await layout.getByRole('button',{name:'Etiquetas',exact:true}).press('Tab');
    await codeHelp.waitFor();
    await layout.keyboard.press('Escape');
    await codeHelp.waitFor({state:'hidden'});
    const settingsToggle = layout.locator('.controls #settings > summary');
    const refresh = layout.getByRole('button',{name:'Actualizar',exact:true});
    assert.ok(Math.abs((await settingsToggle.boundingBox()).y - (await refresh.boundingBox()).y) < 1);
    await settingsToggle.click();
    await layout.getByLabel('Idioma',{exact:true}).waitFor();
    await settingsToggle.click();
    assert.equal(await layout.getByLabel('Idioma',{exact:true}).isVisible(),false);
    const inspectCell = () => layout.locator('.cell-stack').filter({hasText:'Revisar informe'}).evaluate(stack => {
      const {x, y, width, height} = stack.getBoundingClientRect();
      const points = [...stack.querySelectorAll('.task')].map(card => {
        const box = card.getBoundingClientRect();
        return {x:(box.x + box.width/2 - x)/width, y:(box.y + box.height/2 - y)/height};
      });
      return points;
    });
    const [center] = await inspectCell();
    assert.ok(Math.abs(center.x - 0.5) < 0.03 && Math.abs(center.y - 0.5) < 0.03);
    await layout.evaluate(() => {
      const sample = cards[0];
      cards = cards.concat(Array.from({length:8},(_, i)=>({...sample,id:'layout-'+i,name:'Distribución de prueba '+i})));
      render();
    });
    const positions = await inspectCell();
    assert.equal(positions.length,9);
    assert.ok(Math.max(...positions.map(point=>point.x)) - Math.min(...positions.map(point=>point.x)) > 0.25);
    assert.ok(Math.max(...positions.map(point=>point.y)) - Math.min(...positions.map(point=>point.y)) > 0.45);
    await layout.evaluate(() => {
      const fixture = (name, effort, list, due = null) => ({
        id:name,name,idList:'l'+list,labels:[{name:M.priorities[0]},{name:M.efforts[effort]}],due,
      });
      cards = [
        fixture('Pesada sin fecha',3,1), fixture('Intermedia sin fecha',1,0), fixture('Ligera sin fecha',0,0),
        fixture('Ligera con fecha lejana',0,0,new Date(Date.now()+20*86400000).toISOString()),
        fixture('Ligera vencida',0,1,new Date(Date.now()-86400000).toISOString()),
      ];
      render();
    });
    const namesIn = scope => scope.locator('.task').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')));
    const effortCell = layout.locator('.matrix-cell').filter({hasText:'Intermedia sin fecha'});
    assert.deepEqual(await namesIn(effortCell), ['Ligera sin fecha','Intermedia sin fecha','Pesada sin fecha']);
    await layout.getByRole('button',{name:'Agrupar por lista'}).click();
    const planning = effortCell.getByRole('group',{name:'Planificación',exact:true});
    const projects = effortCell.getByRole('group',{name:'Proyectos',exact:true});
    assert.deepEqual(await namesIn(planning), ['Ligera sin fecha','Intermedia sin fecha']);
    assert.deepEqual(await namesIn(projects), ['Pesada sin fecha']);
    const listColor = group => group.evaluate(node => getComputedStyle(node).getPropertyValue('--list-color').trim());
    assert.match(await listColor(planning), /^#[a-f0-9]{6}$/);
    assert.notEqual(await listColor(planning), await listColor(projects));
    await layout.getByRole('button',{name:'Esfuerzo',exact:true}).click();
    const urgencyCell = layout.locator('.matrix-cell').filter({hasText:'Ligera vencida'});
    assert.deepEqual(await namesIn(urgencyCell), ['Ligera vencida','Ligera con fecha lejana','Ligera sin fecha']);
    await layout.getByRole('button',{name:'Agrupar por lista'}).click();
    assert.equal(await layout.getByRole('button',{name:'Agrupar por lista'}).getAttribute('aria-pressed'),'false');
    assert.equal(await urgencyCell.locator('.list-group').count(),0);
    assert.deepEqual(await namesIn(urgencyCell), ['Ligera vencida','Ligera con fecha lejana','Ligera sin fecha']);
    await layout.setViewportSize({width:780,height:530});
    await layout.evaluate(() => {
      const sample = cards[0];
      cards = Array.from({length:56}, (_, i) => ({
        ...sample, id:'dense'+i, name:'Tarjeta agrupada '+i, idList:'l'+(i % 7),
      }));
      render();
    });
    await layout.getByRole('button',{name:'Agrupar por lista'}).click();
    const grouped = layout.locator('.matrix-cell').filter({has:layout.locator('.list-group')});
    assert.equal(await grouped.locator('.list-group').count(),7);
    assert.equal(await grouped.locator('.task:visible').count(),56);
    assert.equal(await layout.locator('#matrix').getAttribute('data-density'),'markers');
    assert.ok(await layout.locator('#matrix-wrap').evaluate(element=>element.scrollHeight > element.clientHeight));
    const lastGrouped = grouped.getByRole('button',{name:'Tarjeta agrupada 55',exact:true});
    await lastGrouped.click();
    await layout.getByRole('heading',{name:'Tarjeta agrupada 55',exact:true}).waitFor();
    await layout.close();

    const counts = async selector => (await page.locator(selector).allTextContents())
      .reduce((sum, text) => sum + parseInt(text, 10), 0);
    const markerSize = (target, name) => target.getByRole('button',{name})
      .evaluate(card => parseFloat(getComputedStyle(card, '::before').width));
    for (const selector of ['.cell-count', '.row-count', '.column-count']) assert.equal(await counts(selector), 10);
    assert.ok(await markerSize(page, /Preparar entrega técnica/) > await markerSize(page, /Revisar informe/));
    assert.ok(await markerSize(page, /Revisar informe/) > await markerSize(page, /Responder correo/));
    assert.equal(await markerSize(page, /Preparar entrega técnica/),44);
    assert.ok(await markerSize(page, /Preparar entrega técnica/) >= 5 * await markerSize(page, /Responder correo/));
    assert.equal(await page.locator('.size-legend').innerText(),'Punto mayor · más esfuerzo');
    await page.getByRole('button', {name: 'Esfuerzo'}).click();
    assert.equal(await page.locator('.matrix-head .matrix-heading').count(), 5);
    for (const selector of ['.cell-count', '.row-count', '.column-count']) assert.equal(await counts(selector), 10);
    assert.equal(await markerSize(page, /Revisar informe/),44);
    assert.ok(await markerSize(page, /Revisar informe/) > await markerSize(page, /Preparar entrega técnica/));
    assert.ok(await markerSize(page, /Preparar entrega técnica/) > await markerSize(page, /Comparar presupuestos/));
    assert.equal(await page.getByRole('button',{name:/Comparar presupuestos/}).getAttribute('data-marker-unclassified'),'');
    assert.equal(await page.locator('.size-legend').innerText(),'Punto mayor · más urgencia');

    await page.locator('#filter-summary').click();
    await page.getByRole('button', {name: 'Ninguna'}).click();
    assert.equal(await page.locator('.task').count(), 0);
    await page.getByRole('checkbox', {name:'Planificación',exact:true}).check();
    await page.getByRole('checkbox', {name:'Proyectos',exact:true}).check();
    assert.equal(await page.locator('.task').count(), 3);
    await page.getByRole('searchbox').fill('tecnica');
    assert.equal(await page.locator('.task').count(), 1);
    for (const selector of ['.cell-count', '.row-count', '.column-count']) assert.equal(await counts(selector), 1);
    await page.getByRole('searchbox').fill('sin coincidencia');
    assert.equal(await page.locator('.task').count(), 0);
    await page.getByRole('searchbox').fill('');
    const card = page.locator('.task').first();
    await card.hover();
    await page.locator('#card-detail').waitFor();
    assert.equal(await page.locator('#detail-title').textContent(), await card.getAttribute('aria-label'));
    assert.equal(await page.getByRole('link', {name:'Editar en Trello (pestaña nueva)'}).isVisible(), false);
    await page.getByRole('searchbox').hover();
    await page.locator('#card-detail').waitFor({state:'hidden'});
    await card.click();
    await page.getByRole('searchbox').hover();
    assert.equal(await page.getByRole('link', {name:'Editar en Trello (pestaña nueva)'}).isVisible(), true);
    await page.getByRole('link', {name:'Editar en Trello (pestaña nueva)'}).click();
    assert.match(await page.locator('#notice').textContent(), /Ejemplo/);
    await page.keyboard.press('Escape');
    await page.locator('#card-detail').waitFor({state:'hidden'});
    await page.locator('#filter-summary').click();
    await page.getByRole('button', {name: 'Todas', exact: true}).click();
    await page.getByRole('button', {name: 'Código'}).click();
    assert.equal(await page.getByRole('button', {name: 'Esfuerzo'}).getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await page.locator('#axis button').allTextContents(), ['Urgencia','Esfuerzo']);
    await page.locator('#scatter-chart').waitFor();
    assert.equal(await page.locator('.scatter-axis-x').textContent(), 'Esfuerzo (log)');
    assert.equal(await page.locator('#matrix').isVisible(), false);
    const point = page.getByRole('button',{name:/Preparar entrega técnica/});
    const ratios = () => point.evaluate(node => {
      const box = node.getBoundingClientRect();
      const plane = node.closest('.scatter-plane').getBoundingClientRect();
      return {x:(box.x + box.width/2 - plane.x)/plane.width, y:(plane.bottom - box.y - box.height/2)/plane.height};
    });
    const fitScale = page.getByRole('button',{name:'Ajustar a los datos'});
    assert.ok(await page.locator('.toolbar #scatter-fit').isVisible());
    const legend = page.locator('#scatter-plane #scatter-key');
    const keyHandle = legend.getByRole('button', {name:'Leyenda'});
    const initial = await legend.boundingBox();
    const plane = await page.locator('#scatter-plane').boundingBox();
    assert.ok(initial.x - plane.x < 14 && plane.y + plane.height - initial.y - initial.height < 14);
    const entries = await legend.locator('li').evaluateAll(rows => rows.map(row => row.offsetTop));
    assert.deepEqual(entries, [...new Set(entries)]);
    const handle = await keyHandle.boundingBox();
    await page.mouse.move(handle.x + 10, handle.y + 6);
    await page.mouse.down();
    await page.mouse.move(handle.x + 130, handle.y - 54, {steps: 5});
    await page.mouse.up();
    assert.ok((await legend.boundingBox()).x > initial.x + 100);
    await keyHandle.press('ArrowRight');
    assert.ok((await legend.boundingBox()).x > initial.x + 130);
    const cardsToggle = page.getByRole('button', {name:'Mostrar tarjetas'});
    const cardLabels = page.locator('.scatter-task-label:visible');
    assert.equal(await cardsToggle.getAttribute('aria-pressed'), 'false');
    assert.equal(await cardLabels.count(), 0);
    assert.equal(await page.locator('#scatter-lines').isVisible(), false);
    await point.hover();
    await page.getByRole('heading', {name:/Preparar entrega técnica/}).waitFor();
    await point.click();
    assert.ok(await page.getByRole('link', {name:'Editar en Trello (pestaña nueva)'}).isVisible());
    await page.keyboard.press('Escape');
    const beforeToggle = await ratios();
    await cardsToggle.click();
    assert.equal(await cardsToggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await cardLabels.count(), 9);
    assert.ok(await page.locator('#scatter-lines').isVisible());
    const compactCard = await point.locator('.scatter-task-label').boundingBox();
    assert.ok(compactCard.width <= 124 && compactCard.height <= 32);
    assert.deepEqual(await ratios(), beforeToggle);
    assert.match(await point.locator('.scatter-task-meta').innerText(), /^[0-9]{1,2}\/[0-9]{1,2}$/);
    assert.equal(await page.getByRole('button',{name:/Comparar presupuestos/})
      .locator('.scatter-task-meta').innerText(), 'Sin fecha');
    const labelColors = await point.locator('.scatter-task-label').evaluate(label => {
      const style = getComputedStyle(label);
      return [style.backgroundColor, style.opacity];
    });
    assert.match(labelColors[0], /\/ 0\.72\)$/);
    assert.equal(labelColors[1], '1');
    const fullScaleX = Math.log10(401) / 3;
    assert.equal(await fitScale.getAttribute('aria-pressed'), 'true');
    assert.ok((await ratios()).x > fullScaleX);
    const markerColorOf = card => card.evaluate(node => getComputedStyle(node, '::before').backgroundColor);
    const colorHigh = await markerColorOf(point);
    const lowest = page.getByRole('button',{name:/Comparar presupuestos/});
    assert.notEqual(await markerColorOf(lowest), colorHigh);
    assert.equal(await markerSize(page, /Revisar informe/),80);
    assert.ok(await markerSize(page, /Revisar informe/) > await markerSize(page, /Actualizar el calendario/));
    assert.equal(await markerSize(page, /Comparar presupuestos/),18);
    assert.equal(await page.locator('.size-legend').innerText(),'Punto mayor · más urgencia');
    const overlap = page.getByRole('group',{name:'Tarjetas en este punto (8.5, 120.25)'});
    assert.equal(await overlap.locator('.scatter-ring').count(),1);
    assert.equal(await overlap.locator('.task').count(),2);
    assert.equal(await page.locator('#scatter-points .task-cluster').count(),0);
    const coincident = overlap.getByRole('button',{name:/Revisar informe/});
    const second = overlap.getByRole('button',{name:/Actualizar el calendario/});
    const firstBox = await coincident.boundingBox(), secondBox = await second.boundingBox();
    assert.ok(Math.hypot(firstBox.x-secondBox.x, firstBox.y-secondBox.y)>=24);
    await coincident.hover();
    await page.getByRole('heading',{name:/Revisar informe de un proyecto/}).waitFor();
    assert.ok((await page.locator('#detail-body dd').allTextContents()).includes('120.25'));
    await coincident.locator('.scatter-task-label').click();
    assert.ok(await page.getByRole('link',{name:'Editar en Trello (pestaña nueva)'}).isVisible());
    await page.keyboard.press('Escape');
    await second.click();
    await page.getByRole('heading',{name:/Actualizar el calendario/}).waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#scatter-review').click();
    assert.equal(await page.locator('.detail-list .detail-choice').textContent(), 'Valorar un curso');
    await page.keyboard.press('Escape');
    const scatterSettings = page.locator('#settings > summary');
    await scatterSettings.click();
    await page.locator('#list-color-options').getByLabel('Proyectos',{exact:true}).fill('#aa2266');
    assert.equal(await markerColorOf(point), colorHigh);
    const groupScatter = page.getByRole('button',{name:'Agrupar por lista'});
    await groupScatter.click();
    assert.equal(await markerColorOf(point), 'rgb(170, 34, 102)');
    await scatterSettings.click();
    await page.waitForFunction(() => {
      const mark = [...document.querySelectorAll('#scatter-points .task')]
        .find(node => node.getAttribute('aria-label').includes('Preparar entrega técnica'));
      return mark && getComputedStyle(mark, '::before').backgroundColor !== 'rgb(170, 34, 102)';
    });
    await groupScatter.click();
    assert.equal(await markerColorOf(point), colorHigh);
    await fitScale.click();
    assert.equal(await fitScale.getAttribute('aria-pressed'), 'false');
    const fullScale = await ratios();
    assert.ok(Math.abs(fullScale.x - fullScaleX) < 0.01 && Math.abs(fullScale.y - 1) < 0.01);
    await fitScale.click();
    assert.equal(await fitScale.getAttribute('aria-pressed'), 'true');
    assert.ok((await ratios()).x > fullScaleX);
    await page.getByRole('button',{name:'Agrupar por lista'}).click();
    assert.ok(await page.locator('.scatter-key-item').count()>1);
    await page.getByRole('button',{name:'Agrupar por lista'}).click();
    await page.getByRole('button', {name: 'Urgencia'}).click();
    assert.equal(await page.locator('#subtitle').innerText(), 'Prioridad × urgencia');
    assert.equal(await page.locator('#scatter-chart').isVisible(), true);
    assert.equal(await page.locator('#matrix').isVisible(), false);
    assert.match(await page.locator('.scatter-band-label').first().innerText(), /^Vencidas/);
    assert.equal(await counts('.scatter-band .column-count'),9);
    assert.equal(await cardLabels.count(), 9);
    await cardsToggle.click();
    assert.equal(await cardLabels.count(), 0);
    assert.equal(await page.locator('#scatter-lines').isVisible(), false);
    assert.equal(await page.locator('#scatter-points .task:visible').count(), 9);
    await cardsToggle.click();
    const later = page.getByRole('button',{name:/Actualizar el calendario/});
    const report = page.getByRole('button',{name:/Revisar informe/});
    await fitScale.click();
    assert.equal(await fitScale.getAttribute('aria-pressed'),'false');
    assert.ok(Math.abs((await report.evaluate(node => parseFloat(node.style.bottom))) - (8.5 / 9) * 100) < 0.001);
    assert.equal(await report.evaluate(node => node.style.bottom), await later.evaluate(node => node.style.bottom));
    assert.notEqual(await report.evaluate(node => node.style.left), await later.evaluate(node => node.style.left));
    assert.equal(await markerSize(page, /Revisar informe/), await markerSize(page, /Actualizar el calendario/));
    assert.ok(await markerSize(page, /Preparar entrega técnica/) > await markerSize(page, /Revisar informe/));
    assert.equal(await markerSize(page, /Preparar entrega técnica/),80);
    const reportSize = await markerSize(page, /Revisar informe/);
    const ratio = (reportSize ** 2 - 18 ** 2) / (80 ** 2 - 18 ** 2);
    assert.ok(Math.abs(ratio - 120.25 / 400) < 0.001);
    const firstThisWeek = page.getByRole('button',{name:/Actualizar el calendario/});
    const laterThisWeek = page.getByRole('button',{name:/Revisar documentación/});
    const readX = loc => loc.evaluate(marker => parseFloat(marker.style.left));
    assert.ok(await readX(firstThisWeek) < await readX(laterThisWeek));

    assert.equal(await markerColorOf(point), colorHigh);
    assert.equal(await page.locator('.size-legend').innerText(),'Punto mayor · más esfuerzo');
    await groupScatter.click();
    assert.ok(await page.locator('.scatter-key-item').count() > 1);
    assert.ok(await readX(firstThisWeek) < await readX(laterThisWeek));
    assert.ok(Math.abs((await report.evaluate(node => parseFloat(node.style.bottom))) - (8.5 / 9) * 100) < 0.001);
    await groupScatter.click();
    await fitScale.click();
    await page.getByRole('button', {name: 'Etiquetas', exact: true}).click();
    assert.equal(await page.getByRole('button', {name: 'Urgencia'}).getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', {name: 'Código'}).click();
    assert.equal(await page.getByRole('button', {name: 'Urgencia'}).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#scatter-chart').isVisible(), true);
    await page.getByRole('button', {name: 'Esfuerzo'}).click();
    await coincident.waitFor();
    const scatterDense = await demo.newPage();
    await scatterDense.goto(site + '/matrix.html?demo=1');
    await scatterDense.locator('.task').first().waitFor();
    await scatterDense.evaluate(() => {
      const sample = cards[0];
      cards = Array.from({length:80}, (_, i) => ({
        ...sample, id:'plot'+i, name:'('+(i/10)+','+(i*11.5)+') Punto '+i,
      }));
      render();
    });
    await scatterDense.getByRole('button', {name:'Código'}).click();
    assert.equal(await scatterDense.locator('#scatter-points .task').count(),80);
    await scatterDense.getByRole('button', {name:'Esfuerzo'}).click();
    await scatterDense.locator('#scatter-points > *').first().waitFor();
    const totalMarks = await scatterDense.locator('#scatter-points .task').count();
    assert.equal(totalMarks,80);
    await scatterDense.close();
    await page.getByRole('button', {name: 'Etiquetas', exact: true}).click();
    assert.equal(await page.getByRole('button', {name: 'Esfuerzo'}).getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('.matrix-head .matrix-heading').nth(1).innerText(), /^<1 h/);

    const mobile = await demo.newPage();
    await mobile.setViewportSize({width:390,height:650});
    await mobile.goto(site + '/matrix.html?demo=1');
    await mobile.locator('.task').first().waitFor();
    const mobileSettings = mobile.locator('.controls #settings > summary');
    await mobileSettings.click();
    assert.ok(await mobile.locator('.settings-panel').evaluate(panel => {
      const box = panel.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
    }));
    await mobileSettings.click();
    assert.equal(await mobile.locator('#matrix-wrap').evaluate(element=>element.scrollWidth), await mobile.locator('#matrix-wrap').evaluate(element=>element.clientWidth));
    assert.equal(await mobile.locator('.task:visible').count(), 10);
    assert.equal(await mobile.locator('#matrix').getAttribute('data-density'),'markers');
    assert.ok(await markerSize(mobile, /Preparar entrega técnica/) > await markerSize(mobile, /Responder correo/));
    const datedCard = mobile.getByRole('button',{name:/Preparar entrega técnica/});
    const mobileLarge = await markerSize(mobile, /Preparar entrega técnica/);
    assert.ok(mobileLarge >= 23);
    assert.ok(await datedCard.evaluate(card => {
      const marker = getComputedStyle(card, '::before');
      const {width, height} = card.getBoundingClientRect();
      return parseFloat(marker.width) < width && parseFloat(marker.height) < height;
    }));
    const due = await datedCard.locator('.task-deadline').getAttribute('datetime');
    const compactDate = new Intl.DateTimeFormat('es', {
      timeZone:'Europe/Madrid', day:'numeric', month:'numeric',
    }).format(new Date(due));
    assert.equal(await datedCard.locator('.task-deadline').textContent(), compactDate);
    assert.equal(await mobile.getByRole('button',{name:/Comparar presupuestos/}).locator('.task-deadline').count(), 0);
    assert.ok(await datedCard.locator('.task-deadline').evaluate(date => {
      const box = date.getBoundingClientRect();
      const card = date.closest('.task').getBoundingClientRect();
      return box.width > 0 && box.left >= card.left && box.right <= card.right && box.bottom <= card.bottom;
    }));
    await mobile.evaluate(() => {
      const sample = cards[0];
      cards = cards.concat(Array.from({length:72}, (_, i) => ({...sample,id:'extra'+i,name:'Tarjeta ficticia '+i})));
      render();
    });
    const cluster = mobile.getByRole('button', {name:/73 tarjetas.*PRIORITARIO/});
    await cluster.click();
    assert.equal(await mobile.locator('.detail-list button').count(), 73);
    await mobile.getByRole('button', {name:'Tarjeta ficticia 0',exact:true}).click();
    await mobile.getByRole('heading', {name:'Tarjeta ficticia 0',exact:true}).waitFor();

    if (process.env.MATRIX_SCREENSHOT) {
      await page.goto(site + '/matrix.html?demo=1');
      await page.locator('.task').first().waitFor();
      await page.getByRole('button', {name: 'Código'}).click();
      await page.locator('#scatter-points .task').first().waitFor();
      await page.screenshot({path: process.env.MATRIX_SCREENSHOT, fullPage: true});
    }

    const integration = await browser.newContext({ locale: 'en-US' });
    await serve(integration, sdk);
    const live = await integration.newPage();
    live.on('pageerror', error => errors.push(error.message));
    await live.goto(site + '/index.html');
    const result = await live.evaluate(async () => {
      const t = {getContext: () => ({locale: 'en-US'}), modal: async options => options, boardBar: async options => options};
      const [button, panel] = window.capabilities['board-buttons'](t);
      return {text: button.text, modal: await button.callback(t), panelText: panel.text, bar: await panel.callback(t)};
    });
    assert.equal(result.text, 'Matrix');
    assert.deepEqual(result.modal, {url: './matrix.html?view=translucent-labels', title: 'Task matrix', fullscreen: true});
    assert.equal(result.panelText,'Control panel');
    assert.deepEqual(result.bar,{url:'./dashboard.html?v=read-only-renewal',title:'Control panel',height:170,resizable:true});

    await live.goto(site + '/matrix.html');
    const access = live.locator('#trello-access');
    const accessSummary = access.locator('summary');
    await accessSummary.waitFor();
    assert.equal(await live.getByLabel('Public application key').isVisible(), false);
    const visibleTableHeight = () => live.locator('#matrix-wrap').evaluate(element=>element.clientHeight);
    const collapsedHeight = await visibleTableHeight();
    await accessSummary.press('Space');
    await live.getByLabel('Public application key').waitFor();
    assert.ok(await visibleTableHeight() < collapsedHeight);
    await accessSummary.click();
    assert.equal(await live.getByLabel('Public application key').isVisible(), false);
    assert.equal(await visibleTableHeight(), collapsedHeight);
    await accessSummary.click();
    await live.getByLabel('Public application key').fill(publicKey);
    await Promise.all([
      live.waitForEvent('load'),
      live.getByRole('button', {name:'Save public key'}).click(),
    ]);
    await accessSummary.waitFor();
    assert.equal(await live.getByRole('button', {name:'Authorize read-only access'}).isVisible(), false);
    await accessSummary.click();
    await live.getByRole('button', {name:'Authorize read-only access'}).waitFor();
    assert.deepEqual(apiRequests, []);
    await live.getByRole('button', {name:'Authorize read-only access'}).click();
    await live.locator('.task').first().waitFor();
    assert.equal(await live.locator('html').getAttribute('lang'), 'en');
    assert.equal(await live.locator('.task').count(), 2);
    assert.deepEqual(apiRequests.map(item=>item.path), [1,3].map(n=>'/1/lists/'+listId(n)+'/cards'));

    const planningMarker = live.getByRole('link', {name:'Visible card',exact:true});
    const markerColor = () => planningMarker.evaluate(node => getComputedStyle(node, '::before').backgroundColor);
    const originalColor = await markerColor();
    const settingsMenu = live.getByText('Settings', {exact:true});
    await settingsMenu.click();
    const planningColor = live.locator('#list-color-options').getByLabel('Planning', {exact:true});
    await planningColor.fill('#aa2266');
    assert.equal(await markerColor(), 'rgb(170, 34, 102)');
    await settingsMenu.click();
    await live.waitForFunction(color => {
      const marker = document.querySelector('.task[aria-label="Visible card"]');
      return marker && getComputedStyle(marker, '::before').backgroundColor === color;
    }, originalColor);
    await settingsMenu.click();
    await live.getByLabel('Important', {exact: true}).fill('High impact');
    const planningHex = live.getByRole('textbox',{name:'Hex color · Planning'});
    await planningHex.fill('#338855');
    assert.equal(await planningColor.inputValue(), '#338855');
    assert.equal(await markerColor(), 'rgb(51, 136, 85)');
    await live.getByRole('button', {name: 'Save', exact: true}).click();
    await live.getByText('Settings saved.', {exact: true}).waitFor();
    await live.locator('.row-label').filter({hasText: 'Check priority'}).waitFor({state: 'detached'});
    assert.match(await live.locator('.matrix-row').filter({hasText: 'Custom priority card'}).innerText(), /^Important/);

    await live.getByRole('button', {name:'Group by list'}).click();
    const beforeExclusion = apiRequests.length;
    await live.getByLabel('Additional lists to exclude, one per line').fill('Support');
    await live.getByLabel('Language', {exact: true}).selectOption('es');
    await live.getByRole('button', {name: 'Save', exact: true}).click();
    await live.getByText('Configuración guardada.', {exact: true}).waitFor();
    await live.getByText('Custom priority card', {exact:true}).waitFor({state:'detached'});
    await live.reload();
    await live.getByRole('link', {name: /Visible card/}).waitFor();
    assert.equal(await live.locator('html').getAttribute('lang'), 'es');
    assert.equal(await live.locator('.task').count(), 1);
    assert.equal(await markerColor(), 'rgb(51, 136, 85)');
    assert.equal(await live.getByRole('button', {name:'Agrupar por lista'}).getAttribute('aria-pressed'), 'true');
    const persistedGroup = live.locator('.list-group').filter({hasText:'Planning'});
    assert.equal(await listColor(persistedGroup), '#338855');
    assert.equal(await persistedGroup.locator('.task').evaluate(node => getComputedStyle(node, '::before').backgroundColor), 'rgb(51, 136, 85)');
    await live.getByRole('button', {name:'Agrupar por lista'}).click();
    const matrixUrl = live.url();
    await live.getByRole('searchbox').fill('Visible');
    await live.getByRole('button', {name:'Esfuerzo',exact:true}).click();
    const [cardTab] = await Promise.all([
      live.waitForEvent('popup', {timeout: 10000}),
      live.getByRole('link', {name:'Visible card',exact:true}).click(),
    ]);
    await cardTab.waitForURL('https://trello.com/c/Card0001');
    assert.equal(await cardTab.getByRole('textbox', {name:'Description'}).isEditable(), true);
    assert.equal(live.url(), matrixUrl);
    assert.equal(await live.getByRole('searchbox').inputValue(), 'Visible');
    assert.equal(await live.getByRole('button', {name:'Esfuerzo',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await live.locator('#detail-title').textContent(),'Visible card');
    await cardTab.close();
    assert.deepEqual(apiRequests.slice(beforeExclusion).map(item=>item.path), [1,1].map(n=>'/1/lists/'+listId(n)+'/cards'));
    const beforeDashboard = apiRequests.length;
    dashboardDue = new Date(Date.now() - 3_600_000).toISOString();
    await live.goto(site + '/dashboard.html?v=board-counts');
    await live.getByText('Última actualización', {exact:false}).waitFor();
    assert.deepEqual(await live.locator('#dashboard-metrics dd').allTextContents(), ['1','0','0','1','0']);
    dashboardDue = undefined;
    await live.getByRole('button',{name:'Actualizar',exact:true}).click();
    await live.waitForFunction(() => document.getElementById('undated').textContent === '1');
    assert.deepEqual(await live.locator('#dashboard-metrics dd').allTextContents(), ['0','0','0','1','1']);
    dashboardFailure = true;
    await live.getByRole('button',{name:'Actualizar',exact:true}).click();
    await live.getByText('No se pudieron actualizar los recuentos.',{exact:false}).waitFor();
    assert.equal(await live.locator('#high-priority').textContent(),'1');
    assert.deepEqual(apiRequests.slice(beforeDashboard).map(item=>item.path), [1,1,1].map(n=>'/1/lists/'+listId(n)+'/cards'));
    for (const request of apiRequests.slice(beforeDashboard)) {
      assert.equal(request.fields,'id,idList,labels,due,dueComplete,closed');
    }
    invalidMatrixToken = true;
    await live.goto(site + '/matrix.html');
    await live.getByText('Trello rechazó el acceso de lectura. Vuelve a autorizarlo.', {exact:true}).waitFor();
    assert.equal(await live.evaluate(() => sessionStorage.getItem('mock-authorization')), null);
    invalidMatrixToken = false;
    await live.locator('#trello-access summary').click();
    await live.getByRole('button',{name:'Autorizar solo lectura',exact:true}).click();
    await live.getByRole('link',{name:'Visible card',exact:true}).waitFor();
    for (const request of apiRequests) {
      assert.equal(request.method, 'GET');
      assert.doesNotMatch(request.search, /mock-token|token=/);
      assert.match(request.authorization, /oauth_token="mock-token"/);
    }
    assert.ok(apiRequests.every(item=>[1,3].some(n=>item.path==='/1/lists/'+listId(n)+'/cards')));
    assert.deepEqual(errors, []);
    console.log('OK: Chrome, prueba local sin red, conector, ambos ejes, recuentos, filtros, búsqueda, idioma, configuración y navegación con SDK simulado.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
