(function(root,factory){
  if (typeof module === 'object' && module.exports) module.exports=factory();
  else root.MatrixModel=factory();
})(globalThis,function(){
  'use strict';
  const priorities=['PRIORITARIO','Importante','Conveniente','Opcional'];
  const efforts=['Tarea (<1h)','Trabajo (1-2h)','Proyecto (2-6h)','Gran proyecto (>6h)'];
  const urgency=['Vencidas','Hoy','Esta semana','Próxima semana','Más adelante','Sin fecha'];
  const excluded=['PANEL DE CONTROL','CREDENCIALES','HECHO','INFORMACIÓN','DONE','CREDENTIALS','CONTROL PANEL'];
  const englishLabels=['High priority','Important','Convenient','Optional','Task (<1h)','Work (1-2h)','Project (2-6h)','Large project (>6h)'];
  const defaultLabels=new Map([...priorities,...efforts].map((label,i)=>[label,[label,englishLabels[i]]]));
  const invalidPriority='Revisar prioridad', invalidEffort='Revisar duración';
  const invalidCoordinates='Sin código válido';
  const norm=s=>String(s??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
  const dayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'});
  function localDay(date){
    const p=Object.fromEntries(dayFormat.formatToParts(date).map(x=>[x.type,x.value]));
    return Date.UTC(+p.year,+p.month-1,+p.day)/86400000;
  }
  function dueBucket(due,now=new Date()){
    if(!due) return 'Sin fecha';
    const date=new Date(due);
    if(!Number.isFinite(date.getTime())) return 'Sin fecha';
    if(date.getTime()<now.getTime()) return 'Vencidas';
    const today=localDay(now), d=localDay(date);
    if(d===today) return 'Hoy';
    const monday=today-((new Date(today*86400000).getUTCDay()+6)%7);
    if(d<monday+7) return 'Esta semana';
    if(d<monday+14) return 'Próxima semana';
    return 'Más adelante';
  }
  function oneLabel(labels,valid,otherwise,configured){
    const names=new Set((labels||[]).map(l=>norm(typeof l==='string'?l:l.name)));
    const hits=valid.filter(v=>(configured[v]?[configured[v]]:defaultLabels.get(v)).some(label=>names.has(norm(label))));
    return hits.length===1?hits[0]:otherwise;
  }
  function activeLists(lists,extra=[]){
    const hidden=new Set([...excluded,...extra].map(norm));
    return lists.filter(l=>!l.closed&&!hidden.has(norm(l.name)));
  }
  function tasks(cards,lists,now=new Date(),{labels={},hidden=[]}={}){
    const valid=new Map(activeLists(lists,hidden).map((l,i)=>[l.id,{...l,index:i}]));
    return cards.filter(c=>valid.has(c.idList)&&!c.closed&&!c.dueComplete)
      .map(c=>({
        id:c.id, name:c.name, shortLink:c.shortLink,
        listId:c.idList,list:valid.get(c.idList).name,listIndex:valid.get(c.idList).index,
        due:c.due||null,pos:c.pos||0,
        priority:oneLabel(c.labels,priorities,invalidPriority,labels),
        effort:oneLabel(c.labels,efforts,invalidEffort,labels),
        urgency:dueBucket(c.due,now)
      }));
  }
  function sortTasks(a,b){
    const time=c=>c.due&&Number.isFinite(Date.parse(c.due))?Date.parse(c.due):Infinity;
    return (time(a)-time(b))||(a.listIndex-b.listIndex)||(a.pos-b.pos)||a.name.localeCompare(b.name,'es');
  }
  function decimalWithin(text, limit) {
    const [whole, fraction=''] = text.split('.');
    const integer = Number(whole);
    const decimal = fraction.replace(/0+$/, '');
    if (integer > limit || (integer === limit && decimal)) return null;
    return decimal ? integer + '.' + decimal : String(integer);
  }
  const coordinatePrefix = /^\s*\(\s*(\d+(?:\.\d*)?|\.\d+)\s*,\s*(\d+(?:\.\d*)?|\.\d+)\s*\)/;
  function compactTitle(title) {
    return title.replace(coordinatePrefix,'').trim() || title;
  }
  function coordinates(title) {
    const prefix = title.match(coordinatePrefix);
    if (!prefix) return null;
    const y = decimalWithin(prefix[1], 9);
    const x = decimalWithin(prefix[2], 999);
    return y === null || x === null ? null : {y, x};
  }
  function compareDecimals(a,b) {
    const [ai,af=''] = a.split('.');
    const [bi,bf=''] = b.split('.');
    return Number(ai)-Number(bi) || (af > bf) - (af < bf);
  }
  function categoryColumns(items,mode) {
    if (mode!=='effort') return [...urgency];
    return items.some(card=>card.effort===invalidEffort) ? [...efforts,invalidEffort] : [...efforts];
  }
  function coordinateMatrix(items, mode='coordinate') {
    const groups = new Map(), rowTotals = new Map(), columnTotals = new Map();
    for (const card of items) {
      const y = card.coordinates?.y ?? invalidCoordinates;
      const x = mode==='coordinate' ? card.coordinates?.x ?? invalidCoordinates : card[mode];
      const key = y+'|'+x;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(card);
      rowTotals.set(y, (rowTotals.get(y) ?? 0)+1);
      columnTotals.set(x, (columnTotals.get(x) ?? 0)+1);
    }
    const rows = [...rowTotals.keys()].filter(value => value !== invalidCoordinates).sort((a,b) => compareDecimals(b,a));
    const cols = mode==='coordinate'
      ? [...columnTotals.keys()].filter(value => value !== invalidCoordinates).sort(compareDecimals)
      : categoryColumns(items,mode);
    if (rowTotals.has(invalidCoordinates)) rows.push(invalidCoordinates);
    if (mode==='coordinate' && columnTotals.has(invalidCoordinates)) cols.push(invalidCoordinates);
    for (const cell of groups.values()) cell.sort(sortTasks);
    return {rows,cols,groups,rowTotals,columnTotals};
  }
  function matrix(items,mode){
    const rows=[...priorities],cols=categoryColumns(items,mode);
    if(items.some(c=>c.priority===invalidPriority)) rows.push(invalidPriority);
    const groups=new Map();
    for(const row of rows) for(const col of cols) groups.set(row+'|'+col,[]);
    for(const c of items) groups.get(c.priority+'|'+(mode==='effort'?c.effort:c.urgency))?.push(c);
    for(const cell of groups.values()) cell.sort(sortTasks);
    return {rows,cols,groups};
  }
  return {priorities,efforts,urgency,invalidPriority,invalidEffort,invalidCoordinates,norm,dueBucket,activeLists,tasks,matrix,compactTitle,coordinates,coordinateMatrix};
});
