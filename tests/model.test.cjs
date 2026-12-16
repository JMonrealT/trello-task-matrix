const assert=require('node:assert/strict'),M=require('../model.js');
const now=new Date('2026-12-15T14:00:00+01:00');
for(const [date,expected] of [
 ['2026-12-15T13:59:00+01:00','Vencidas'],
 ['2026-12-15T19:00:00+01:00','Hoy'],
 ['2026-12-20T23:59:00+01:00','Esta semana'],
 ['2026-12-21T00:00:00+01:00','Próxima semana'],
 ['2026-12-28T00:00:00+01:00','Más adelante'],
 [null,'Sin fecha']
])assert.equal(M.dueBucket(date,now),expected);
assert.equal(M.dueBucket('2026-03-30T00:00:00+02:00',new Date('2026-03-29T22:30:00+02:00')),'Próxima semana');
const lists=[{id:'a',name:'DOCENCIA'},{id:'b',name:'CREDENCIALES'},{id:'c',name:'HECHO'}];
const cards=[
 {id:'1',name:'a',idList:'a',labels:[{name:'PRIORITARIO'},{name:'Trabajo (1-2h)'}]},
 {id:'2',name:'b',idList:'a',labels:[{name:'Opcional'},{name:'Importante'}]},
 {id:'3',name:'secret',idList:'b',labels:[]},{id:'4',name:'closed',idList:'c',labels:[]},
 {id:'5',name:'done',idList:'a',dueComplete:true,labels:[]}
];
const items=M.tasks(cards,lists,now);assert.equal(items.length,2);
assert.equal(items[0].priority,'PRIORITARIO');assert.equal(items[0].effort,'Trabajo (1-2h)');
assert.equal(items[1].priority,M.invalidPriority);assert.equal(items[1].effort,M.invalidEffort);
const options={labels:{Importante:'High impact'},hidden:['SOPORTE']};
const otherLists=[...lists,{id:'d',name:'Soporte'},{id:'e',name:'Panel de control'}];
const otherCards=[
 {id:'6',name:'custom',idList:'a',labels:[{name:'high impact'},{name:'Work (1-2h)'}]},
 {id:'7',name:'hidden',idList:'d',labels:[]},{id:'8',name:'control',idList:'e',labels:[]},
];
const configured=M.tasks(otherCards,otherLists,now,options);
assert.equal(configured.length,1);
assert.equal(configured[0].priority,'Importante');
assert.equal(configured[0].effort,'Trabajo (1-2h)');
for(const mode of ['urgency','effort']){
 const m=M.matrix(items,mode);assert.equal([...m.groups.values()].flat().length,2);
 assert.equal(m.groups.get('PRIORITARIO|'+(mode==='effort'?'Trabajo (1-2h)':'Sin fecha')).length,1)
}
for (const [title, expected] of [
 ['(9,999) Límites', {y:'9',x:'999'}],
 ['( 08.50, 0120.250 ) Informe', {y:'8.5',x:'120.25'}],
 ['(.5,0) Inicio', {y:'0.5',x:'0'}],
 ['(9.0000000000000000001,0) Fuera de eje', null],
 ['(8,999.01) Fuera de eje', null],
 ['(8,1,25) Coma decimal', null],
 ['Llega tarde (8,120)', null],
 ['(-1,5) Negativo', null],
]) assert.deepEqual(M.coordinates(title), expected);
const scatter = require('../scatter.js');
const points = ['(8.5,120.25) A', '(8.50,120.250) B', '(8.5,120.251) C', '(0,999) D', '(0,0) E']
 .map(name=>({name,coordinates:M.coordinates(name)}));
