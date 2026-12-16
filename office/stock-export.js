/* GPBS Storage — stock export. All data comes from the current local snapshot.
   Real XLSX (OOXML ZIP), no external dependencies and no extra D1 requests. */
(function(){
  'use strict';
  const encoder=new TextEncoder();
  const xml=v=>String(v??'').replace(/[&<>"']/g,ch=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'
  }[ch])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'');
  const xmlHeader='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const relRoot='http://schemas.openxmlformats.org/package/2006/relationships';
  const colName=n=>{
    let name='';
    for(let i=n+1;i>0;i=Math.floor((i-1)/26))name=String.fromCharCode(65+(i-1)%26)+name;
    return name;
  };
  // Catalogue order within each group; never conflate e.g. indoor CU and BLOQ.IT CU.
  function orderedGroups(groups){
    const rank=g=>{
      const key=String(g.id||'').toLowerCase().replace(/[^a-z0-9]/g,'');
      const name=String(g.name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
      const order=[['outdoor'],['indoor'],['bq','bloqit','blockit'],['newgen'],['bap']];
      const index=order.findIndex(names=>names.includes(key)||names.includes(name));
      return index<0?order.length:index;
    };
    return groups.slice().sort((a,b)=>rank(a)-rank(b));
  }
  function stockSheets(groups,status,{includeSerials=true}={}){
    const ordered=orderedGroups(groups);
    const itemsFor=(t,s)=>t.items.filter(m=>String(m.status).toUpperCase()===s);
    const sheets=[];
    // Omit empty types (and therefore empty groups) separately for each sheet.
    function layout(statuses){
      const selected=ordered.map(g=>({...g,types:g.types.filter(t=>statuses.some(s=>itemsFor(t,s).length))}))
        .filter(g=>g.types.length);
      const columns=selected.flatMap(g=>g.types);
      if(!columns.length)return null;
      const first=['Grupa'],second=['Typ'],merges=[],groupEnds=[];
      for(const [i,g] of selected.entries()){
        const start=first.length;
        first.push(g.name,...Array(g.types.length-1).fill(null));
        second.push(...g.types.map(t=>t.type));
        if(g.types.length>1)merges.push(colName(start)+'1:'+colName(first.length-1)+'1');
        if(i<selected.length-1)groupEnds.push(first.length-1);
      }
      return {first,second,merges,groupEnds,columns};
    }
    const both=status==='both';
    const combined=both||status==='sum'||status==='all';
    if(combined&&!both){
      const l=layout(['OK','NOK']);
      if(l){
        const ok=l.columns.map(t=>itemsFor(t,'OK').length),nok=l.columns.map(t=>itemsFor(t,'NOK').length);
        sheets.push({name:'Suma',rows:[l.first,l.second,['OK',...ok],['NOK',...nok],
          ['Razem',...ok.map((n,i)=>n+nok[i])]],merges:l.merges,groupEnds:l.groupEnds,stock:true,headerRows:2,boldRows:5});
      }
    }
    for(const s of combined?['OK','NOK']:[String(status).toUpperCase()]){
      const l=layout([s]);
      if(!l){
        // Explicit OK + NOK request still gets both tabs, but no zero-stock columns.
        if(both)sheets.push({name:s,rows:[['Brak modułów '+s+' w wybranym zakresie.']]});
        continue;
      }
      const serials=l.columns.map(t=>itemsFor(t,s).map(m=>String(m.serial??'')));
      const rows=[l.first,l.second,['Ilość',...serials.map(a=>a.length)]];
      if(includeSerials){
        const max=Math.max(0,...serials.map(a=>a.length));
        for(let i=0;i<max;i++)rows.push([i===0?'Numery seryjne':null,...serials.map(a=>a[i]??null)]);
      }
      sheets.push({name:s,rows,merges:l.merges,groupEnds:l.groupEnds,stock:true,headerRows:2,boldRows:3});
    }
    if(!sheets.some(s=>s.stock))throw Error('Brak modułów o wybranym stanie.');
    return sheets;
  }
  function sheetXml(sheet){
    const {rows,merges=[],groupEnds=[],stock=false,headerRows=1,boldRows=headerRows}=sheet;
    const groupBorders=new Set(groupEnds);
    const width=Math.max(1,...rows.map(row=>row.length));
    const last=colName(width-1);
    const cell=(value,r,c)=>{
      const ref=colName(c)+(r+1);
      const base=stock?(r===0?3:r===1?4:r<boldRows?5:0):r<headerRows?1:r<boldRows?2:0;
      const border=groupBorders.has(c);
      // Only numeric quantities are centered; row labels and serial text keep their styles.
      const quantity=stock&&r>=headerRows&&r<boldRows&&typeof value==='number'&&Number.isFinite(value);
      const style=quantity?12+(border?1:0):base+(border?6:0);
      const start='<c r="'+ref+'" s="'+style+'"';
      // Include blank boundary cells so the line continues through empty S/N rows.
      if(value===null||value===undefined||value==='')return border?start+'/>':'';
      return typeof value==='number'&&Number.isFinite(value)
        ?start+'><v>'+value+'</v></c>'
        :start+' t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
    };
    const widths=Array.from({length:width},(_,i)=>{
      const longest=rows.reduce((n,row,r)=>Math.max(n,String(row[i]??'').length*(stock?(r===0?16/11:r===1?14/11:r<boldRows?12/11:1):1)),0);
      return '<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+Math.min(60,Math.max(14,Math.ceil(longest+3)))+'" customWidth="1"/>';
    }).join('');
    return xmlHeader+'<worksheet xmlns="'+ns+'"><dimension ref="A1:'+last+rows.length+'"/>'+
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="'+headerRows+'" topLeftCell="A'+(headerRows+1)+'" activePane="bottomLeft" state="frozen"/>'+
      '<selection pane="bottomLeft" activeCell="A'+(headerRows+1)+'" sqref="A'+(headerRows+1)+'"/></sheetView></sheetViews>'+
      '<sheetFormatPr defaultRowHeight="17"/><cols>'+widths+'</cols><sheetData>'+
      rows.map((row,r)=>{
        const height=stock?(r===0?25:r===1?22:r<boldRows?19:null):null;
        return '<row r="'+(r+1)+'"'+(height?' ht="'+height+'" customHeight="1"':'')+'>'+row.map((v,c)=>cell(v,r,c)).join('')+'</row>';
      }).join('')+
      '</sheetData>'+(merges.length?'<mergeCells count="'+merges.length+'">'+merges.map(ref=>'<mergeCell ref="'+ref+'"/>').join('')+'</mergeCells>':'')+'</worksheet>';
  }
  // Style pairs: identical fonts/fills with and without a black group divider.
  const formats=[
    {font:0,fill:0},{font:1,fill:2,center:true},{font:1,fill:0},
    {font:2,fill:2,center:true},{font:3,fill:2,center:true},{font:4,fill:0}
  ];
  const xf=(format,border)=>'<xf numFmtId="0" fontId="'+format.font+'" fillId="'+format.fill+'" borderId="'+border+'" xfId="0"'+
    (format.font?' applyFont="1"':'')+(format.fill?' applyFill="1"':'')+(border?' applyBorder="1"':'')+
    (format.center?' applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>':'/>');
  const styles=xmlHeader+'<styleSheet xmlns="'+ns+'">'+
    '<fonts count="5">'+[11,11,16,14,12].map((size,i)=>'<font>'+(i?'<b/>':'')+'<sz val="'+size+'"/><name val="Calibri"/></font>').join('')+'</fonts>'+
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE3E8EE"/><bgColor indexed="64"/></patternFill></fill></fills>'+
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>'+
      '<border><left/><right style="medium"><color rgb="FF000000"/></right><top/><bottom/><diagonal/></border></borders>'+
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    '<cellXfs count="14">'+formats.map(f=>xf(f,0)).join('')+formats.map(f=>xf(f,1)).join('')+
      xf({font:4,fill:0,center:true},0)+xf({font:4,fill:0,center:true},1)+'</cellXfs>'+
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  function workbookBlob(sheets){
    const entries=[
      ['[Content_Types].xml',xmlHeader+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+
        sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>'],
      ['_rels/.rels',xmlHeader+'<Relationships xmlns="'+relRoot+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml',xmlHeader+'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><bookViews><workbookView/></bookViews><sheets>'+
        sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels',xmlHeader+'<Relationships xmlns="'+relRoot+'">'+
        sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+
        '<Relationship Id="rId'+(sheets.length+1)+'" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml',styles],
      ...sheets.map((sheet,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',sheetXml(sheet)])
    ];
    return zip(entries);
  }
  function crc32(bytes){
    let crc=0xffffffff;
    for(const b of bytes){
      crc^=b;
      for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    return (crc^0xffffffff)>>>0;
  }
  function zip(files){
    const local=[],central=[];
    let offset=0,centralBytes=0;
    for(const [filename,content] of files){
      const name=encoder.encode(filename),data=encoder.encode(content);
      const checksum=crc32(data);
      const localHeader=new Uint8Array(30+name.length);
      const v=new DataView(localHeader.buffer);
      v.setUint32(0,0x04034b50,true);
      v.setUint16(4,20,true);
      v.setUint16(6,0x0800,true); // UTF-8 filenames
      v.setUint16(8,0,true); // STORE (no compressor, works offline)
      v.setUint32(14,checksum,true);
      v.setUint32(18,data.length,true);
      v.setUint32(22,data.length,true);
      v.setUint16(26,name.length,true);
      localHeader.set(name,30);
      local.push(localHeader,data);
      const entry=new Uint8Array(46+name.length);
      const c=new DataView(entry.buffer);
      c.setUint32(0,0x02014b50,true);
      c.setUint16(4,20,true);
      c.setUint16(6,20,true);
      c.setUint16(8,0x0800,true);
      c.setUint16(10,0,true);
      c.setUint32(16,checksum,true);
      c.setUint32(20,data.length,true);
      c.setUint32(24,data.length,true);
      c.setUint16(28,name.length,true);
      c.setUint32(42,offset,true);
      entry.set(name,46);
      central.push(entry);
      centralBytes+=entry.length;
      offset+=localHeader.length+data.length;
    }
    const end=new Uint8Array(22),v=new DataView(end.buffer);
    v.setUint32(0,0x06054b50,true);
    v.setUint16(8,files.length,true);
    v.setUint16(10,files.length,true);
    v.setUint32(12,centralBytes,true);
    v.setUint32(16,offset,true);
    return new Blob([...local,...central,end],{
      type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
  }
  function download(sheets,filename){
    const url=URL.createObjectURL(workbookBlob(sheets));
    let a;
    try{
      a=document.createElement('a');a.href=url;a.download=filename+'.xlsx';a.style.display='none';
      document.body.append(a);a.click();
    }finally{
      a?.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    }
  }
  window.GPBSStockExport=Object.freeze({stockSheets,workbookBlob,download,orderedGroups});
})();
