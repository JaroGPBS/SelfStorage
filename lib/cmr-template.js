import {PDFDocument} from 'pdf-lib';
import {r2Ready,ensurePhotoTables,reservePhotoWrite,releasePhotoBytes,recordPhotoRead} from './pl-r2-photos.js';

const KEY='templates/belleville/cmr.pdf';
const MAX=6*1024*1024;
const failure=(message,status=400)=>Object.assign(Error(message),{status});
function requireR2(env){
 if(!r2Ready(env))throw failure('Magazyn R2 jest niedostępny.',503);
}
function metadata(object){
 if(!object||!object.size||object.customMetadata?.deleted==='1')return null;
 return {version:object.etag,name:object.customMetadata?.filename||'CMR.pdf',size:object.size,updatedAt:object.customMetadata?.updatedAt||object.uploaded?.toISOString()||null};
}
export async function cmrTemplateStatus(env){
 requireR2(env);
 return metadata(await env.PART_PHOTOS.head(KEY));
}
export async function cmrTemplatePdf(env,version=null,download=false){
 requireR2(env);
 const object=await env.PART_PHOTOS.get(KEY);
 const info=metadata(object);
 if(!info)throw failure('Brak aktywnego szablonu CMR. Wgraj go w panelu Admin.',404);
 if(version&&version!==info.version){await object.body.cancel();throw failure('Szablon został zmieniony. Otwórz dokument ponownie.',409);}
 await recordPhotoRead(env.DB);
 return new Response(object.body,{headers:{'Content-Type':'application/pdf','Content-Disposition':(download?'attachment':'inline')+'; filename="CMR-Belleville.pdf"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'ETag':object.httpEtag}});
}
export async function changeCmrTemplate(env,{file=null,expectedVersion='',remove=false}){
 requireR2(env);
 const previous=await env.PART_PHOTOS.head(KEY),old=metadata(previous);
 if((old?.version||'')!==expectedVersion)throw failure('Szablon został zmieniony. Odśwież zakładkę.',409);
 if(remove&&!old)return null;
 let bytes=new Uint8Array(0),filename='';
 if(!remove){
  if(!(file instanceof Blob)||file.size<100||file.size>MAX||!/\.pdf$/i.test(file.name||''))throw failure('Wybierz PDF do 6 MB.');
  bytes=new Uint8Array(await file.arrayBuffer());
  let pdf;
  try{pdf=await PDFDocument.load(bytes);}catch{throw failure('Nieprawidłowy lub zabezpieczony plik PDF.');}
  const pages=pdf.getPages();
  if(pages.length!==1)throw failure('Szablon musi mieć dokładnie jedną stronę.');
  const {width,height}=pages[0].getSize();
  if(Math.abs(width-595)>6||Math.abs(height-842)>6||pages[0].getRotation().angle%360!==0)throw failure('Wybierz szablon A4 w pionie.');
  filename=String(file.name).slice(0,200);
 }
 await ensurePhotoTables(env.DB);
 await reservePhotoWrite(env.DB,bytes.length);
 let result;
 try{
  // Atomic replace; empty tombstone removes the old PDF without racing a concurrent upload.
  result=await env.PART_PHOTOS.put(KEY,bytes,{onlyIf:previous?{etagMatches:previous.etag}:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/pdf'},customMetadata:{filename,updatedAt:new Date().toISOString(),deleted:remove?'1':'0'}});
  if(!result)throw failure('Szablon został zmieniony. Odśwież zakładkę.',409);
 }catch(error){await releasePhotoBytes(env.DB,bytes.length);throw error;}
 if(previous?.size)await releasePhotoBytes(env.DB,previous.size);
 return metadata(result);
}
