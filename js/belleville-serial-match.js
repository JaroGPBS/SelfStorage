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
