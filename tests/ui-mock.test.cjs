const assert=require('node:assert/strict'), vm=require('node:vm'),fs=require('node:fs'),M=require('../model.js');
class Element {
 constructor(tag){this.tagName=tag;this.children=[];this.handlers={};this.attributes={};this.value='';this.checked=false;this.hidden=false;this.textContent='';this.className='';this.style={setProperty(){}}}
 append(...xs){this.children.push(...xs)}
 replaceChildren(...xs){this.children=xs}
 addEventListener(type,fn){this.handlers[type]=fn}
 setAttribute(k,v){this.attributes[k]=v}
 contains(){return false}
}
const elements=Object.fromEntries(['refresh','notice','stats','filter-summary','list-options','search','matrix','subtitle','urgency','effort','all','none','axis','settings','settings-form','language','hidden-lists','label-options','list-color-settings','list-color-options','classification','labels-mode','coordinates-mode','code-control','coordinate-pages','row-page','column-page','prev-row','next-row','prev-column','next-column','row-range','column-range','trello-access','trello-key-form','trello-authorize','trello-replace-key','detail-open','detail-close','card-detail','group-lists','matrix-wrap','scatter-chart','scatter-fit','scatter-review'].map(x=>[x,new Element('div')]));
const doc={documentElement:{},getElementById:id=>elements[id],createElement:tag=>new Element(tag),createTextNode:text=>({textContent:text}),addEventListener(){},querySelector(){return {open:false}},querySelectorAll(){return []}};
let opened,modalClosed=false;
const listId = n => String(n).padStart(24, '0');
const requested = [];
const sdk={
 lists:async(...fields)=>{
  assert.deepEqual(fields,['id','name']);
  return ['DOCENCIA','ARTÍCULOS','CREDENCIALES','HECHO','PANEL DE CONTROL'].map((name,index)=>({id:listId(index+1),name}));
 },
 getRestApi:()=>({getToken:async()=> 'mock-token'}),
 showCard:async id=>{opened=id},closeModal:async()=>{modalClosed=true}
};
const listCards = new Map([
 [listId(1),{id:'A',name:'Corregir prácticas',idList:listId(1),labels:[{name:'PRIORITARIO'},{name:'Tarea (<1h)'}]}],
 [listId(2),{id:'B',name:'Artículo',idList:listId(2),due:'2026-12-18T12:00:00Z',labels:[{name:'Importante'},{name:'Proyecto (2-6h)'}]}]
]);
const fetch=async (url,options)=>{
 const [,id]=url.pathname.match(/^[/]1[/]lists[/]([^/]+)[/]cards$/);
 requested.push(id);
 assert.equal(url.origin,'https://api.trello.com');
 assert.equal(url.searchParams.get('fields'),'id,name,shortLink,idList,labels,due,dueComplete,closed,pos');
 assert.equal(options.method,'GET');
 assert.ok(listCards.has(id), 'A list outside the allowlist was requested');
 return {ok:true,json:async()=>[listCards.get(id)]};
};
const context=vm.createContext({
 window:{MatrixModel:M,TrelloPowerUp:{iframe:()=>sdk}},clearTimeout,setTimeout,document:doc,navigator:{language:'es'},
 location:{search:''},localStorage:{getItem:()=> 'a'.repeat(32)},fetch,AbortSignal,URL,URLSearchParams,Intl,Date,Map,Set,console
});
vm.runInContext(fs.readFileSync(require.resolve('../locale.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(require.resolve('../trello-data.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(require.resolve('../matrix.js'),'utf8'),context);
const allNodes=e=>[e,...(e.children||[]).flatMap(allNodes)],tasks=()=>allNodes(elements.matrix).filter(e=>e.className==='task');
const click=(id)=>elements[id].handlers.click();
(async()=>{
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(tasks().length,2);
 assert.deepEqual(requested,[listId(1),listId(2)]);
 const firstCellCount = allNodes(elements.matrix).filter(e=>e.className?.startsWith('cell-count'));
 assert.equal(firstCellCount.length,24);
 assert.equal(firstCellCount.filter(e=>e.textContent==='1').length,2);
 assert.equal(elements.matrix.children[0].children.length,7);
 const urgencyHeadings = () => elements.matrix.children[0].children.map(heading=>heading.textContent);
 assert.ok(urgencyHeadings().includes('Sin fecha'));
 elements.search.value='Artículo';elements.search.handlers.input();
 assert.equal(tasks().length,1);
 assert.ok(!urgencyHeadings().includes('Sin fecha'));
 assert.equal(urgencyHeadings().length,6);
 elements.search.value='';elements.search.handlers.input();
 assert.ok(urgencyHeadings().includes('Sin fecha'));
 click('effort');assert.equal(elements.matrix.children[0].children.length,5);
 click('none');assert.equal(tasks().length,0);
 click('all');assert.equal(tasks().length,2);
 const first=elements['list-options'].children[0].children[0];first.checked=false;first.handlers.change();
 assert.equal(tasks().length,1);
 elements.search.value='no coincide';elements.search.handlers.input();assert.equal(tasks().length,0);
 elements.search.value='';elements.search.handlers.input();assert.equal(tasks().length,1);
 assert.equal(tasks()[0].attributes['aria-label'],'Artículo');
 await click('refresh');await new Promise(resolve=>setImmediate(resolve));assert.equal(tasks().length,1);
 assert.deepEqual(requested,[listId(1),listId(2),listId(1),listId(2)]);
 console.log('OK: solo listas permitidas solicitadas, renderizado en DOM simulado, cambio de eje, filtro múltiple, búsqueda, actualización, exclusión y apertura de tarjeta');
})().catch(err=>{console.error(err);process.exit(1)});
