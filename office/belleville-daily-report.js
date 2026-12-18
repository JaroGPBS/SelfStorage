// Owner-only daily report. All selections and PDF/EML generation are local.
(()=>{
'use strict';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const val=v=>v==null||v===''?'—':String(v);
const dateText=date=>date.split('-').reverse().join('.');
const settingsUrl='/api/belleville-eml-settings?daily=1';
const directions=[['PZ','Przyjęcia (PZ)'],['WZ','Wydania (WZ)']];
const transitions=[['NOK','OK','NOK → OK'],['OK','NOK','OK → NOK']];
function render(host,report,current){
 const docs=report.documents||[],changes=report.statusChanges||[];
 const groups=[
  ...directions.map(([id,title])=>({id,title,items:docs.filter(d=>d.direction===id),document:true})),
  ...transitions.map(([from,to,title])=>({id:from+to,title,items:changes.filter(c=>c.from===from&&c.to===to)}))
 ];
 const sections=groups.map(g=>'<section class="daily-section"><h3><label><input type="checkbox" data-daily-group="'+g.id+'" '+(g.items.length?'checked':'disabled')+'> '+g.title+' <span class="daily-count">'+g.items.length+'</span></label></h3>'+
  (g.items.length?'<div class="daily-table-wrap"><table class="table daily-table"><thead><tr><th></th>'+
   (g.document?'<th>Dokument</th><th>Godzina</th><th>Trasa</th><th>Kierowca</th><th>'+(g.id==='PZ'?'Przyjął':'Wydał')+'</th><th>Moduły</th>':'<th>Typ modułu</th><th>Numer seryjny</th><th>Zmiana statusu</th><th>Godzina</th>')+
   '</tr></thead><tbody>'+g.items.map((item,i)=>'<tr><td><input type="checkbox" data-daily-item="'+g.id+':'+i+'" checked aria-label="Uwzględnij '+esc(g.document?item.number:item.serial)+'"></td>'+
   (g.document?'<td><strong>'+esc(item.number)+'</strong></td><td>'+esc(val(item.time))+'</td><td>'+esc(val(item.route))+'</td><td>'+esc(val(item.driver))+'</td><td>'+esc(val(item.worker))+'</td><td class="daily-qty">'+item.modules.length+'</td>':
    '<td>'+esc(item.type)+'</td><td>'+esc(item.serial)+'</td><td><strong class="'+(item.to==='OK'?'daily-ok':'daily-nok')+'">'+esc(item.from+' → '+item.to)+'</strong></td><td>'+esc(val(item.time))+'</td>')+'</tr>').join('')+'</tbody></table></div>':'<p class="daily-none">Brak ruchów.</p>')+'</section>').join('');
 host.innerHTML='<div class="daily-report"><div class="daily-head"><div><strong>'+esc(dateText(report.date))+'</strong><span>Magazyn Belleville</span></div><div class="daily-actions"><button type="button" class="btn subtle" data-daily-action="all">Zaznacz wszystko</button><button type="button" class="btn subtle" data-daily-action="none">Odznacz wszystko</button></div></div>'+
  (report.repairSyncPending||report.repairSyncAvailable===false?'<p class="daily-warning">Nie wszystkie naprawy z systemu serwisowego mogły zostać zsynchronizowane. Odśwież dane przed wysłaniem.</p>':'')+
  sections+'<section class="daily-compose"><label for="dailyMailRecipients">Odbiorca e-mail</label><div class="daily-recipient"><input id="dailyMailRecipients" type="text" placeholder="adres e-mail; kolejny adres" autocomplete="off"><button type="button" class="btn subtle" data-daily-action="save-recipient">Zapisz domyślnego odbiorcę</button></div><p class="daily-setting-status" role="status"></p><div class="daily-bottom"><span class="daily-selected"></span><div class="daily-actions"><button type="button" class="btn subtle" data-daily-action="pdf">Pobierz PDF</button><button type="button" class="btn dark" data-daily-action="mail">Generuj e-mail</button></div></div></section></div>';
 const root=host.querySelector('.daily-report'),recipient=root.querySelector('#dailyMailRecipients'),message=root.querySelector('.daily-setting-status');
 const items=g=>[...root.querySelectorAll('[data-daily-item^="'+g.id+':"]')];
 const action=id=>root.querySelector('[data-daily-action="'+id+'"]');
 const picked=()=>{
  const selected={date:report.date,documents:[],statusChanges:[]};
  for(const g of groups)items(g).forEach((el,i)=>{if(el.checked)selected[g.document?'documents':'statusChanges'].push(g.items[i]);});
  return selected;
 };
 const update=()=>{
  for(const g of groups){
   const list=items(g),check=root.querySelector('[data-daily-group="'+g.id+'"]'),count=list.filter(el=>el.checked).length;
   check.checked=!!list.length&&count===list.length;check.indeterminate=count>0&&count<list.length;
  }
  const p=picked(),count=p.documents.length+p.statusChanges.length;
  root.querySelector('.daily-selected').textContent='Wybrano: '+p.documents.length+' dokumentów · '+p.statusChanges.length+' zmian statusu';
  action('mail').disabled=!count;action('pdf').disabled=!count;
 };
 let modified=false;
 recipient.addEventListener('input',()=>{modified=true;});
 root.addEventListener('change',e=>{
  if(e.target.matches('[data-daily-group]')){const group=groups.find(g=>g.id===e.target.dataset.dailyGroup);if(group)items(group).forEach(x=>{x.checked=e.target.checked;});}
  update();
 });
 root.addEventListener('click',async e=>{
  const button=e.target.closest('[data-daily-action]');if(!button||!current())return;
  const id=button.dataset.dailyAction;
  if(id==='all'||id==='none'){root.querySelectorAll('[data-daily-item]').forEach(x=>{x.checked=id==='all';});update();return;}
  if(id==='mail'){window.GPBSBellevilleMail.openDaily(picked(),recipient.value.trim());return;}
  if(id==='pdf'){
   button.disabled=true;message.textContent='Przygotowywanie raportu PDF…';
   try{
    const selected=picked(),bytes=await pdf(selected);if(!current())return;
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),a=document.createElement('a');
    a.href=url;a.download='Ruchy_magazynowe_Belleville_'+selected.date+'.pdf';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);message.textContent='Raport PDF gotowy.';
   }catch(error){if(current())message.textContent=error.message||'Nie udało się wygenerować PDF.';}
   finally{if(current())update();}
   return;
  }
  if(id==='save-recipient'){
   modified=true;button.disabled=true;message.textContent='Zapisywanie…';
   try{
    const response=await fetch(settingsUrl,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({recipients:recipient.value})});
    const result=await response.json();if(!current())return;
    if(!response.ok||!result.ok)throw Error(result.error||'Nie udało się zapisać odbiorcy.');
    message.textContent='Domyślny odbiorca zapisany.';recipient.value=result.recipients.join('; ');
   }catch(error){if(current())message.textContent=error.message||'Błąd zapisu odbiorcy.';}
   finally{if(current())button.disabled=false;}
  }
 });
 update();
 void (async()=>{
  try{
   const response=await fetch(settingsUrl,{credentials:'same-origin',cache:'no-store'}),result=await response.json();
   if(!current())return;
   if(!response.ok||!result.ok)throw Error(result.error||'Brak dostępu do ustawień odbiorcy.');
   if(!modified)recipient.value=result.recipients.join('; ');
   if(!modified&&!recipient.value)message.textContent='Wpisz i zapisz domyślnego odbiorcę przy pierwszym użyciu.';
  }catch(error){if(current())message.textContent='Nie pobrano domyślnego odbiorcy. Wpisz adres ręcznie.';}
 })();
}
async function pdf(report){
 if(!report?.date||!Array.isArray(report.documents)||!Array.isArray(report.statusChanges)||(!report.documents.length&&!report.statusChanges.length))throw Error('Nie wybrano ruchów do raportu.');
 const {lib,fontkit,fontBytes}=await window.GPBSBellevilleCmrPdfDemo.pdfResources();
 const document=await lib.PDFDocument.create();document.registerFontkit(fontkit);
 const reg=await document.embedFont(fontBytes[0],{subset:true}),bold=await document.embedFont(fontBytes[1],{subset:true});
 const ink=lib.rgb(.1,.13,.17),gray=lib.rgb(.36,.39,.43),line=lib.rgb(.79,.82,.86),red=lib.rgb(.71,.14,.19),headerFill=lib.rgb(.96,.97,.98),titleFill=lib.rgb(.87,.90,.93);
 const left=30,right=565,width=535,bottom=37,pad=5,rowSize=9.5,lineHeight=11.5,rowPadding=4;
 let page,y,continuation=null;
 const text=(v,x,at,size=10,font=reg,color=ink)=>page.drawText(String(v),{x,y:at,size,font,color});
 function wrap(value,font,size,max){
  const out=[];
  for(const para of val(value).split(/\r?\n/)){
   let row='';
   for(const word of para.split(/\s+/)){
    const candidate=row?row+' '+word:word;
    if(font.widthOfTextAtSize(candidate,size)<=max){row=candidate;continue;}
    if(row){out.push(row);row='';}
    for(const c of word){if(row&&font.widthOfTextAtSize(row+c,size)>max){out.push(row);row='';}row+=c;}
   }
   out.push(row||' ');
  }
  return out;
 }
 function newPage(){
  page=document.addPage([595.28,841.89]);y=812;
  text('GPBS STORAGE / BELLEVILLE',left,y,10,bold,red);
  const stamp=dateText(report.date);text(stamp,right-bold.widthOfTextAtSize(stamp,10),y,10,bold,gray);
  y-=8;page.drawLine({start:{x:left,y},end:{x:right,y},color:line,thickness:.8});y-=17;
  if(continuation){
   const c=continuation;continuation=null;
   tableTitle(c.title+' (cd.)',c.blockWidth);
   if(c.headers)tableHead(c.headers,c.widths,c.headerSize);
   continuation=c;
  }
 }
 function space(h){if(y-h<bottom)newPage();}
 function paragraph(value,size=10,font=reg,color=ink){
  for(const row of wrap(value,font,size,width)){space(size+3);text(row,left,y,size,font,color);y-=size+3;}
 }
 function rowLines(values,widths,font,size){
  return values.map((v,i)=>wrap(v,font,size,widths[i]-2*pad));
 }
 function rowHeight(values,widths,font=reg,size=rowSize,leading=lineHeight,padding=rowPadding){
  return Math.max(...rowLines(values,widths,font,size).map(a=>a.length))*leading+padding;
 }
 function tableRow(values,widths,{header=false,title=false,size=title?14:rowSize}={}){
  const font=header||title?bold:reg,lines=rowLines(values,widths,font,size);
  const leading=title?17:lineHeight,padding=title?7:rowPadding,baseline=title?16:10;
  const fill=title?titleFill:header?headerFill:null;
  let offset=0,max=Math.max(...lines.map(a=>a.length));
  // Avoid splitting normal multi-line cells between pages when they fit on a
  // fresh continuation page; exceptionally long cells can still paginate.
  const wholeHeight=max*leading+padding;
  if(wholeHeight<=700&&y-bottom<wholeHeight)newPage();
  while(offset<max){
   if(y-bottom<leading+padding)newPage();
   const count=Math.min(max-offset,Math.floor((y-bottom-padding)/leading)),height=count*leading+padding;
   let x=left;
   for(let i=0;i<values.length;i++){
    page.drawRectangle({x,y:y-height,width:widths[i],height,borderWidth:.4,borderColor:line,...(fill?{color:fill}:{})});
    for(let j=0;j<count;j++)if(lines[i][offset+j])text(lines[i][offset+j],x+pad,y-baseline-j*leading,size,font);
    x+=widths[i];
   }
   y-=height;offset+=count;
  }
 }
 const tableHead=(values,widths,size=9)=>tableRow(values,widths,{header:true,size});
 // A title is a merged cell spanning the entire table, not a separate paragraph.
 const tableTitle=(value,blockWidth)=>tableRow([value],[blockWidth],{title:true});
 const titleHeight=(value,blockWidth)=>rowHeight([value],[blockWidth],bold,14,17,7);
 // Same compact column starts on every document. The last cell extends to
 // the right-hand edge of the metadata table, forming one rectangular table
 // without moving the status text away from the adjacent serial number.
 function moduleWidths(items,statusWidth,fullWidth=false){
  const typeWidth=Math.min(150,Math.max(108,...items.map(m=>reg.widthOfTextAtSize(val(m.type),rowSize)+2*pad)));
  const serialWidth=Math.min(width-typeWidth-statusWidth,Math.max(145,...items.map(m=>reg.widthOfTextAtSize(val(m.serial),rowSize)+2*pad)));
  return [typeWidth,serialWidth,fullWidth?width-typeWidth-serialWidth:statusWidth];
 }
 newPage();
 text('RAPORT RUCHÓW MAGAZYNOWYCH',left,y,16,bold);
 y-=12;
 const pz=report.documents.filter(d=>d.direction==='PZ'),wz=report.documents.filter(d=>d.direction==='WZ'),fixed=report.statusChanges.filter(c=>c.from==='NOK'&&c.to==='OK'),damaged=report.statusChanges.filter(c=>c.from==='OK'&&c.to==='NOK');
 for(const [docs,title] of [[pz,'PRZYJĘCIE ZEWNĘTRZNE'],[wz,'WYDANIE ZEWNĘTRZNE']]){
  for(const d of docs){
   const label=title+' — '+d.number;
   const metaHeaders=['Przewoźnik','Kierowca','Samochód','Naczepa / przycz.',d.direction==='PZ'?'Przyjął':'Wydał','Data','Trasa'];
   const metaWidths=[85,90,64,80,87,65,64];
   const meta=[d.carrier,d.driver,d.truck,d.trailer,d.worker,dateText(d.date),d.route];
   const widths=moduleWidths(d.modules,54,true),headers=['Typ maszyny','Numer seryjny','Status'];
   const first=d.modules[0];
   space(titleHeight(label,width)+rowHeight(metaHeaders,metaWidths,bold,8.5)+rowHeight(meta,metaWidths)+(first?rowHeight(headers,widths,bold,9)+rowHeight([first.type,first.serial,first.status],widths):rowHeight(['Brak modułów.'],[width],reg,9)));
   tableTitle(label,width);
   tableHead(metaHeaders,metaWidths,8.5);
   continuation={title:label,blockWidth:width,headers:metaHeaders,widths:metaWidths,headerSize:8.5};
   tableRow(meta,metaWidths);
   continuation=null;
   if(first){
    // No gap: the module header immediately follows the transport data.
    continuation={title:label,blockWidth:width};
    space(rowHeight(headers,widths,bold,9)+rowHeight([first.type,first.serial,first.status],widths));
    continuation=null;
    tableHead(headers,widths);
    continuation={title:label,blockWidth:width,headers,widths};
    for(const m of d.modules)tableRow([m.type,m.serial,m.status],widths);
    continuation=null;
   }else tableRow(['Brak modułów.'],[width],{size:9});
   if(d.comment){
    continuation={title:label,blockWidth:width};
    tableRow(['Komentarz: '+d.comment],[width],{size:9});
    continuation=null;
   }
   y-=12;
  }
 }
 for(const [changes,title] of [[fixed,'ZMIANY STATUSU: NOK → OK'],[damaged,'ZMIANY STATUSU: OK → NOK']]){
  if(!changes.length)continue;
  const widths=moduleWidths(changes,84),headers=['Typ maszyny','Numer seryjny','Zmiana statusu'];
  const blockWidth=widths.reduce((sum,w)=>sum+w,0),label=title+' — '+changes.length;
  space(titleHeight(label,blockWidth)+rowHeight(headers,widths,bold,9)+rowHeight([changes[0].type,changes[0].serial,changes[0].from+' → '+changes[0].to],widths));
  tableTitle(label,blockWidth);
  tableHead(headers,widths);
  continuation={title:label,blockWidth,headers,widths};
  for(const c of changes)tableRow([c.type,c.serial,c.from+' → '+c.to],widths);
  continuation=null;y-=12;
 }
 document.getPages().forEach((p,i)=>p.drawText((i+1)+' / '+document.getPageCount(),{x:535,y:21,size:8,font:reg,color:gray}));
 return document.save();
}
window.GPBSBellevilleDaily={render,pdf};
})();
