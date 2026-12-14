// Append-only PZ/WZ correction. Never replay a physical movement just to fix a WZ status.
const fields=['carrier','driver','truck','trailer','comment'];
const editFields=includeRoute=>includeRoute?['route',...fields]:fields;
// Old DOCUMENT_EDIT events do not include route. Preserve their exact snapshot
// shape so all previously committed corrections remain replayable.
export function documentEditSnapshot(doc,includeRoute=true){
 return {...Object.fromEntries(editFields(includeRoute).map(k=>[k,String(doc[k]??'')])),modules:doc.modules.map(m=>({serial:String(m.serial??''),status:String(m.status??'')}))};
}
export function normalizeDocumentEdit(doc,input){
 if(!input||typeof input!=='object'||!Array.isArray(input.modules)||input.modules.length!==doc.modules.length)throw Error('Nieprawidłowa korekta dokumentu.');
 const includeRoute=Object.hasOwn(input,'route'),before=documentEditSnapshot(doc,includeRoute),after={};
 const limits={route:100,carrier:200,driver:150,truck:80,trailer:80,comment:10000};
 for(const k of editFields(includeRoute)){
  const v=input[k];if(typeof v!=='string'||(v!==before[k]&&v.length>limits[k]))throw Error('Nieprawidłowe pole dokumentu.');
  after[k]=v===before[k]?v:v.trim();
  if(k==='route'&&after[k]!==before[k]&&!after[k])throw Error('Wpisz numer trasy.');
 }
 after.modules=input.modules.map((m,i)=>{
  if(typeof m?.serial!=='string'||typeof m?.status!=='string')throw Error('Nieprawidłowy moduł.');
  const old=before.modules[i],serial=m.serial===old.serial?old.serial:m.serial.replace(/\s+/g,'').toUpperCase(),status=m.status;
  if(serial!==old.serial&&(!/^[A-Z0-9][A-Z0-9._/-]{0,99}$/.test(serial)||!/\d/.test(serial)))throw Error('Nieprawidłowy numer seryjny: '+serial);
  if((status!==old.status||serial!==old.serial)&&!['OK','NOK'].includes(status))throw Error('Wybierz stan OK albo NOK dla '+serial+'.');
  return {serial,status};
 });
 if(after.modules.some((m,i)=>m.serial!==before.modules[i].serial)&&new Set(after.modules.map(m=>m.serial)).size!==after.modules.length)throw Error('Powtórzony numer seryjny w dokumencie.');
 return after;
}
export function applyDocumentEdit({doc,e,seq,modules,labels,sources,touched,inventorySeq,sameType}){
 if(!doc||doc.test||!['PZ','WZ'].includes(doc.direction))throw Error('Nie znaleziono dokumentu.');
 const includeRoute=Object.hasOwn(e.before||{},'route');
 if(includeRoute!==Object.hasOwn(e.after||{},'route'))throw Error('Nieprawidłowy zapis trasy.');
 const before=documentEditSnapshot(doc,includeRoute);
 if((doc.editRevision||0)!==e.baseRevision||JSON.stringify(before)!==JSON.stringify(e.before))throw Error('Dokument został zmieniony. Odśwież go przed korektą.');
 const after=normalizeDocumentEdit(doc,e.after);
 if(JSON.stringify(after)!==JSON.stringify(e.after))throw Error('Nieprawidłowy zapis korekty.');
 const origin=sources.get(doc.id);
 const changed=after.modules.flatMap((m,i)=>m.serial!==before.modules[i].serial||m.status!==before.modules[i].status?[i]:[]);
 const previousSerials=new Set(before.modules.map(m=>m.serial));
 const resolved=new Set();
 for(const i of changed){
  const old=doc.modules[i],next=after.modules[i],rename=old.serial!==next.serial;
  // WZ condition is a statement on the document, not a second issue.
  if(doc.direction==='WZ'&&!rename)continue;
  if(!origin||doc.historical)throw Error('Zmiana numeru lub stanu wpływająca na magazyn nie jest dostępna dla dokumentu historycznego.');
  const source=origin.lines[i];
  if(!source||inventorySeq>source.lastSeq||(touched.get(old.serial)||0)>source.lastSeq)
   throw Error('Moduł '+old.serial+' ma późniejsze operacje magazynowe. Korekta wymaga osobnego sprawdzenia stanu.');
  if(rename&&(previousSerials.has(next.serial)||(touched.get(next.serial)||0)>origin.seq))
   throw Error('Numer '+next.serial+' występuje w dokumencie lub ma późniejsze operacje. Sprawdź stan magazynowy.');
  if(doc.direction==='PZ'){
   const current=modules.get(old.serial);
   if(!source.accepted||!current||current.receiptDocumentId!==doc.id||current.status!==old.status||!sameType(current,old))
    throw Error('Moduł '+old.serial+' nie jest już na stanie z tego przyjęcia lub zmienił stan. Sprawdź jego historię.');
   if(rename&&modules.has(next.serial))throw Error('Numer '+next.serial+' już istnieje na stanie.');
   const oldLabel=labels.get(old.serial);
   const updated={...current,serial:next.serial,status:next.status,nokSince:next.status==='NOK'?(current.status==='NOK'&&!rename?current.nokSince:e.recordedAt):null};
   modules.delete(old.serial);labels.delete(old.serial);
   modules.set(next.serial,updated);
   if(oldLabel)labels.set(next.serial,{...oldLabel,...updated,id:oldLabel.id.startsWith('STOCK:')?'STOCK:'+next.serial:doc.id+':'+next.serial,pending:true});
  }else{
   // A typo in WZ may have removed the wrong existing serial or nothing at all.
   // Undo only the original removal and remove the verified replacement once.
   if(modules.has(old.serial))throw Error('Numer '+old.serial+' znajduje się teraz na stanie. Korekta WZ wymaga sprawdzenia historii.');
   const replacement=modules.get(next.serial);
   if(!replacement||!sameType(replacement,old))throw Error('Numer '+next.serial+' nie znajduje się na stanie w tym samym typie modułu.');
   const replacementLabel=labels.get(next.serial);
   modules.delete(next.serial);labels.delete(next.serial);
   if(source.stock){
    modules.set(old.serial,{...source.stock});
    if(source.label)labels.set(old.serial,{...source.label});
   }
   source.stock={...replacement};source.label=replacementLabel?{...replacementLabel}:null;
   // An exact replacement has now been verified; resolve only the original missing-S/N warning.
   resolved.add(old.serial);
  }
  touched.set(old.serial,seq);touched.set(next.serial,seq);source.lastSeq=seq;
 }
 doc.modules=doc.modules.map((m,i)=>({...m,...after.modules[i]}));
 for(const k of editFields(includeRoute))doc[k]=after[k];
 // Route is descriptive metadata. Keep PZ provenance consistent without
 // touching quantities, serials, conditions, or the physical movement history.
 if(includeRoute&&doc.direction==='PZ'&&after.route!==before.route){
  for(const [serial,m] of modules){
   if(m.receiptDocumentId!==doc.id)continue;
   modules.set(serial,{...m,receiptRoute:after.route});
   const label=labels.get(serial);
   if(label)labels.set(serial,{...label,route:after.route,receiptRoute:after.route});
  }
  // An issued module can be restored by a later WZ serial correction.
  // Preserve the corrected receipt route in that saved origin as well.
  for(const source of sources.values())for(const line of source.lines){
   if(line.stock?.receiptDocumentId!==doc.id)continue;
   line.stock={...line.stock,receiptRoute:after.route};
   if(line.label)line.label={...line.label,route:after.route,receiptRoute:after.route};
  }
 }
 if(resolved.size)doc.discrepancies=(doc.discrepancies||[]).filter(x=>!resolved.has(x.serial)||!(/Modułu nie było na stanie|Nie znaleziono numeru seryjnego/.test(x.reason||'')));
 doc.editRevision=(doc.editRevision||0)+1;
 doc.lastEdit={worker:e.worker,date:e.date,time:e.time};
}
