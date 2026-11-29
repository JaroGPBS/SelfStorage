// Single module capture. Camera stays off until a mode is chosen.
// OCR runs on the phone in a WebAssembly worker; no picture is sent to the API.
const QR_SRC='https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';
const OCR_SRC='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const loads=new Map();
const el=id=>document.getElementById(id);
// Local scanner feedback. Unlock audio during the user's QR button press.
let qrAudio=null;
function prepareQrAudio(){
 try{
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)return;
  if(!qrAudio||qrAudio.state==='closed')qrAudio=new Audio();
  if(qrAudio.state==='suspended')void qrAudio.resume().catch(()=>{});
 }catch{}
}
function playQrBeep(){
 try{
  const ctx=qrAudio;if(!ctx||ctx.state!=='running')return;
  const now=ctx.currentTime,osc=ctx.createOscillator(),gain=ctx.createGain();
  osc.type='sine';osc.frequency.setValueAtTime(1650,now);
  gain.gain.setValueAtTime(0.001,now);gain.gain.exponentialRampToValueAtTime(0.22,now+0.006);
  gain.gain.exponentialRampToValueAtTime(0.001,now+0.115);
  osc.connect(gain);gain.connect(ctx.destination);
  osc.onended=()=>{osc.disconnect();gain.disconnect();};
  osc.start(now);osc.stop(now+0.12);
 }catch{}
}
let generation=0,queue=Promise.resolve(),qr=null,stream=null,worker=null,ocrMode=null,busy=false;
let orientationMode='auto',sensorAngle=0,ocrAngle=0,orientationWatching=false;
let zoomBusy=false,zoomRevision=0,hardwareZoom=null;
function effectiveOcrAngle(mode,angle,landscape){
 if(mode==='right')return 90;
 if(mode==='left')return -90;
 if(mode==='upright'||landscape)return 0;
 return angle;
}
function applyOcrOrientation(){
 if(!orientationWatching)return;
 const landscape=window.matchMedia('(orientation: landscape)').matches;
 ocrAngle=effectiveOcrAngle(orientationMode,sensorAngle,landscape);
 el('belModuleOcrFrame').classList.toggle('ocr-turned',ocrAngle!==0);
}
function onOcrTilt(event){
 if(orientationMode!=='auto'||!Number.isFinite(event.gamma))return;
 const gamma=event.gamma;
 // Hysteresis prevents the guide from flickering near the switching angle.
 if(gamma>55)sensorAngle=90;
 else if(gamma< -55)sensorAngle=-90;
 else if(Math.abs(gamma)<30)sensorAngle=0;
 applyOcrOrientation();
}
function startOcrOrientation(){
 orientationMode='auto';sensorAngle=0;ocrAngle=0;orientationWatching=true;
 window.addEventListener('deviceorientation',onOcrTilt);
 window.addEventListener('resize',applyOcrOrientation);
 applyOcrOrientation();
}
function stopOcrOrientation(){
 orientationWatching=false;orientationMode='auto';sensorAngle=0;ocrAngle=0;
 window.removeEventListener('deviceorientation',onOcrTilt);
 window.removeEventListener('resize',applyOcrOrientation);
 el('belModuleOcrFrame').classList.remove('ocr-turned');
}
export function rotateModuleOcr(){
 if(!orientationWatching)return;
 const modes=['auto','right','left','upright'];
 orientationMode=modes[(modes.indexOf(orientationMode)+1)%modes.length];
 applyOcrOrientation();
}
export function requestModuleTiltPermission(){
 const sensor=window.DeviceOrientationEvent;
 if(typeof sensor?.requestPermission==='function'){
  try{void sensor.requestPermission().catch(()=>{});}catch{}
 }
}
function loadScript(src,globalName){
 if(window[globalName])return Promise.resolve(window[globalName]);
 if(loads.has(src))return loads.get(src);
 const p=new Promise((resolve,reject)=>{
  const existing=document.querySelector('script[src="'+src+'"]');
  const script=existing||document.createElement('script');
  let timer;
  const cleanup=()=>{clearTimeout(timer);script.removeEventListener('load',ok);script.removeEventListener('error',fail);};
  const ok=()=>{cleanup();window[globalName]?resolve(window[globalName]):reject(Error('Biblioteka skanera nie jest dostępna.'));};
  const fail=()=>{cleanup();if(!existing)script.remove();reject(Error('Nie udało się pobrać biblioteki skanera. Sprawdź internet.'));};
  script.addEventListener('load',ok);script.addEventListener('error',fail);timer=setTimeout(fail,25000);
  if(!existing){script.src=src;script.async=true;document.head.append(script);}
 }).catch(e=>{loads.delete(src);throw e;});
 loads.set(src,p);return p;
}
function resetZoom(){
 zoomRevision++;zoomBusy=false;hardwareZoom=null;
 el('belModuleVideo').style.transform='';
}
async function configureCamera(track){
 let caps={};try{caps=track.getCapabilities?.()||{};}catch{}
 if(caps.focusMode?.includes('continuous')){
  try{await track.applyConstraints({advanced:[{focusMode:'continuous'}]});}catch{}
 }
 return caps.zoom&&Number.isFinite(caps.zoom.min)&&Number.isFinite(caps.zoom.max)?caps.zoom:null;
}
export async function setModuleOcrZoom(value){
 const level=Number(value),context=ocrMode,track=stream?.getVideoTracks()[0];
 if(![1,2,3].includes(level)||!context||!track||busy||zoomBusy)return;
 const rev=++zoomRevision;zoomBusy=true;
 const buttons=[];
 for(const b of buttons)b.disabled=true;
 el('belModuleCapture').disabled=true;
 let digital=level;
 try{
  if(hardwareZoom){
   const {min,max,step}=hardwareZoom,base=Math.max(1,min),target=Math.min(max,base*level);
   const rounded=step>0?Math.min(max,Math.max(min,min+Math.round((target-min)/step)*step)):target;
   try{await track.applyConstraints({advanced:[{zoom:rounded}]});}catch{}
   const actual=track.getSettings?.().zoom;
   if(Number.isFinite(actual)&&actual>0)digital=Math.max(1,level*base/actual);
  }
  if(rev!==zoomRevision||context!==ocrMode)return;
  el('belModuleVideo').style.transform=digital>1.01?'scale('+digital+')':'';
  for(const b of buttons)b.setAttribute('aria-pressed',String(Number(b.dataset.zoom)===level));
 }finally{
  if(rev===zoomRevision&&context===ocrMode){zoomBusy=false;for(const b of buttons)b.disabled=false;el('belModuleCapture').disabled=false;}
 }
}
function stopTracks(){
 if(stream)for(const track of stream.getTracks())track.stop();
 stream=null;
 const video=el('belModuleVideo');if(video){video.pause();video.srcObject=null;}
}
async function stopQr(){
 const current=qr;qr=null;
 if(current){try{if(current.isScanning)await current.stop();}catch(e){console.warn('QR stop',e);}try{current.clear();}catch{}}
}
function endWorker(){const w=worker;worker=null;if(w)void w.terminate().catch(()=>{});}
function hideCamera(){resetZoom();stopOcrOrientation();el('belModuleQrViewport').classList.add('hidden');el('belModuleOcrFrame').classList.add('hidden');el('belModuleCapture').classList.add('hidden');el('belModuleScanDialog').classList.remove('ocr-active','qr-active');}
function enqueue(fn){queue=queue.catch(()=>{}).then(fn);return queue;}
export function stopModuleCapture(){
 generation++;ocrMode=null;busy=false;stopTracks();endWorker();hideCamera();
 return enqueue(stopQr);
}
export function startModuleCapture(mode,onResult,onStatus,options={}){
 if(mode==='QR')prepareQrAudio();
 const token=++generation;ocrMode=null;busy=false;stopTracks();endWorker();hideCamera();
 const alive=()=>token===generation&&el('belModuleScanDialog').open;
 return enqueue(async()=>{
  await stopQr();if(!alive())return;
  try{
   if(mode==='QR'){
    onStatus('Uruchamianie aparatu…');
    const QR=await loadScript(QR_SRC,'Html5Qrcode');if(!alive())return;
    el('belModuleQrViewport').classList.remove('hidden');
    el('belModuleScanDialog').classList.add('qr-active');
    const formats=window.Html5QrcodeSupportedFormats;
    const instance=new QR('belModuleQrReader',formats?{formatsToSupport:[formats.QR_CODE],verbose:false}:{verbose:false});qr=instance;
    let locked=false;
    await instance.start({facingMode:'environment'},{fps:12,qrbox:(w,h)=>{const edge=Math.floor(Math.min(w,h)*.90);return {width:edge,height:edge};}},decoded=>{
     if(!alive()||locked||!String(decoded||'').trim())return;
     locked=true;playQrBeep();
     // Queue the stop after start finishes, so start/stop cannot race.
     void stopModuleCapture().then(()=>{if(el('belModuleScanDialog').open&&generation===token+1)onResult(String(decoded));});
    },()=>{});
    if(!alive()){await stopQr();return;}
    el('belModuleScanDialog').scrollTop=0;
    onStatus('');
   }else{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('Aparat jest niedostępny w tej przeglądarce.');
    onStatus('Uruchamianie aparatu…');
    const camera=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:2560},height:{ideal:1920}}});
    if(!alive()){camera.getTracks().forEach(t=>t.stop());return;}
    stream=camera;const video=el('belModuleVideo');video.srcObject=camera;
    const caps=await configureCamera(camera.getVideoTracks()[0]);if(!alive()){camera.getTracks().forEach(t=>t.stop());return;}hardwareZoom=caps;
    el('belModuleOcrFrame').classList.remove('hidden');el('belModuleScanDialog').classList.add('ocr-active');await video.play();
    if(!alive()){stopTracks();return;}
    ocrMode={token,onResult,onStatus,options};el('belModuleCapture').classList.remove('hidden');startOcrOrientation();
    el('belModuleScanDialog').scrollTop=0;
    onStatus('');
   }
  }catch(e){if(alive()){stopTracks();await stopQr();hideCamera();onStatus(e?.message||'Nie udało się uruchomić aparatu.');}}
 });
}
// Conservative recognition: no silent substitutions of letters or digits.
const compact=value=>String(value||'').toUpperCase().replace(/\s+/g,'');
export function findModuleSerialCandidates(value,prefixes=[],excluded=[]){
 const text=String(value||'').toUpperCase().replace(/[–—]/g,'-').replace(/\u00a0/g,' ');
 const known=[...new Set(prefixes.map(p=>compact(typeof p==='string'?p:p?.prefix)).filter(p=>/^[A-Z0-9]{2,15}$/.test(p)))].sort((a,b)=>b.length-a.length);
 const blocked=new Set(excluded.map(compact));
 const found=new Map(),add=(raw,score)=>{
  const serial=compact(raw);
  if(blocked.has(serial)||serial.length>40||!/^(?:(?:\d{2}|\d{4})\/)?[A-Z0-9]+$/.test(serial))return;
  const previous=found.get(serial);
  if(!previous||previous.score<score)found.set(serial,{serial,score});
 };
 const year='(?:19\\d{2}|20\\d{2}|\\d{2})[ \\t]*/[ \\t]*';
 const digits='\\d{1,12}(?:[ \\t]+\\d{3}){0,3}';
 const suffix='(?:[A-Z]{2,3}|[ \\t]+(?:FR|PL|EU|UK|IT|DE|ES|BE|NL|PT|AT|CH|CZ|SK|HU|RO|GB)(?![A-Z]))?';
 const left='(^|[^A-Z0-9/])',right='(?![A-Z0-9/])';
 for(const line of text.split(/[\r\n]+/)){
  const labelled=/\b(?:SERIAL(?:\s*(?:NUMBER|NO\.?))?|S\/N|SN)\s*[:#-]?/i.test(line);
  const technical=/^\s*(?:MODEL|TYPE|P\/N|PART\s*(?:NO|NUMBER)|REF|VOLTAGE|POWER|DATE|EAN|GTIN)\s*[:#]/i.test(line)&&!labelled;
  if(technical)continue;
  let work=line.replace(/\b(?:SERIAL(?:\s*(?:NUMBER|NO\.?))?|S\/N|SN)\s*[:#-]?\s*/gi,' ');
  // Rejoin a split catalog prefix after an explicit year, not arbitrary words.
  for(const prefix of known.filter(p=>/^[A-Z]+$/.test(p))){
   const split=prefix.split('').join('[ \\t]*');
   work=work.replace(new RegExp('((?:\\d{4}|\\d{2})[ \\t]*/[ \\t]*)'+split+'(?=[ \\t]*\\d)','g'),(_,yearPart)=>yearPart+prefix);
  }
  // Normalize spacing inside a country suffix only where the number is present.
  work=work.replace(/(\d)[ \t]*([A-Z])[ \t]+([A-Z])(?=$|[^A-Z0-9])/g,(whole,d,a,b)=>['FR','PL','ES','UK','IT','DE','BE','NL','PT','AT','CH','CZ','SK','HU','RO','GB','EU'].includes(a+b)?d+a+b:whole);
  if(known.length){
   const rx=new RegExp(left+'((?:'+year+')?('+known.join('|')+')[ \\t]*('+digits+')('+suffix+'))'+right,'g');
   for(const m of work.matchAll(rx)){
    const count=compact(m[4]).length;
    if(count<5||count>12)continue;
    const hasYear=m[2].includes('/');
    add(m[2],(hasYear?90:70)+(labelled?12:0)+(count>=7?5:0));
   }
  }
  // Old numeric-only serials and new prefixes require a year separator.
  const general=new RegExp(left+'('+year+'([A-Z]{0,12})[ \\t]*('+digits+')('+suffix+'))'+right,'g');
  for(const m of work.matchAll(general)){
   const count=compact(m[4]).length;
   if(count<5||count>12)continue;
   add(m[2],(m[3]?66:60)+(labelled?14:0));
  }
  // An explicitly labelled serial without a year can be offered for review.
  if(labelled){
   const rx=new RegExp('^\\s*(([A-Z]{0,12})[ \\t]*('+digits+')('+suffix+'))'+right);
   const m=work.match(rx);
   if(m&&compact(m[3]).length>=6&&compact(m[3]).length<=12)add(m[1],58);
  }
 }
 return [...found.values()].sort((a,b)=>b.score-a.score||a.serial.localeCompare(b.serial));
}
function selectModuleSerialCandidates(passes){
 const all=new Map();
 for(const pass of passes)for(const item of pass.items){
  const prev=all.get(item.serial);
  all.set(item.serial,{serial:item.serial,score:Math.max(prev?.score||0,item.score),count:(prev?.count||0)+1});
 }
 const rows=[...all.values()].sort((a,b)=>(b.score+Math.min(b.count-1,1)*8)-(a.score+Math.min(a.count-1,1)*8));
 return rows.filter(x=>x.score>=58).slice(0,8).map(x=>x.serial);
}
export function extractModuleSerial(value,prefixes=[]){
 const rows=findModuleSerialCandidates(value,prefixes);
 return rows.length===1?rows[0].serial:'';
}
function prepareOcrImage(source,enhanced=false){
 const canvas=document.createElement('canvas');canvas.width=source.width;canvas.height=source.height;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0);
 const image=ctx.getImageData(0,0,canvas.width,canvas.height),data=image.data,w=canvas.width,h=canvas.height;
 const gray=new Uint8Array(w*h),hist=new Uint32Array(256);
 for(let i=0,j=0;i<data.length;i+=4,j++){const v=Math.round(.299*data[i]+.587*data[i+1]+.114*data[i+2]);gray[j]=v;hist[v]++;}
 const n=gray.length,tail=Math.max(1,Math.floor(n*.015));let lo=0,hi=255,sum=0;
 while(lo<254&&(sum+=hist[lo])<tail)lo++;sum=0;while(hi>1&&(sum+=hist[hi])<tail)hi--;
 const gain=255/Math.max(45,hi-lo);
 for(let i=0;i<n;i++){
  const y=Math.floor(i/w),x=i%w,v=gray[i];
  const sharpen=enhanced&&x>0&&x<w-1&&y>0&&y<h-1?v+.35*(4*v-gray[i-1]-gray[i+1]-gray[i-w]-gray[i+w]):v;
  const pixel=Math.max(0,Math.min(255,(sharpen-lo)*gain));
  data[4*i]=data[4*i+1]=data[4*i+2]=pixel;data[4*i+3]=255;
 }
 ctx.putImageData(image,0,0);return canvas;
}
// The photographed label often contains long straight borders. Remove only
// nearly full-width/height dark runs, then give OCR a clean white margin.
function cleanSerialLine(source,trim=0,removeBorders=true){
 const width=source.width,height=source.height,cut=Math.floor(height*trim),h=Math.max(1,height-2*cut);
 const canvas=document.createElement('canvas'),pad=Math.max(12,Math.round(h*.16));
 canvas.width=width+2*pad;canvas.height=h+2*pad;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.drawImage(source,0,cut,width,h,pad,pad,width,h);
 if(!removeBorders)return canvas;
 const image=ctx.getImageData(pad,pad,width,h),pixels=image.data;
 const dark=(x,y)=>pixels[(y*width+x)*4]<105;
 const horizontal=[],vertical=[];
 for(let y=0;y<h;y++){
  let run=0,best=0;
  for(let x=0;x<width;x++){run=dark(x,y)?run+1:0;best=Math.max(best,run);}
  if(best>=width*.70)horizontal.push(y);
 }
 // Ignore broad dark regions (e.g. inverted labels), preserve text strokes.
 if(horizontal.length<=Math.max(3,Math.floor(h*.12)))for(const y of horizontal)for(let x=0;x<width;x++){const i=(y*width+x)*4;pixels[i]=pixels[i+1]=pixels[i+2]=255;}
 for(let x=0;x<width;x++){
  if(x>width*.10&&x<width*.90)continue;
  let run=0,best=0;
  for(let y=0;y<h;y++){run=dark(x,y)?run+1:0;best=Math.max(best,run);}
  if(best>=h*.88)vertical.push(x);
 }
 if(vertical.length<=width*.035)for(const x of vertical)for(let y=0;y<h;y++){const i=(y*width+x)*4;pixels[i]=pixels[i+1]=pixels[i+2]=255;}
 ctx.putImageData(image,pad,pad);return canvas;
}
// The camera preview uses object-fit:cover. Convert the visible guide back
// to the actual sensor coordinates, including the center crop.
function moduleOcrCrop(w,h,view,guide){
 const scale=Math.max(view.width/w,view.height/h);
 const offsetX=(view.width-w*scale)/2,offsetY=(view.height-h*scale)/2;
 const left=Math.max(0,Math.floor((guide.left-view.left-offsetX)/scale));
 const top=Math.max(0,Math.floor((guide.top-view.top-offsetY)/scale));
 const right=Math.min(w,Math.ceil((guide.right-view.left-offsetX)/scale));
 const bottom=Math.min(h,Math.ceil((guide.bottom-view.top-offsetY)/scale));
 return {sx:left,sy:top,sw:right-left,sh:bottom-top};
}
export async function captureModuleOcr(){
 const context=ocrMode,video=el('belModuleVideo');
 if(!context||context.token!==generation||busy||zoomBusy||!video.videoWidth||!video.videoHeight)return;
 busy=true;el('belModuleCapture').disabled=true;
 const {token,onResult,onStatus,options}=context,alive=()=>token===generation&&el('belModuleScanDialog').open;
 let localWorker=null;
 try{
  const w=video.videoWidth,h=video.videoHeight;
  const view=video.getBoundingClientRect(),guide=el('belModuleOcrFrame').querySelector('span').getBoundingClientRect();
  const {sx,sy,sw,sh}=moduleOcrCrop(w,h,view,guide);
  if(sw<=0||sh<=0)throw Error('Nieprawidłowa ramka OCR.');
  const angle=ocrAngle,turned=angle!==0;
  const canvas=document.createElement('canvas'),scale=Math.min(2.5,2400/Math.max(sw,sh));
  const dw=Math.max(1,Math.round(sw*scale)),dh=Math.max(1,Math.round(sh*scale));
  canvas.width=turned?dh:dw;canvas.height=turned?dw:dh;
  const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(angle*Math.PI/180);
  ctx.drawImage(video,sx,sy,sw,sh,-dw/2,-dh/2,dw,dh);
  stopTracks();ocrMode=null;hideCamera();onStatus('Odczytywanie numeru seryjnego…');
  const T=await loadScript(OCR_SRC,'Tesseract');if(!alive())return;
  localWorker=await T.createWorker('eng',1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',logger:m=>{if(alive()&&m.status==='recognizing text')onStatus('Odczytywanie… '+Math.round((m.progress||0)*100)+'%');}});
  if(!alive())return;
  worker=localWorker;
  const passes=[],prefixes=options?.prefixes||[],excluded=options?.excluded||[];
  async function recognize(image,psm){
   await localWorker.setParameters({tessedit_pageseg_mode:String(psm),tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/.-_:# '});
   const result=await localWorker.recognize(image);
   return {items:findModuleSerialCandidates(result.data?.text,prefixes,excluded),confidence:Number(result.data?.confidence)||0,raw:String(result.data?.text||'').trim()};
  }
  const confident=pass=>pass.items.length===1&&pass.items[0].score>=85&&pass.confidence>=80;
  const gray=prepareOcrImage(canvas);
  // Start with a single line, not a paragraph; the user has aligned the label.
  const first=await recognize(cleanSerialLine(gray),7);if(!alive())return;passes.push(first);
  if(!confident(first)){
   onStatus('Druga próba – dokładniejszy odczyt linii…');
   const second=await recognize(cleanSerialLine(prepareOcrImage(canvas,true),.06),13);if(!alive())return;passes.push(second);
   if(!confident(second)){
    onStatus('Trzecia próba – wyszukiwanie numeru…');
    const third=await recognize(cleanSerialLine(gray,0,false),11);if(!alive())return;passes.push(third);
   }
  }
  const candidates=selectModuleSerialCandidates(passes);
  if(candidates.length)onResult(candidates);
  else{
   const raw=[...passes].sort((a,b)=>b.confidence-a.confidence).find(p=>p.raw)?.raw.replace(/\s+/g,' ').slice(0,90);
   onStatus('Nie rozpoznano numeru seryjnego. '+(raw?'OCR odczytał: '+raw+'. ':'')+'Spróbuj ponownie lub wpisz ręcznie.');
  }
 }catch(e){if(alive())onStatus('OCR niedostępny lub odczyt nieudany. Spróbuj ponownie albo wpisz numer ręcznie.');console.warn('Module OCR',e);}
 finally{if(worker===localWorker)worker=null;if(localWorker)try{await localWorker.terminate();}catch{}if(alive()){busy=false;el('belModuleCapture').disabled=false;}}
}

/* Plate OCR uses the same local Tesseract engine, image preparation and guide crop
   as module OCR, but deliberately does not apply module-prefix/serial rules. */
export function createPlateOcrSession(video,guide){
 let active=true,stream=null,worker=null,busy=false;
 const stopped=()=>!active;
 function releaseCamera(){
  const camera=stream;stream=null;if(!camera)return;
  for(const track of camera.getTracks())track.stop();
  if(video.srcObject===camera){video.pause();video.srcObject=null;}
 }
 function stop(){
  active=false;releaseCamera();
  const current=worker;worker=null;if(current)void current.terminate().catch(()=>{});
 }
 async function start(){
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Aparat jest niedostępny w tej przeglądarce.');
  const camera=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:2560},height:{ideal:1920}}});
  if(stopped()){camera.getTracks().forEach(t=>t.stop());return false;}
  stream=camera;video.srcObject=camera;
  try{await configureCamera(camera.getVideoTracks()[0]);if(stopped())return false;await video.play();return !stopped();}
  catch(error){releaseCamera();throw error;}
 }
 async function capture(onStatus){
  if(stopped()||busy||!video.videoWidth||!video.videoHeight)return null;
  busy=true;
  let localWorker=null;
  try{
   const {sx,sy,sw,sh}=moduleOcrCrop(video.videoWidth,video.videoHeight,video.getBoundingClientRect(),guide.getBoundingClientRect());
   if(sw<=0||sh<=0)throw Error('Nieprawidłowa ramka aparatu.');
   const scale=Math.min(2.5,2400/Math.max(sw,sh)),canvas=document.createElement('canvas');
   canvas.width=Math.max(1,Math.round(sw*scale));canvas.height=Math.max(1,Math.round(sh*scale));
   const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
   ctx.drawImage(video,sx,sy,sw,sh,0,0,canvas.width,canvas.height);
   releaseCamera();onStatus('Odczytywanie tablicy…');
   const T=await loadScript(OCR_SRC,'Tesseract');if(stopped())return null;
   localWorker=await T.createWorker('eng',1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',logger:m=>{if(!stopped()&&m.status==='recognizing text')onStatus('Odczytywanie… '+Math.round((m.progress||0)*100)+'%');}});
   if(stopped())return null;worker=localWorker;
   async function recognize(image,psm){
    await localWorker.setParameters({tessedit_pageseg_mode:String(psm),tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789- '});
    const result=await localWorker.recognize(image);
    const lines=String(result.data?.text||'').toUpperCase().split(/\r?\n/).map(line=>line.replace(/[^A-Z0-9 -]/g,'').trim().replace(/ +/g,' ')).filter(Boolean);
    const candidates=lines.filter(line=>line.length<=25&&/[0-9]/.test(line)&&line.replace(/[^A-Z0-9]/g,'').length>=3);
    const value=candidates.sort((a,b)=>Number(/[A-Z]/.test(b))-Number(/[A-Z]/.test(a))||b.length-a.length)[0]||'';
    return {value,confidence:Number(result.data?.confidence)||0};
   }
   const first=await recognize(cleanSerialLine(prepareOcrImage(canvas)),7);if(stopped())return null;
   let best=first;
   if(!first.value||first.confidence<85){
    const second=await recognize(cleanSerialLine(prepareOcrImage(canvas,true),0,false),13);if(stopped())return null;
    if(second.value&&(!first.value||second.confidence>first.confidence))best=second;
   }
   return {value:best.value,confidence:best.confidence};
  }finally{
   releaseCamera();if(worker===localWorker)worker=null;
   if(localWorker)try{await localWorker.terminate();}catch{}
   busy=false;
  }
 }
 return {start,capture,stop};
}
