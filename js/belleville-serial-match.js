// Compare exact serials first. Suggestions are never a replacement or a stock mutation.
export function cleanBellevilleSerial(value){
 return String(value??'').replace(/[\u0000\s]/g,'').toUpperCase();
}
function splitYear(serial){
 const match=serial.match(/^(\d{2}|\d{4})\/([A-Z0-9][A-Z0-9._-]*)$/);
 return match&&/\d/.test(match[2])?{year:match[1],rest:match[2]}:null;
}
export function checkBellevilleSerial(value,available,excluded=[]){
 const serial=cleanBellevilleSerial(value),rows=Array.isArray(available)?available:[];
 const blocked=new Set(excluded.map(cleanBellevilleSerial));
 const stock=[...new Set(rows.map(m=>cleanBellevilleSerial(typeof m==='string'?m:m?.serial)).filter(Boolean))];
 if(stock.includes(serial))return {found:true,candidates:[]};
 const entered=splitYear(serial);
 if(!entered)return {found:false,candidates:[]};
 const candidates=stock.filter(s=>{
  if(blocked.has(s))return false;
  const other=splitYear(s);
  return other&&other.rest===entered.rest&&other.year!==entered.year;
 }).sort();
 return {found:false,candidates};
}
export function belleSerialMissingMessage(serial,candidates=[]){
 const base='Nie znaleziono numeru seryjnego '+serial+' na stanie magazynowym.';
 if(candidates.length===1)return base+' Prawdopodobna pomyłka w roku. Podobny numer na stanie: '+candidates[0]+'.';
 if(candidates.length>1)return base+' Znaleziono kilka numerów z identyczną częścią po roku: '+candidates.slice(0,6).join(', ')+(candidates.length>6?' i inne':'')+'.';
 return base;
}

// QR payloads can contain manufacturing metadata after the actual S/N.
// Do not change historic stock identifiers or guess an absent year.
export function cleanBellevilleModuleQr(value){
 const raw=String(value??'').replace(/\u0000/g,'').trim().replace(/^\][A-Z0-9]{2}/i,'').toUpperCase();
 const tail=raw.match(/^((?:\d{2}|\d{4})\s*\/\s*[A-Z0-9][A-Z0-9\s._-]*?\d\s*(?:PL|FR|EU|IT)?)\s*(?:MZ(?:\b|(?=\d|YEAR|VOLTAGE|WEIGHT|CE))|YEAR\s*OF\s*PRODUCTION|VOLTAGE(?:\s*RATING)?|WEIGHT)(?:[\s\S]*)$/);
 return cleanBellevilleSerial(tail?tail[1]:raw);
}
export function mergeBellevillePrefixes(candidates,legacy){
 const normalize=p=>({...p,prefix:String(p?.prefix??'').trim().toUpperCase(),moduleType:String(p?.moduleType??'').trim().toUpperCase()});
 const primary=(Array.isArray(candidates)?candidates:[]).map(normalize).filter(p=>p.prefix&&p.moduleType);
 const backup=(Array.isArray(legacy)?legacy:[]).map(normalize).filter(p=>p.prefix&&p.moduleType);
 // V2 assignments are authoritative; legacy only fills absent prefix keys.
 const assigned=new Set(primary.map(p=>p.prefix));
 return [...new Map([...primary,...backup.filter(p=>!assigned.has(p.prefix))].map(p=>[p.prefix+'|'+p.moduleType,p])).values()];
}
export function matchBellevillePrefixes(serial,prefixes){
 const after=cleanBellevilleSerial(serial).replace(/^(?:\d{4}|\d{2})\//,'');
 const matches=prefixes.filter(p=>p.prefix&&p.moduleType&&after.startsWith(p.prefix));
 const max=Math.max(0,...matches.map(p=>p.prefix.length));
 return [...new Map(matches.filter(p=>p.prefix.length===max).map(p=>[p.moduleType,p])).values()];
}