const projected = scatter.project(points,999,180,false);
assert.equal(projected.marks.length,4);
assert.deepEqual(projected.marks[0],{x:Math.log10(121.25)/3,y:8.5/9,cards:points.slice(0,2)});
assert.deepEqual(projected.marks[2],{x:1,y:0,cards:[points[3]]});
assert.deepEqual(projected.marks[3],{x:0,y:0,cards:[points[4]]});
assert.ok(projected.marks[1].x > projected.marks[0].x);
assert.equal(scatter.project(points,200,150,false).marks.length,4);
assert.deepEqual(scatter.project(points,200,150,false).marks.flatMap(mark=>mark.cards),points);
assert.ok(projected.xTicks.some(tick=>tick.value===100 && tick.position===Math.log10(101)/3));
const fitted = scatter.project([points[0],points[3]],400,180,true);
assert.ok(fitted.marks[1].x-fitted.marks[0].x>0.5);
assert.deepEqual(scatter.project([],400,180,true).marks,[]);
const pair = scatter.orbit(2,600,300,200,120);
assert.deepEqual({x:pair.x,y:pair.y,rings:pair.radii.length},{x:200,y:120,rings:1});
assert.ok(Math.hypot(pair.offsets[0].x-pair.offsets[1].x,pair.offsets[0].y-pair.offsets[1].y)>24);
const edge = scatter.orbit(16,600,300,0,300);
assert.ok(edge.radii.length>1);
assert.equal(edge.offsets.length,16);
for (const offset of edge.offsets) {
  assert.ok(edge.x+offset.x >= 12 && edge.y+offset.y <= 288);
}
const classified = [
 {name:'(8.5,120.25) A',urgency:'Vencidas',effort:M.efforts[0]},
 {name:'(8.5,120.25) B',urgency:'Hoy',effort:M.efforts[1]},
 {name:'Sin prefijo',urgency:'Sin fecha',effort:M.invalidEffort},
].map(card=>({...card,coordinates:M.coordinates(card.name)}));
const byUrgency = M.coordinateMatrix(classified,'urgency');
assert.deepEqual(byUrgency.rows,['8.5',M.invalidCoordinates]);
assert.deepEqual(byUrgency.cols,M.urgency);
assert.equal(byUrgency.groups.get('8.5|Vencidas').length,1);
assert.equal(byUrgency.groups.get(M.invalidCoordinates+'|Sin fecha').length,1);
const datedOnly = classified.slice(0, 2);
const datedColumns = ['Vencidas','Hoy','Esta semana','Próxima semana','Más adelante'];
for (const build of [M.matrix, M.coordinateMatrix]) {
  assert.deepEqual(build(datedOnly,'urgency').cols, datedColumns);
  assert.deepEqual(build([],'urgency').cols, datedColumns);
}
const nearPriority = [
  {...datedOnly[0], coordinates:{y:'8.49',x:'140'}, due:'2026-12-15T21:00:00Z', listIndex:1},
  {...datedOnly[0], due:'2026-12-15T20:00:00Z', listIndex:2},
  {...datedOnly[1], due:'2026-12-16T08:00:00Z', listIndex:0},
  {...datedOnly[0], coordinates:{y:'2',x:'10'}, due:'2026-12-15T22:00:00Z', listIndex:0},
];
const urgencyPlot = scatter.projectUrgency(nearPriority, datedColumns, 650, 400, false, 56);
const [firstUrgent, nextUrgent, laterUrgent, today] = urgencyPlot.marks;
assert.equal(firstUrgent.y, 8.5/9);
assert.equal(nextUrgent.y, 8.49/9);
assert.ok(firstUrgent.x < nextUrgent.x && nextUrgent.x < laterUrgent.x && laterUrgent.x < 1/5);
assert.ok(today.x > 1/5 && today.x < 2/5);
const crowded = scatter.projectUrgency(Array(20).fill(datedOnly[0]), datedColumns, 360, 240, false, 56);
assert.equal(new Set(crowded.marks.map(mark => mark.x)).size,20);
assert.ok(crowded.marks.every(mark => mark.y === 8.5/9 && mark.scale < 1));
const byEffort = M.coordinateMatrix(classified,'effort');
assert.deepEqual(byEffort.cols,[...M.efforts,M.invalidEffort]);
assert.equal(byEffort.groups.get('8.5|'+M.efforts[1]).length,1);
assert.equal(byEffort.rowTotals.get('8.5'),2);
assert.equal(M.compactTitle('(8.5, 120.25) Preparar informe'),'Preparar informe');
assert.equal(M.compactTitle('(8.5, 120.25)'), '(8.5, 120.25)');
console.log('OK: fechas, exclusiones, etiquetas y coordenadas decimales exactas');
