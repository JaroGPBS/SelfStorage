// Cancel a live PZ/WZ by restoring only the effects of that document.
// Validate everything before mutation. History stays append-only and numbering is never reused.
export function applyDocumentCancel({doc,e,seq,modules,parts,labels,sources,moduleTouched,partTouched,inventorySeq,sameType}){
 if(!doc||doc.test||doc.historical||!['PZ','WZ'].includes(doc.direction))throw Error('Można usunąć tylko bieżący dokument magazynowy.');
 if((doc.editRevision||0)!==e.baseRevision)throw Error('Dokument został zmieniony. Odśwież go przed usunięciem.');
 const origin=sources.get(doc.id);
 if(!origin||origin.lines.length!==doc.modules.length||!Array.isArray(origin.parts))throw Error('Nie można odtworzyć pierwotnego ruchu magazynowego.');
 for(const [i,m] of doc.modules.entries()){
  const source=origin.lines[i];
  if(!source)throw Error('Brak historii modułu '+m.serial+'.');
  // No stock movement occurred for a duplicate receipt or missing issue.
  if(doc.direction==='PZ'&&!source.accepted||doc.direction==='WZ'&&!source.stock)continue;
  if(inventorySeq>source.lastSeq||(moduleTouched.get(m.serial)||0)>source.lastSeq)
   throw Error('Moduł '+m.serial+' ma późniejsze operacje lub inwentaryzację. Nie można bezpiecznie usunąć dokumentu.');
  const current=modules.get(m.serial);
  if(doc.direction==='PZ'){
   if(!current||current.receiptDocumentId!==doc.id||current.status!==m.status||!sameType(current,m))
    throw Error('Moduł '+m.serial+' nie jest już na stanie z tego przyjęcia.');
  }else if(current)throw Error('Moduł '+m.serial+' jest już na stanie. Usunięcie WZ spowodowałoby podwojenie.');
 }
 for(const source of origin.parts){
  const current=parts.get(source.key);
  if(partTouched.get(source.key)!==doc.id||!current||current.quantity!==source.after.quantity)
   throw Error('Część '+source.after.name+' ma późniejsze ruchy lub inwentaryzację. Nie można bezpiecznie usunąć dokumentu.');
 }
 for(const [i,m] of doc.modules.entries()){
  const source=origin.lines[i];
  if(doc.direction==='PZ'){
   if(!source.accepted)continue;
   modules.delete(m.serial);labels.delete(m.serial);
  }else{
   if(!source.stock)continue;
   modules.set(source.stock.serial,{...source.stock});
   if(source.label)labels.set(source.stock.serial,{...source.label});
  }
  moduleTouched.set(m.serial,seq);
 }
 for(const source of origin.parts){
  if(source.before)parts.set(source.key,{...source.before});else parts.delete(source.key);
  partTouched.set(source.key,seq);
 }
}
