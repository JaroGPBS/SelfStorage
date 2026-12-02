// GPBS Storage — authenticated, read-only WZ extraction for Office PL.
// Whole-page metadata and a separate enlarged-table pass. No D1/R2 writes.
import {verifyWorkerSession,workerAuthReady,workerJson} from '../../lib/pl-worker-auth.js';
import {verifyRememberSession} from '../../lib/pl-office-remember.js';
import {readValidatedPhoto} from '../../lib/pl-r2-photos.js';
import {listRoutePartsWithAliases,normalizeRoutePart} from '../../lib/pl-route-parts.js';

const ROLES=new Set(['ADMIN','KIEROWNIK','KOORDYNATOR']);
const AI_MODEL='@cf/cloudflare/clairic';
const MAX_AI_BYTES=4*1024*1024;
const MAX_ROWS=150;
const fail=(error,status=400)=>workerJson({ok:false,error},status);

function base64Image(bytes){
  const chunk=24576; // divisible by 3; no base64 padding between blocks.
  let encoded='';
  for(let i=0;i<bytes.length;i+=chunk)
    encoded+=btoa(String.fromCharCode(...bytes.subarray(i,i+chunk)));
  return encoded;
}
function clean(value,max){
  return String(value??'').replace(/[\x00-\x1f\x7f]/g,' ')
    .replace(/\s+/g,' ').trim().slice(0,max);
}
function validISODate(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+'T00:00:00Z');
  return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;
}
const extractValue=(result,key)=>result?.answers?.[key]?.value??null;
function validRowNumber(value){
  const v=Number(value);
  return Number.isSafeInteger(v)&&v>=1&&v<=MAX_ROWS?v:null;
}
function readCount(answer,key){
  const field=answer?.answers?.[key];
  const count=validRowNumber(field?.value);
  const confidence=Number(field?.confidence??0);
  return count&&(confidence>=.55||field?.valid===true)?count:null;
}
function catalogueMatch(name,code,parts){
  const normName=normalizeRoutePart(name);
  const normCode=normalizeRoutePart(code);
  if(normCode){
    const byCode=parts.filter(part=>normalizeRoutePart(part.code)===normCode);
    if(byCode.length===1)return byCode[0];
  }
  if(normName){
    const byName=parts.filter(part=>[part.name,...(part.aliases||[])].some(value=>normalizeRoutePart(value)===normName));
    if(byName.length===1)return byName[0];
  }
  return null; // No fuzzy guesses or automatic substitution.
}
function normalizedRow(raw,hint=null){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const position=validRowNumber(raw.position??raw.rowNumber??raw.row??hint);
  const name=clean(raw.partName??raw.name,180);
  const code=clean(raw.partCode??raw.code,100).toUpperCase();
  const rawQty=raw.quantity;
  const numeric=rawQty===null||rawQty===undefined||rawQty===''?NaN:Number(rawQty);
  const quantity=Number.isSafeInteger(numeric)&&numeric>=1&&numeric<=999999?numeric:null;
  if(!name&&!code)return {position,partName:'',partCode:'',quantity:null,review:true};
  return {position,partName:name,partCode:code,quantity,review:quantity===null};
}
function reconcileRow(first,second){
  if(!first)return second;
  if(!second)return first;
  if(!second.partName&&!second.partCode)return first;
  if(!first.partName&&!first.partCode)return second;
  const a=normalizeRoutePart(first.partName||first.partCode);
  const b=normalizeRoutePart(second.partName||second.partCode);
  const agrees=a===b||a.includes(b)||b.includes(a);
  // Prefer a complete description, but force manual review on contradictions.
  const chosen=(second.partName.length>first.partName.length)?second:first;
  return {
    position:chosen.position||first.position||second.position,
    partName:chosen.partName,
    partCode:chosen.partCode||first.partCode||second.partCode,
    quantity:!agrees||first.quantity!==null&&second.quantity!==null&&
      first.quantity!==second.quantity?null:(chosen.quantity??first.quantity??second.quantity),
    review:first.review||second.review||!agrees
  };
}
// "Lp." identifies a paczkomat/set on the WZ, NOT a single part.
// A single numbered row can contain the machine and many separate accessories.
function isSerialCode(code){
  return /^\d{2}\/[A-Z]{2,}\d{5,}$/i.test(String(code||'').trim());
}
function isLocationText(value){
  return /^(?:dino|stokrotka|żabka|zabka|biedronka|lidl|kaufland|auchan|jan[oó]w|ul[.\s]|os[.\s]|adres\b|miasto\b|montaż\b|montaz\b|lokalizacja\b)\b/i
    .test(String(value||'').trim());
}
function namedComponent(raw,position){
  const item=normalizedRow(raw,position);
  if(!item)return null;
  let name=item.partName.replace(/^\*+\s*|\s*\*+$/g,'').trim();
  if(!name||isLocationText(name))return null;
  const prefix=name.match(/^[*"\s]*(\d{1,5})\s*[x×]\s*(\S.+)$/i);
  let quantity=item.quantity;
  if(prefix){
    name=prefix[2].replace(/^\*+\s*|\s*\*+$/g,'').trim();
    if(quantity===null)quantity=Number(prefix[1]);
  }
  const code=isSerialCode(item.partCode)?'':item.partCode;
  return {...item,position,partName:name,partCode:code,quantity};
}
function splitRecognizableParts(row,position){
  // Conservative fallback for a legacy compound OCR string. Split ONLY at
  // spaced separators (not inside an SAP or serial number like 26/SUX...).
  // Place names/addresses are never added as catalogue parts.
  const raw=String(row.partName||'');
  if(!/\s\/\s|[;\n]/.test(raw))return [];
  const fragments=raw.split(/\s+\/\s+|[;\n]/g);
  const extracted=[];
  const partPattern=/\b(?:standard|outdoor|indoor|new\s?gen|bq|dach|daszek|os[lł]ona|kotw[ay]|rynna|s[lł]upek|separator|dzielenie|p[lł]yta|wspornik|adapter|modu[lł]|zasilacz|okablowanie|kabel|przew[oó]d|listwa|drzwi|panel|ramka|kratka|za[sś]lepka|[uü]chwyt|led)\b/i;
  for(const fragment of fragments){
    const text=fragment.replace(/^\*+\s*|\s*\*+$/g,'').trim();
    const multiplied=text.match(/^[*"\s]*(\d{1,5})\s*[x×]\s*(.+)$/i);
    const candidate=multiplied?multiplied[2].trim():text;
    if(candidate.length<2||isLocationText(candidate))continue;
    if(!multiplied&&!partPattern.test(candidate))continue;
    const item=namedComponent({
      partName:candidate,partCode:'',
      quantity:multiplied?Number(multiplied[1]):(extracted.length===0?row.quantity:null)
    },position);
    if(item){
      item.review=true; // A rule-based split always requires confirmation.
      extracted.push(item);
    }
  }
  return extracted;
}
function componentItems(raw,position){
  if(!Array.isArray(raw))return [];
  const items=[];
  for(const candidate of raw.slice(0,60)){
    const item=namedComponent(candidate,position);
    if(!item)continue;
    const split=splitRecognizableParts(item,position);
    if(split.length)items.push(...split);
    else items.push(item);
  }
  return items;
}
function dedupeWithinSource(components){
  const seen=new Map();
  for(const component of components){
    const key=normalizeRoutePart(component.partName)+'|'+
      normalizeRoutePart(component.partCode);
    if(!key||key==='|')continue;
    const existing=seen.get(key);
    if(!existing){seen.set(key,{...component});continue;}
    // Two model passes describing the same component are NOT two items.
    // Never sum a duplicate AI observation; flag conflicting quantities.
    if(existing.quantity!==component.quantity){
      if(existing.quantity===null)existing.quantity=component.quantity;
      else if(component.quantity!==null){existing.quantity=null;existing.review=true;}
    }
    existing.review=existing.review||component.review;
  }
  return [...seen.values()];
}
function parseTableAnswer(tableAnswer,expectedRows,parts){
  const byPosition=new Map();
  const unknown=[];
  const entries=Array.isArray(extractValue(tableAnswer,'items'))
    ?extractValue(tableAnswer,'items').slice(0,MAX_ROWS):[];
  const tableCount=readCount(tableAnswer,'printed_positions');
  const anchored=Math.max(expectedRows||0,tableCount||0);
  const plausibleLast=anchored
    ?Math.min(MAX_ROWS,anchored+Math.max(3,Math.ceil(anchored*.1)))
    :Math.min(MAX_ROWS,Math.max(50,entries.length+10));
  const rowConfidence=Number(tableAnswer?.answers?.items?.confidence??1);
  for(const entry of entries){
    const row=normalizedRow(entry);
    if(!row)continue;
    if(row.position&&row.position<=plausibleLast)
      byPosition.set(row.position,reconcileRow(byPosition.get(row.position),row));
    else if(row.partName||row.partCode){
      row.position=null;
      row.review=true;
      unknown.push(row);
    }
  }
  for(let position=1;position<=Math.min(anchored||0,20);position++){
    const answer=tableAnswer?.answers?.['row_'+position];
    const row=normalizedRow(answer?.value,position);
    if(!row||!row.partName&&!row.partCode)continue;
    if(Number(answer?.confidence??1)<.75)row.review=true;
    byPosition.set(position,reconcileRow(byPosition.get(position),row));
  }
  const detectedNums=(Array.isArray(extractValue(tableAnswer,'row_numbers'))
    ?extractValue(tableAnswer,'row_numbers'):[])
    .map(validRowNumber).filter(position=>position&&position<=plausibleLast);
  const maxEnumerated=detectedNums.length?Math.max(...detectedNums):0;
  const lastFound=Math.max(0,...byPosition.keys());
  const count=Math.max(anchored,maxEnumerated,lastFound);
  const bounded=Math.min(plausibleLast,Math.max(count,byPosition.size+unknown.length));
  for(const row of unknown){
    for(let position=1;position<=bounded;position++){
      if(!byPosition.has(position)){row.position=position;byPosition.set(position,row);break;}
    }
  }

  const allParts=extractValue(tableAnswer,'components_all');
  const byGlobalPosition=new Map();
  if(Array.isArray(allParts)){
    for(const item of allParts.slice(0,MAX_ROWS)){
      const position=validRowNumber(item?.position);
      if(!position||position>bounded)continue;
      const normalized=namedComponent(item,position);
      if(!normalized)continue;
      if(!byGlobalPosition.has(position))byGlobalPosition.set(position,[]);
      byGlobalPosition.get(position).push(normalized);
    }
  }

  const lines=[];
  const missingPositions=[];
  let missingQuantities=0,unmatched=0,splitFallbacks=0;
  let recognized=0,overflow=false;
  for(let position=1;position<=bounded;position++){
    const row=byPosition.get(position);
    const indexedField=tableAnswer?.answers?.['row_'+position+'_components'];
    const local=componentItems(indexedField?.value,position);
    const global=componentItems(byGlobalPosition.get(position),position);
    // Prefer row-targeted recognition when it identifies multiple parts.
    // Use the full-table list to recover accessories the row pass missed.
    let combined=dedupeWithinSource([...local,...global]);
    if(row&&(row.partName||row.partCode)){
      const fallback=splitRecognizableParts(row,position);
      // Clairic can return a lone accessory but miss the machine model.
      // Use obvious printed separators to recover missing source fragments.
      if(fallback.length>combined.length){
        const augmented=dedupeWithinSource([...combined,...fallback]);
        if(augmented.length>combined.length)splitFallbacks++;
        combined=augmented;
      }
      if(!combined.length){
        const raw=namedComponent(row,position);
        if(raw)combined=[{...raw,review:true}];
      }
    }
    if(!combined.length){
      missingPositions.push(position);
      combined=[{position,partName:'',partCode:'',quantity:null,
        review:true,missing:true}];
    }else{
      recognized++;
      // Keep component order as printed (machine before attached parts).
      if(row?.partName&&combined.length>1){
        const source=normalizeRoutePart(row.partName);
        const positionInSource=item=>{
          const name=normalizeRoutePart(item.partName);
          const index=name?source.indexOf(name):-1;
          return index>=0?index:999999;
        };
        combined.sort((a,b)=>positionInSource(a)-positionInSource(b));
      }
    }
    if(lines.length+combined.length>MAX_ROWS){
      overflow=true;
      combined=combined.slice(0,Math.max(0,MAX_ROWS-lines.length));
    }
    for(const component of combined){
      const match=catalogueMatch(component.partName,component.partCode,parts);
      if(!match&&component.partName)unmatched++;
      if(component.quantity===null&&component.partName)missingQuantities++;
      lines.push({
        position,partName:component.partName,partCode:component.partCode||'',
        catalogPartId:match?.id||'',quantity:component.quantity,
        review:component.review||!match||rowConfidence<.75||component.quantity===null,
        missing:Boolean(component.missing)
      });
    }
    if(lines.length>=MAX_ROWS)break;
  }
  return {lines,expected:bounded,recognized,missingPositions,
    missingQuantities,unmatched,splitFallbacks,overflow};
}
function rowField(position){
  return {
    type:'object',
    instructions:'Odczytaj surowy opis TYLKO wiersza Lp. '+position+
      ' z tabeli Wydane paczkomaty; nie sąsiedniego wiersza.',
    properties:{
      partName:{type:'text',instructions:'Pełny drukowany tekst w tym wierszu. To materiał źródłowy do kontroli.'},
      partCode:{type:'text',instructions:'Indeks SAP/GPBS, nie numer seryjny ani adres.'},
      quantity:{type:'number',integer:true,
        instructions:'Ilość głównego modułu tylko gdy wyraźnie podana, inaczej null.'}
    }
  };
}
function rowComponentsField(position){
  return {
    type:'list',max_items:40,
    instructions:'Dla wiersza Lp. '+position+' wypisz OSOBNO wszystkie fizyczne elementy '+
      'wydawane w tej pozycji, NIE jeden długi opis. Np. STANDARD CFM-Q, dach uniwersalny, '+
      'osłona przyłącza i 4x kotwa trójkątna to cztery osobne rekordy z ilościami. '+
      'Fragmenty po znaku / odczytaj pojedynczo, dopóki nie skończą się części. '+
      'Nazwy sklepów (Dino, Żabka, Stokrotka), ulice, adresy, miejscowości, montaż, '+
      'numer seryjny i lokalizacja NIE są częściami — pomiń je. '+
      'Jeżeli ilość nie jest czytelna, wpisz null. Nie zgaduj ilości. '+
      'Zachowaj pełną nazwę każdej osobnej części.',
    items:{type:'object',properties:{
      partName:{type:'text',instructions:'Jedna nazwa części, bez adresu, sklepu i opisu innych części.'},
      partCode:{type:'text',instructions:'Tylko indeks SAP/GPBS tej części, nigdy numer seryjny.'},
      quantity:{type:'number',integer:true,
        instructions:'Ilość sztuk tej konkretnej części, null jeżeli brak wiarygodnej ilości.'}
    }}
  };
}
// Diagnostic export: values returned by the model BEFORE deduplication,
// catalogue matching, filtering locations or deriving missing quantities.
// Kept only in the authenticated response, not persisted to D1/R2.
function rawAiValue(value){
  if(value===null||value===undefined||value==='')return 'nie odczytano';
  if(typeof value==='string')return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,' ').trim();
  if(typeof value==='number'||typeof value==='boolean')return String(value);
  return JSON.stringify(value);
}
function rawAiRow(item,position=null){
  if(!item||typeof item!=='object')return rawAiValue(item);
  const pos=item.position??item.rowNumber??item.row??position;
  const leading=pos!==null&&pos!==undefined?'Lp. '+rawAiValue(pos)+' | ':'';
  return leading+'nazwa: '+rawAiValue(item.partName??item.name)+
    ' | ilość: '+rawAiValue(item.quantity)+
    ' | indeks z AI: '+rawAiValue(item.partCode??item.code);
}
function formatRawAiOutput(headerAnswer,tableAnswer){
  const head=headerAnswer?.answers||{};
  const table=tableAnswer?.answers||{};
  const lines=[
    'WZ — SUROWY ODCZYT AI (PRZED PRZETWARZANIEM)',
    'Wyniki niezależnych pól modelu: bez sumowania, deduplikacji i dopasowania do katalogu.',
    'Powtórzenia pomiędzy sekcjami są celowo zachowane, aby znaleźć źródło błędów.',
    '',
    'NAGŁÓWEK DOKUMENTU',
    'Numer trasy: '+rawAiValue(head.route_number?.value),
    'Data załadunku: '+rawAiValue(head.loading_date?.value),
    'Liczba Lp. z całego zdjęcia: '+rawAiValue(head.printed_positions?.value),
    'Liczba Lp. z tabeli: '+rawAiValue(table.printed_positions?.value),
    'Numery Lp. rozpoznane w tabeli: '+rawAiValue(table.row_numbers?.value),
    ''
  ];
  const section=(title,key)=>{
    lines.push(title);
    const entries=table[key]?.value;
    if(Array.isArray(entries)&&entries.length){
      for(let i=0;i<entries.length;i++)
        lines.push((i+1)+'. '+rawAiRow(entries[i]));
    }else lines.push('Brak odczytu.');
    lines.push('');
  };
  section('PEŁNE WIERSZE TABELI (items; opisy bez podziału)', 'items');
  section('CZĘŚCI Z CAŁEJ TABELI (components_all)', 'components_all');
  const positions=Object.keys(table).map(key=>{
    const match=/^row_(\d+)(?:_components)?$/.exec(key);
    return match?Number(match[1]):null;
  }).filter(n=>n!==null&&Number.isSafeInteger(n)&&n>0&&n<=MAX_ROWS);
  const sorted=[...new Set(positions)].sort((a,b)=>a-b);
  lines.push('OSOBNE ODCZYTY KAŻDEGO LP.');
  if(!sorted.length)lines.push('Brak oddzielnych odczytów Lp.');
  for(const position of sorted){
    const raw=table['row_'+position]?.value;
    lines.push('Lp. '+position+' — pełny wiersz:');
    lines.push(rawAiRow(raw,position));
    lines.push('Lp. '+position+' — rozpoznane osobne części:');
    const components=table['row_'+position+'_components']?.value;
    if(Array.isArray(components)&&components.length){
      for(let i=0;i<components.length;i++)
        lines.push('  '+(i+1)+'. '+rawAiRow(components[i],position));
    }else lines.push('  Brak odczytu.');
    lines.push('');
  }
  if(!headerAnswer)lines.push('Uwaga: odczyt nagłówka nie powiódł się.');
  if(!tableAnswer)lines.push('Uwaga: odczyt tabeli nie powiódł się.');
  return lines.join('\n');
}
function aiFailureKind(error){
  // AI errors contain account-specific API messages: classify them rather
  // than returning internal provider strings to a browser.
  const code=String(error?.code??error?.cause?.code??'');
  const status=Number(error?.status??error?.cause?.status??0);
  const description=String(error?.message??'')+' '+String(error?.cause?.message??'')+' '+code;
  if(/4006|neurons?|free allocation|daily.{0,20}limit|quota|credit|billing/i.test(description))
    return {id:'quota',status:429,message:'Wyczerpany limit Workers AI. Sprawdź wykorzystanie Neurons w Cloudflare.'};
  if(status===429||/rate.?limit|too many requests|429/i.test(description))
    return {id:'rate',status:429,message:'Workers AI ogranicza liczbę żądań. Spróbuj ponownie później.'};
  if(status===400||status===422||/invalid.{0,24}(schema|field|request)|validation|422|schema/i.test(description))
    return {id:'schema',status:503,message:'Cloudflare odrzucił format zapytania AI. Wymagana poprawka integracji.'};
  if(status===401||status===403||/unauthorized|forbidden|not enabled/i.test(description))
    return {id:'access',status:503,message:'Cloudflare odrzucił dostęp do modelu Workers AI.'};
  if(status===504||status===524||/timeout|timed.?out|deadline|504|524/i.test(description))
    return {id:'timeout',status:503,message:'Workers AI przekroczył czas odpowiedzi.'};
  if(/unavailable|overloaded|capacity|502|503/i.test(description)||status===502||status===503)
    return {id:'unavailable',status:503,message:'Model Workers AI jest chwilowo niedostępny.'};
  return {id:'unknown',status:503,message:'Przetwarzanie AI zakończyło się błędem.'};
}
function aiFailureCode(error){
  const code=String(error?.code??error?.cause?.code??'').slice(0,24);
  const status=Number(error?.status??error?.cause?.status??0);
  return {code:/^[a-z0-9_-]{1,24}$/i.test(code)?code:null,
    httpStatus:Number.isInteger(status)&&status>=400&&status<=599?status:null};
}
async function aiRead(env,photo,fields,state){
  const response=await env.AI.run(AI_MODEL,{
    model:'clairic',state,fields,
    images:[{content_type:photo.type,base64:base64Image(photo.bytes)}]
  });
  if(!response?.answers||typeof response.answers!=='object'){
    // In case the provider returned a structured error object rather than
    // throwing, treat it as a failed inference (not a blank WZ).
    const failure=response?.errors?.[0]||response?.error||{};
    const code=String(failure.code??'');
    const error=Error(String(failure.message||'Invalid Workers AI response'));
    if(code)error.code=code;
    throw error;
  }
  return response;
}
async function checkedPhoto(file){
  if(!(file instanceof Blob)||file.size<100||file.size>MAX_AI_BYTES)
    throw Object.assign(Error('Zdjęcie AI musi mieć maksymalnie 4 MiB.'),{status:413});
  const photo=await readValidatedPhoto(file);
  if(!['image/jpeg','image/png','image/webp'].includes(photo.type))
    throw Object.assign(Error('Odczyt AI obsługuje JPG, PNG lub WEBP.'),{status:415});
  return photo;
}

// Stage 1 diagnostic. One AI request; no catalogue reads or stock writes.
// Exclude document S/N even when the model mistakenly copies the suffix
// of the WZ row into partsText. Do not use a generic "contains digits" rule:
// dimensions and real part indices must remain readable.
function stripStructuredSerials(raw){
  const source=String(raw??'');
  const removed=[];
  const cleaned=source.replace(/(?<![A-Z0-9])(?:\d{1,5}\s*[x×]\s*)?(?:S\s*\/\s*N\s*[:=]?\s*|SN\s*[:=]\s*|numer\s+seryjny\s*[:=]?\s*)?(?:\d{2}\s*[/\\-]\s*[A-Z]{2,7}\s*\d{5,}|\d{2}\s*(?:RQU|CQU|LQU|LSUX|SUX)\s*\d{7,}|(?:RQU|CQU|LQU|LSUX|SUX)\s*\d{7,})(?![A-Z0-9])(?:\s+MZ\b)?/gi,
    token=>{removed.push(token.trim());return ';';});
  return {text:cleaned,removed};
}
function structuredPart(raw){
  const source=clean(raw,240).replace(/^[\s*,;/*]+|[\s*,;/*]+$/g,'').trim();
  if(!source||!/[\p{L}\p{N}]/u.test(source)||isSerialCode(source))return null;
  const prefix=source.match(/^(\d{1,5})\s*[x×]\s*(.+)$/i);
  const name=(prefix?prefix[2]:source).replace(/^\*+\s*|\s*\*+$/g,'').trim();
  if(!name||isSerialCode(name))return null;
  const uncertain=/\[\?\]|NIECZYTELN/i.test(source)||/^\?/.test(source);
  const plate=name.match(/^(\d+(?:[,.]\d+)?)\s*m\s+p[lł]yta(?:\s+betonowa)?$/i);
  if(plate){
    const meters=Number(plate[1].replace(',','.'));
    const quantity=uncertain?null:prefix?(Number(prefix[1])>0?Number(prefix[1]):null):1;
    if([2,2.5,3].includes(meters))return {source,name:'Płyta betonowa '+String(meters).replace('.',',')+' m',quantity,review:quantity===null};
  }
  // An OCR-corrupted plate length must not become a new valid part.
  if(/p[lł]yta/i.test(name)&&/\d/.test(name))return {source,name,quantity:null,review:true};
  if(isLocationText(name)||/^(?:standard|monta[zż]|dostawa|brukowanie)\b/i.test(name))
    return {source,name,quantity:null,review:true};
  // User's WZ convention: a readable part without an explicit multiplier is one unit.
  const malformedQuantity=/^\d+\s*[x×]/i.test(source)&&!prefix;
  const quantity=uncertain||malformedQuantity?null:prefix?Number(prefix[1]):1;
  return {source,name:name.replace(/\*+/g,'').trim(),quantity:quantity!==null&&quantity>0?quantity:null,review:quantity===null||quantity<1};
}
function structuredPreview(answer){
  const d=extractValue(answer,'document')||{};
  const date=clean(d.routeDate,20);
  const routeDate=validISODate(date)?date:'';
  const routeNumber=clean(d.routeNumber,80).toUpperCase();
  const expected=validRowNumber(d.printedPositions);
  const rawRows=extractValue(answer,'locations');
  const rawExtras=extractValue(answer,'additional_parts');
  const warnings=[],locations=[],seen=new Set(),totals=new Map();
  if(!routeNumber||!routeDate)warnings.push('Sprawdź numer i datę trasy.');
  if(!expected)warnings.push('Nie rozpoznano liczby pozycji Lp.');
  if(!Array.isArray(rawRows))warnings.push('Nie rozpoznano tabeli lokalizacji.');
  function addTotal(part){
    if(!part||!part.name)return;
    const key=normalizeRoutePart(part.name.replace(/\./g,' '));
    const prev=totals.get(key)||{name:part.name,quantity:0,unknownCount:0,review:false};
    if(part.quantity!==null&&part.quantity>0)prev.quantity+=part.quantity;
    else prev.unknownCount++;
    prev.review=prev.review||part.review||part.quantity===null;
    totals.set(key,prev);
  }
  for(const entry of (Array.isArray(rawRows)?rawRows:[]).slice(0,MAX_ROWS)){
    if(!entry||typeof entry!=='object')continue;
    const position=validRowNumber(entry.position);
    const locationCode=clean(entry.locationCode,40).toUpperCase().replace(/\s+/g,'');
    const filtered=stripStructuredSerials(String(entry.partsText??'').slice(0,4000));
    const source=filtered.text;
    if(filtered.removed.length)warnings.push('Lp. '+(position??'?')+' – pominięto '+filtered.removed.length+' rozpozn. S/N (numery seryjne nie są częściami).');
    // Source fragments are separated by / or ;, but not inside a serial
    // or index. Also support adjacent marked fragments copied verbatim.
    const fragments=source.replace(/\*\*\s*\/\s*\*\*/g,'**;**')
      .split(/\s+\/\s+|[;\n]+|\*\*\s+(?=\*\*)/);
    const workNotes=fragments.filter(v=>/^\s*\**\s*brukowanie\s*\**\s*$/i.test(v)).map(v=>v.replace(/\*/g,'').trim());
    const parts=fragments.filter(v=>!/^\s*\**\s*brukowanie\s*\**\s*$/i.test(v)).map(structuredPart).filter(Boolean);
    const duplicatePosition=position!==null&&seen.has(position);
    const missingParts=parts.length===0;
    const review=!position||duplicatePosition||!locationCode||!/^[A-Z0-9]+$/.test(locationCode)||missingParts||parts.some(p=>p.review);
    if(duplicatePosition)warnings.push('Powtórzone Lp. '+position+' – powtórzenie nie zostało doliczone do sum.');
    if(missingParts)warnings.push('Brak odczytanych akcesoriów w Lp. '+(position??'?')+' – sprawdź źródło, nie zakładaj że wydano zero.');
    if(position)seen.add(position);
    if(review)warnings.push('Sprawdź Lp. '+(position??'?')+' – '+(locationCode||'brak identyfikatora'));
    if(!duplicatePosition)parts.forEach(addTotal);
    locations.push({position,locationCode,workNotes,parts,review});

  }
  if(expected&&(locations.length!==expected||Array.from({length:expected},(_,i)=>i+1).some(n=>!seen.has(n))))
    warnings.push('Liczba odczytanych lokalizacji nie zgadza się z Lp. na dokumencie.');
  const additional=[];
  for(const item of (Array.isArray(rawExtras)?rawExtras:[]).slice(0,MAX_ROWS)){
    const filtered=stripStructuredSerials(clean(item?.partName,180));
    const name=filtered.text.replace(/[;]+/g,' ').replace(/^[\s*,;/*]+|[\s*,;/*]+$/g,'').trim();
    if(filtered.removed.length){
      warnings.push('Pominięto numer seryjny w tabeli dodatkowych części.');
      // A compound additional entry with an explicit quantity is ambiguous;
      // keep the remaining description for review rather than assume its quantity.
      if(!/[\p{L}\p{N}]/u.test(name))continue;
      const part={name,quantity:null,review:true};additional.push(part);addTotal(part);continue;
    }
    const rawQty=item?.quantity;
    const n=rawQty===null||rawQty===undefined||rawQty===''?NaN:Number(rawQty);
    if(!name)continue;
    const part={name,quantity:Number.isSafeInteger(n)&&n>0&&n<=999999?n:null,review:!Number.isSafeInteger(n)||n<1||n>999999};
    if(part.review)warnings.push('Sprawdź ilość dodatkowej części: '+name);
    additional.push(part);addTotal(part);
  }
  if(answer?.truncated)warnings.push('AI zgłosiło niekompletny odczyt.');
  for(const key of ['document','locations','additional_parts']){
    const field=answer?.answers?.[key];
    if(field?.valid===false||field?.complete===false||Number(field?.confidence??1)<.75)
      warnings.push('Pole '+key+' wymaga sprawdzenia.');
  }
  // Conservative standard pricing after launch promo: $0.24/M input tokens,
  // $0.011/1000 Neurons. Provider input_tokens already includes all passes.
  const inputTokens=Number(answer?.usage?.input_tokens),passes=Number(answer?.usage?.passes);
  const usage={inputTokens:Number.isFinite(inputTokens)&&inputTokens>0?inputTokens:null,
    passes:Number.isFinite(passes)&&passes>0?passes:null,
    estimatedNeurons:Number.isFinite(inputTokens)&&inputTokens>0?Math.ceil(inputTokens*21818/1000000):null};
  return {ok:true,mode:'structured-test',routeNumber,routeDate,expectedPositions:expected,locations,additional,totals:[...totals.values()],warnings,usage,
    rawAiText:JSON.stringify({document:d,locations:rawRows,additional_parts:rawExtras},null,2)};
}
const QWEN_MODEL='@cf/qwen/qwen3.8-27b';
async function runStructuredTest(env,photo,fragment=''){
  const prompt='Przepisz polski dokument WYDANIE PACZKOMATÓW InPost. Wyłącznie JSON: '+
    '{"document":{"routeNumber":null,"routeDate":null,"printedPositions":null},"locations":[{"position":1,"locationCode":null,"partsText":""}],"additional_parts":[]}.\n'+
    'Główna tabela ma Lp. i jedną szeroką kolumnę Rodzaj modułu / Numer seryjny / Lokalizacja. Jeden rekord na każdy Lp.; przepisuj wszystkie zawinięte linie tego samego wiersza. '+
    'Najważniejsze jest dosłowne odczytanie WSZYSTKICH akcesoriów. Po typie STANDARD..., adresie, kodzie paczkomatu i słowie Montaż lub Dostawka występuje blok części, a na końcu numery seryjne. '+
    'partsText: przepisz CAŁY blok pomiędzy Montaż/Dostawka (lub inną czynnością) a pierwszym numerem seryjnym. Teksty otoczone ** są nazwami części, nie pomijaj ich ani tych bez liczby. '+
    'Zachowaj każdy osobny fragment rozdzielony /, oryginalne ilości, kropki i długości. Przykład formatu (nie dane dokumentu): **NAZWA CZĘŚCI** / **3xINNA.CZĘŚĆ** / **2x2,5m Płyta**. Nie ograniczaj się do ostatniego fragmentu ani samych płyt. '+
    'Nie uzupełniaj brakujących części z przykładu. Jeśli nazwa albo ilość nieczytelna, zachowaj widoczny tekst i znak [?]. '+
    'Nie zwracaj typów modułów, numerów seryjnych, adresów ani dopisków do S/N. Numery seryjne (np. 26/RQU123456789) służą wyłącznie jako granica bloku części: pomiń je także wtedy, gdy są rozdzielone przecinkiem, ukośnikiem lub oznaczone gwiazdkami. '+
    'locationCode = dokładny kod paczkomatu, przepisz znak po znaku, nie dodawaj ani nie zamieniaj znaków (w szczególności O/0, I/1, S/5). Nie zgaduj. routeNumber i routeDate z pola Numer Trasy i Data w stopce (YYYY-MM-DD), printedPositions = liczba wierszy głównej tabeli. '+
    'Dodatkowe wydane elementy z osobnej tabeli jako [{"partName":"nazwa","quantity":1}], pomiń puste wiersze. Brak = null. Bez sumowania, bez podpisów i bez komentarzy.'+ (fragment?'\nTo jest '+fragment+' dokumentu z zakładką na sąsiedni fragment. Odczytaj tylko CAŁE wiersze głównej tabeli z widocznym oryginalnym Lp., kodem paczkomatu i pełnym blokiem części. Nie numeruj od nowa. Pomiń wiersze ucięte na górnej lub dolnej krawędzi. Nie zgaduj brakującego tekstu. document: wszystkie pola null; additional_parts: [].':'');
  const result=await env.AI.run(QWEN_MODEL,{
    messages:[{role:'user',content:[
      {type:'text',text:prompt},
      {type:'image_url',image_url:{url:'data:'+photo.type+';base64,'+base64Image(photo.bytes)}}
    ]}],
    stream:false,temperature:0,max_completion_tokens:3000,
    chat_template_kwargs:{enable_thinking:false}
  });
  const choice=result?.choices?.[0];
  const content=choice?.message?.content??result?.response;
  if(typeof content!=='string')throw Error('Qwen did not return text');
  const raw=content.trim().replace(/^<think>[\s\S]*?<\/think>\s*/,'').replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,'');
  let doc;
  try{doc=JSON.parse(raw);}
  catch{throw Object.assign(Error('Qwen returned incomplete or invalid JSON'),{code:'QWEN_JSON'});}
  if(!doc||typeof doc!=='object'||Array.isArray(doc)||!doc.document||!Array.isArray(doc.locations))
    throw Object.assign(Error('Qwen returned invalid JSON structure'),{code:'QWEN_JSON'});
  const preview=structuredPreview({answers:{
    document:{value:doc.document},locations:{value:doc.locations},
    additional_parts:{value:doc.additional_parts}
  },truncated:choice?.finish_reason==='length'});
  const usage=result?.usage||{};
  const tokenCount=v=>Number.isSafeInteger(v)&&v>=0?v:null;
  const inputTokens=tokenCount(usage.prompt_tokens??usage.input_tokens);
  const outputTokens=tokenCount(usage.completion_tokens??usage.output_tokens);
  preview.model=QWEN_MODEL;
  preview.usage={inputTokens,outputTokens,passes:1,
    estimatedNeurons:inputTokens!==null&&outputTokens!==null
      ?Math.round((inputTokens*40909+outputTokens*290909)/10000)/100:null};
  preview.scope='parts-locations';
  preview.rawAiText=JSON.stringify({document:doc.document,locations:doc.locations.map(row=>({position:row?.position,locationCode:row?.locationCode,partsText:row?.partsText})),additional_parts:doc.additional_parts},null,2);
  if(!Array.isArray(doc.additional_parts))preview.warnings.push('Sprawdź tabelę dodatkowych części.');
  return preview;
}


function mergeStructuredFragments(whole,fragments){
  const base=JSON.parse(whole.rawAiText);
  const warnings=[],review=new Set();
  const code=row=>clean(row?.locationCode,40).toUpperCase().replace(/\s+/g,'');
  const validCode=row=>/^[A-Z0-9]+$/.test(code(row));
  const parts=row=>clean(row?.partsText,4000).toUpperCase().replace(/[\s*]+/g,'');
  const equivalent=(a,b)=>code(a)===code(b)&&parts(a)===parts(b);
  const byPosition=(doc,label)=>{
    const map=new Map();
    for(const row of doc.locations||[]){
      const pos=validRowNumber(row?.position);
      if(!pos){warnings.push(label+': pominięto wpis bez czytelnego Lp.');continue;}
      if(map.has(pos)){
        warnings.push(label+': powtórzone Lp. '+pos+' – sprawdź oryginał.');
        review.add(pos);
        continue;
      }
      map.set(pos,row);
    }
    return map;
  };
  const full=byPosition(base,'Cały dokument');
  const rawFragments=fragments.map(f=>({label:f.label,doc:JSON.parse(f.result.rawAiText)}));
  const maps=rawFragments.map(f=>byPosition(f.doc,f.label));
  const positions=[...new Set([...full.keys(),...maps.flatMap(m=>[...m.keys()])])].sort((a,b)=>a-b);
  const locations=[];
  for(const pos of positions){
    const original=full.get(pos);
    const candidates=maps.map(m=>m.get(pos)).filter(row=>row&&validCode(row)&&parts(row));
    let selected=original;
    if(candidates.length){
      const agreed=candidates.every(row=>equivalent(row,candidates[0]));
      const match=!original||!validCode(original)||code(original)===code(candidates[0]);
      if(agreed&&match)selected=candidates[0];
      else if(!original)selected=candidates[0];
      if(!agreed||!match||!original||!equivalent(original,selected)){
        warnings.push('Lp. '+pos+' – odczyty różnią się; sprawdź kod i części na zdjęciu.');
        review.add(pos);
      }
    }else if(original){
      // A boundary row may appear only on the complete page. Never drop it.
      warnings.push('Lp. '+pos+' – brak pełnego potwierdzenia we fragmentach; pozostawiono odczyt całości.');
      review.add(pos);
    }
    if(selected)locations.push({...selected,position:pos});
  }
  const doc={document:base.document,locations,additional_parts:base.additional_parts};
  const preview=structuredPreview({answers:{document:{value:doc.document},locations:{value:locations},additional_parts:{value:doc.additional_parts}}});
  preview.model=QWEN_MODEL;
  preview.scope='parts-locations';
  for(const row of preview.locations)if(review.has(row.position)){
    row.review=true;for(const part of row.parts)part.review=true;
  }
  preview.warnings.push(...warnings);
  if(!Array.isArray(base.additional_parts))preview.warnings.push('Sprawdź tabelę dodatkowych części.');
  if(fragments.length!==2)preview.warnings.push('Nie wszystkie fragmenty zostały odczytane. Sprawdź cały dokument.');
  const results=[whole,...fragments.map(f=>f.result)];
  const sum=key=>results.every(r=>Number.isFinite(r.usage?.[key]))?results.reduce((n,r)=>n+r.usage[key],0):null;
  preview.usage={passes:results.length,attemptedPasses:3,inputTokens:sum('inputTokens'),outputTokens:sum('outputTokens'),
    estimatedNeurons:fragments.length===2?sum('estimatedNeurons'):null};
  preview.rawAiText=JSON.stringify({...doc,usage:preview.usage,passes:[{label:'Cały dokument',...base},...rawFragments.map(f=>({label:f.label,...f.doc}))],warnings:preview.warnings},null,2);
  return preview;
}
async function runFragmentedTest(env,full,top,bottom){
  // Three bounded inferences in one authenticated request. No automatic retries.
  const [whole,upper,lower]=await Promise.allSettled([
    runStructuredTest(env,full),runStructuredTest(env,top,'górny fragment'),runStructuredTest(env,bottom,'dolny fragment')
  ]);
  if(whole.status!=='fulfilled')throw whole.reason;
  const fragments=[];
  if(upper.status==='fulfilled')fragments.push({label:'Górny fragment',result:upper.value});
  if(lower.status==='fulfilled')fragments.push({label:'Dolny fragment',result:lower.value});
  return mergeStructuredFragments(whole.value,fragments);
}

export async function onRequestPost({request,env}){
  const url=new URL(request.url);
  if(request.headers.get('Origin')!==url.origin)
    return fail('Niedozwolona domena.',403);
  if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('multipart/form-data'))
    return fail('Prześlij zdjęcie dokumentu WZ.',415);
  if(!env.DB||!workerAuthReady(env))return fail('Panel Office jest niedostępny.',503);
  let user;
  try{user=await verifyWorkerSession(request,env)||await verifyRememberSession(request,env);}
  catch{return fail('Nie udało się sprawdzić sesji.',503);}
  if(!user)return fail('Zaloguj się ponownie.',401);
  if(!user.apps?.office||!user.markets?.PL||!ROLES.has(user.role))
    return fail('Brak uprawnień do rozpoznawania dokumentów tras PL.',403);
  if(!env.AI||typeof env.AI.run!=='function')
    return fail('Workers AI nie jest skonfigurowane. Możesz wpisać dane ręcznie.',503);
  if(Number(request.headers.get('Content-Length')||0)>3*MAX_AI_BYTES+524288)
    return fail('Zdjęcia do analizy są zbyt duże.',413);
  let form;
  try{form=await request.formData();}
  catch{return fail('Nie udało się odczytać zdjęcia.',400);}
  const fullFile=form.get('photo'),tableFile=form.get('tablePhoto');
  let full,table;
  try{
    full=await checkedPhoto(fullFile);
    table=tableFile?await checkedPhoto(tableFile):full;
  }catch(error){return fail(error?.message||'Nieprawidłowe zdjęcie.',error?.status||400);}
  if(form.get('mode')==='structured-test'){
    const upperFile=form.get('topPhoto'),lowerFile=form.get('bottomPhoto');
    let upper,lower;
    if(upperFile||lowerFile){
      try{upper=await checkedPhoto(upperFile);lower=await checkedPhoto(lowerFile);}
      catch(error){return fail(error?.message||'Nieprawidłowy fragment zdjęcia.',error?.status||400);}
    }
    try{return workerJson(upper&&lower?await runFragmentedTest(env,full,upper,lower):await runStructuredTest(env,full));}
    catch(error){if(error?.code==='QWEN_JSON')return fail('Qwen zwrócił niekompletny lub nieprawidłowy JSON. Sprawdź limit i jakość zdjęcia. Nie zapisano trasy.',503);const issue=aiFailureKind(error);return fail(issue.message,issue.status);}
  }
  try{
    const headerFields={
      route_number:{type:'text',instructions:'Wartość pola Numer Trasy, nie numer WZ ani indeks części.'},
      loading_date:{type:'date',source_only:true,instructions:'Data załadunku w stopce dokumentu (pole Data), w formacie ISO YYYY-MM-DD.'},
      printed_positions:{type:'number',integer:true,instructions:
        'Ile osobnych numerowanych wierszy Lp. znajduje się w głównej tabeli Wydane paczkomaty? '+
        'Liczba ostatniego Lp. w ciągłej numeracji od 1, nie suma sztuk ani liczba innych wpisów.'}
    };
    let headerAnswer=null,tableAnswer=null;
    let headerFailure=null,tableFailure=null;
    try{
      headerAnswer=await aiRead(env,full,headerFields,
        'Polski dokument WZ dla trasy montażowej. Przeczytaj nagłówek i stopkę. '+
        'Nie zgaduj brakujących danych. Nie zwracaj podpisów, nazwisk ani numerów seryjnych.');
    }catch(error){
      headerFailure=error;
      console.error('PL route AI metadata pass failed',{
        category:aiFailureKind(error).id,...aiFailureCode(error)
      });
    }
    const headerCount=readCount(headerAnswer,'printed_positions');
    const tableFields={
      components_all:{
        type:'list',max_items:MAX_ROWS,
        instructions:'Zwróć PŁASKĄ LISTĘ wszystkich osobnych fizycznych części i akcesoriów '+
          'wydanych w głównej tabeli dokumentu WZ. Jedna część = jeden rekord, nie cały wiersz. '+
          'Każda pozycja Lp. może mieć wiele rekordów z TYM SAMYM numerem Lp. '+
          'Przykład: Lp.1: STANDARD CFM-Q / Dino Bógucin / dach uniwersalny / 4x kotwa trójkątna '+
          '=> trzy rekordy: STANDARD CFM-Q, dach uniwersalny, kotwa trójkątna (ilość 4). '+
          'Adresy sklepów, nazwy miejscowości, słowa montaż i numery seryjne nie są częściami. '+
          'Nie zgaduj ilości, brak czytelnej ilości = null.',
        items:{type:'object',properties:{
          position:{type:'number',integer:true,instructions:'Numer Lp. z lewej kolumny, do którego należy część.'},
          partName:{type:'text',instructions:'Jedna fizyczna część lub moduł bez adresu, nie cały wieloczłonowy opis.'},
          partCode:{type:'text',instructions:'Indeks SAP/GPBS tej części, ale nie numer seryjny.'},
          quantity:{type:'number',integer:true,instructions:'Sztuk tej części, null gdy nie podano.'}
        }}
      },
      printed_positions:{type:'number',integer:true,instructions:
        'Liczba numerowanych wierszy w głównej tabeli Wydane paczkomaty. '+
        'Zwróć liczbę ostatniego Lp., nie ilości sztuk.'},
      row_numbers:{type:'list',max_items:MAX_ROWS,items:'number',instructions:
        'Wszystkie numery Lp. z LEWEJ pierwszej kolumny głównej tabeli, po kolei. '+
        'Nie indeksy części, numer trasy ani ilości sztuk.'},
      items:{
        type:'list',max_items:MAX_ROWS,
        instructions:'Przepisz KAŻDY numerowany wiersz Lp. głównej tabeli '+
          '"Wydane paczkomaty" osobno, w kolejności 1,2,3... '+
          'Pełne opisy, każdą nazwę tak jak na wydruku; bez łączenia podobnych pozycji. '+
          'Nie uwzględniaj tabeli uwag, dodatkowych elementów, podpisów i numerów seryjnych.',
        items:{type:'object',properties:{
          position:{type:'number',integer:true,instructions:'Numer Lp. z pierwszej kolumny w tym wierszu.'},
          partName:{type:'text',instructions:'PEŁEN opis/rodzaj modułu lub części z wiersza, także po zawinięciu na kolejną linię.'},
          partCode:{type:'text',instructions:'Indeks SAP/GPBS tylko jeśli jest w tym wierszu.'},
          quantity:{type:'number',integer:true,instructions:'Ilość sztuk z kolumny Ilość; null gdy brak lub jest nieczytelna.'}
        }}
      }
    };
    // Small printed WZ documents benefit from a separate extraction field for
    // EACH numbered row. Limit this to 20 to avoid runaway model work.
    if(headerCount&&headerCount<=20){
      for(let position=1;position<=headerCount;position++){
        tableFields['row_'+position]=rowField(position);
        tableFields['row_'+position+'_components']=rowComponentsField(position);
      }
    }
    try{
      tableAnswer=await aiRead(env,table,tableFields,
        'To jest POWIĘKSZONY FRAGMENT tabeli dokumentu WZ. '+
        'Skup się wyłącznie na tabeli z nagłówkiem "WYDANE PACZKOMATY", kolumnami "Lp.", "Rodzaj i model", "Ilość". '+
        'W KAŻDYM wierszu Lp. wypisz osobno paczkomat/moduł ORAZ każdą dołączoną część (np. daszek, osłona, kotwa). '+
        'Nie łącz modelu, adresu i akcesoriów w jedną nazwę! Lokalizacje i sklepy pomiń. '+
        'Nie traktuj numerów seryjnych, kodów modelu ani indeksów jako ilości.');
    }catch(error){
      tableFailure=error;
      console.error('PL route AI table pass failed',{
        category:aiFailureKind(error).id,...aiFailureCode(error)
      });
    }
    if(!headerAnswer&&!tableAnswer){
      const problem=aiFailureKind(tableFailure||headerFailure);
      return workerJson({ok:false,error:problem.message+
        ' Etap: odczyt nagłówka i tabeli. (AI: '+problem.id+')',
        diagnostic:{stage:'both',reason:problem.id,
          ...aiFailureCode(tableFailure||headerFailure)}},problem.status);
    }
    const routeNumber=clean(extractValue(headerAnswer,'route_number'),80).toUpperCase();
    const rawDate=clean(extractValue(headerAnswer,'loading_date'),20);
    const routeDate=validISODate(rawDate)?rawDate:'';
    // The raw model output must remain copyable even when the catalogue is
    // temporarily unreachable or postprocessing fails.
    const rawAiText=formatRawAiOutput(headerAnswer,tableAnswer);
    const warnings=[];
    let catalogue=[];
    try{const data=await listRoutePartsWithAliases(env.DB);catalogue=data.truncated?[]:data.parts;}
    catch(error){
      console.error('PL route AI catalogue read failed',error?.name||'Error');
      warnings.push('Katalog części jest chwilowo niedostępny. Dane AI możesz skopiować i poprawić ręcznie.');
    }
    let parsed={lines:[],expected:headerCount||0,recognized:0,
      missingPositions:[],missingQuantities:0,unmatched:0,splitFallbacks:0,overflow:false};
    try{parsed=parseTableAnswer(tableAnswer,headerCount,catalogue);}
    catch(error){
      console.error('PL route AI component parsing failed',error?.name||'Error');
      warnings.push('Nie udało się rozdzielić części. Surowy odczyt nadal możesz skopiować.');
    }
    if(headerAnswer?.truncated||tableAnswer?.truncated)
      warnings.push('Odpowiedź AI może być niekompletna; sprawdź wszystkie pozycje.');
    if(!headerAnswer)
      warnings.push('Nie udało się odczytać nagłówka dokumentu.');
    if(!tableAnswer)
      warnings.push('Nie udało się odczytać tabeli części.');
    if(!routeNumber)warnings.push('Nie rozpoznano numeru trasy.');
    if(!routeDate)warnings.push('Nie rozpoznano daty załadunku.');
    if(!parsed.lines.length)
      warnings.push('Nie udało się ustalić liczby pozycji. Wpisz je ręcznie.');
    if(parsed.missingPositions.length)
      warnings.push('Brakuje danych z Lp. '+parsed.missingPositions.join(', ')+
        '. Dodano puste wiersze — uzupełnij je ze zdjęcia.');
    if(parsed.unmatched)
      warnings.push('Niektóre nazwy nie pasują jednoznacznie do katalogu. Sprawdź je.');
    if(parsed.missingQuantities)
      warnings.push('Nieczytelne ilości pozostawiono PUSTE. Wpisz je ze zdjęcia.');
    if(parsed.splitFallbacks)
      warnings.push('Niektóre złożone opisy rozdzielono orientacyjnie. Sprawdź każdą część.');
    if(parsed.overflow)
      warnings.push('Dokument zawiera więcej niż 150 pól. Odczyt ograniczono, sprawdź brakujące części.');
    if(headerCount&&parsed.expected!==headerCount)
      warnings.push('Różne odczyty liczby pozycji ('+headerCount+' i '+
        parsed.expected+'). Sprawdź tabelę.');
    if(headerFailure||tableFailure){
      const failedStage=headerFailure?'nagłówka':'tabeli';
      const reason=aiFailureKind(headerFailure||tableFailure);
      warnings.push('Nie udało się odczytać '+failedStage+': '+reason.message+
        ' (AI: '+reason.id+'). Dostępny jest częściowy wynik.');
    }
    return workerJson({ok:true,routeNumber,routeDate,lines:parsed.lines,
      expectedPositions:parsed.expected,recognizedPositions:parsed.recognized,
      componentCount:parsed.lines.filter(item=>!item.missing).length,
      warnings,rawAiText,needsReview:parsed.lines.some(line=>line.review)||Boolean(warnings.length)});
  }catch(error){
    console.error('PL route AI recognition failed',{
      type:error?.name||'Error',category:aiFailureKind(error).id,
      ...aiFailureCode(error)
    });
    return workerJson({ok:false,error:
      'Nie udało się przygotować wyniku rozpoznania. Zdjęcie pozostaje wybrane. (Etap: przetwarzanie)',
      diagnostic:{stage:'processing',reason:'processing'}},503);
  }
}
