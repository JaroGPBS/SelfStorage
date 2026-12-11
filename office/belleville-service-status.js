(function(g){
 "use strict";
 const labels={standby:"Standby – oczekuje na części",decision:"Decyzja MR – oczekuje na decyzję Mondial Relay",scrap:"Złom – status serwisowy złomowania"};
 const paths={
 standby:'<g transform="translate(2 2) scale(1.8)"><path d="M8 1H12L13 4L15 5L18 4L20 8L18 10V12L20 14L18 18L15 17L13 18L12 21H8L7 18L5 17L2 18L0 14L2 12V10L0 8L2 4L5 5L7 4Z"/><circle cx="10" cy="11" r="4"/></g><rect x="25" y="19" width="22" height="28" rx="4" fill="#777" stroke="none"/><path d="M29 23H43 M29 43H43 M31 23V26Q31 30 36 33Q31 36 31 40V43 M41 23V26Q41 30 36 33Q41 36 41 40V43" stroke="#fff" stroke-width="2.6"/>',
 decision:'<path d="M14 2H5a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10M14 2v6h6v4M14 2l6 6"/><circle cx="16" cy="16" r="4"/><path d="m19 19 3 3"/>',
 scrap:'<path d="M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>'
 };
 const states=["standby","decision","scrap"];
 function icon(status){
  if(!states.includes(status))return "";
  return '<span class="belle-service-icon" role="img" aria-label="'+labels[status]+'" title="'+labels[status]+'"><svg viewBox="'+(status==="standby"?"0 0 48 48":"0 0 24 24")+'" fill="none" stroke="currentColor" stroke-width="'+(status==="standby"?"1.65":"1.8")+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[status]+'</svg></span>';
 }
 function lookup(info){return new Map(info?.available&&Array.isArray(info.statuses)?info.statuses.map(r=>[r.serial,r.status]):[]);}
 function statusOf(module,map){return map.get(String(module.serial).toUpperCase())||"unknown";}
 function count(modules,map){const c={standby:0,decision:0,scrap:0,unmarked:0,unknown:0};for(const m of modules){const s=statusOf(m,map);c[Object.hasOwn(c,s)?s:"unknown"]++;}return c;}
 function header(c){
  return '<span class="belle-service-counts">'+states.map(s=>'<span class="belle-service-count" title="'+labels[s]+'">'+icon(s)+'<b>'+c[s]+'</b></span>').join("")+'<span class="belle-service-rest" title="Bez trzech oznaczeń; nie jest to potwierdzenie gotowości do naprawy">Poz. '+c.unmarked+'</span>'+(c.unknown?'<span class="belle-service-rest" title="Brak aktualnych danych serwisowych">? '+c.unknown+'</span>':"")+'</span>';
 }
 function legend(info){
  if(!info?.available)return '<div class="belle-service-legend" role="status">Statusy Service Locker niedostępne – wyświetlono fizyczny stan magazynowy.</div>';
  return '<div class="belle-service-legend">'+states.map(s=>'<span>'+icon(s)+labels[s]+'</span>').join("")+'<span>Poz. – bez 3 oznaczeń, nie oznacza gotowości do naprawy.</span><span>? – brak aktualnych danych.</span>'+(Number.isInteger(info.repairSyncPending)&&info.repairSyncPending>0?'<span role="status">Synchronizacja napraw do sprawdzenia: '+info.repairSyncPending+' szt.</span>':'')+'</div>';
 }
 g.GPBSBellevilleServiceStatus={icon,lookup,statusOf,count,header,legend};
})(globalThis);
