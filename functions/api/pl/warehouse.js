// GPBS Storage — read-only warehouse data for Polish mobile warehouse workers.
// Authorized mobile warehouse staff, including enabled coordinators, use this route.
// Every request verifies the signed session, live role, active account and
// warehouse grants in D1. The legacy French /api gateway is not involved.
import { verifyWorkerSession, workerJson, workerAuthReady } from '../../../lib/pl-worker-auth.js';
import {ensurePartIndexes} from '../../../lib/pl-part-indexes.js';
import {hasTychyStockDisplayNames} from '../../../lib/pl-route-parts.js';

const STOCK_ROLES = new Set(['ADMIN', 'KIEROWNIK', 'KOORDYNATOR', 'MAGAZYNIER']);
const PAGE_SIZE = 60;
const MAX_PAGE = 100;

function failure(error, status=400) {
  return workerJson({ok:false,error},status);
}

export async function onRequestGet({request,env}) {
  if(!workerAuthReady(env)) return failure('Moduł magazynu nie jest skonfigurowany.',503);

  let user;
  try {
    user=await verifyWorkerSession(request,env);
  } catch(error) {
    console.error('GPBS PL warehouse session validation failed',error?.name||'Error');
    return failure('Nie można zweryfikować dostępu.',503);
  }
  if(!user)return failure('Sesja wygasła. Zaloguj się ponownie.',401);
  if(!user.apps?.mobile||!user.markets?.PL)return failure('Brak dostępu do aplikacji mobilnej lub rynku PL.',403);

  const url=new URL(request.url);
  const warehouseId=url.searchParams.get('warehouse')||'';
  const query=(url.searchParams.get('q')||'').trim();
  const pageValue=url.searchParams.get('page')||'0';
  const view=url.searchParams.get('view')||'parts';
  const scanCode=(url.searchParams.get('code')||'').replace(/\u0000/g,'').trim().toUpperCase();
  if(!['parts','summary','resolve'].includes(view)||
    (view==='resolve'&&(!scanCode||scanCode.length>140))||
    !/^[A-Z0-9-]{2,50}$/.test(warehouseId)||query.length>80||
    !/^(0|[1-9][0-9]{0,2})$/.test(pageValue)||Number(pageValue)>MAX_PAGE) {
    return failure('Nieprawidłowe parametry.',400);
  }

  // This guard uses the latest server-side grants returned by verification;
  // a user cannot change their warehouse by editing URL parameters.
  if(!user.warehouses.some(w=>w.id===warehouseId)) {
    return failure('Nie masz dostępu do tego magazynu.',403);
  }
  try {
    const warehouse=await env.DB.prepare(
      "SELECT id,name FROM warehouses WHERE id=? AND country_code='PL' AND active=1"
    ).bind(warehouseId).first();
    if(!warehouse)return failure('Magazyn jest niedostępny.',404);

    // Explicitly missing warehouse_stock row is UNKNOWN, never zero.
    // A recorded quantity=0 is different from no inventory data.
    const count=await env.DB.prepare(
      'SELECT COUNT(*) AS catalog_items,COUNT(s.part_id) AS known_items '+
      'FROM parts p LEFT JOIN warehouse_stock s '+
      'ON s.part_id=p.id AND s.warehouse_id=? WHERE p.active=1'
    ).bind(warehouseId).first();

    if(view==='summary') {
      return workerJson({
        ok:true,
        warehouse:{id:warehouse.id,name:warehouse.name},
        stock:{knownItems:Number(count?.known_items||0),catalogItems:Number(count?.catalog_items||0)}
      });
    }

    const verifiedTable=await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='pl_part_verifications'"
    ).first();
    let hasIndices=await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='pl_part_index_migrations'"
    ).first();
    if(!hasIndices){
      await ensurePartIndexes(env.DB);
      hasIndices=true;
    }
    if(view==='resolve') {
      if(!verifiedTable)
        return failure('Najpierw wykonaj migrację db/09-pl-inventory-scanning.sql.',503);
      const codes=new Set([scanCode.replace(/^\\][A-Z0-9]{2}/,'').trim()]);
      const first=[...codes][0];
      for(const token of first.split(/[\\r\\n\\t |;,]+/g)) {
        if(token.length>=3&&token.length<=100)codes.add(token.trim());
      }
      const candidates=[...codes].filter(Boolean).slice(0,12);
      const placeholders=candidates.map(()=>'?').join(',');
      const match=await env.DB.prepare(
        'SELECT p.id,COALESCE(ix.new_index,p.part_number) AS part_number,p.name,p.sap_number,v.status AS review_status '+
        'FROM parts p LEFT JOIN pl_part_verifications v ON v.part_id=p.id '+
        'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id '+
        'WHERE p.active=1 AND (UPPER(p.part_number) IN ('+placeholders+') '+
        'OR UPPER(p.sap_number) IN ('+placeholders+') OR UPPER(p.id) IN ('+placeholders+') '+
        'OR (UPPER(v.raw_code) IN ('+placeholders+') AND '+
        '(ix.part_id IS NULL OR ix.old_active=1 OR UPPER(v.raw_code)<>UPPER(ix.old_index))) '+
        'OR UPPER(ix.new_index) IN ('+placeholders+') '+
        'OR (ix.old_active=1 AND UPPER(ix.old_index) IN ('+placeholders+'))) LIMIT 3'
      ).bind(...candidates,...candidates,...candidates,...candidates,...candidates,...candidates).all();
      const matches=match.results||[];
      if(matches.length===0)return failure('Nie znaleziono części o zeskanowanym kodzie.',404);
      if(matches.length>1)return failure('Kod pasuje do kilku części. Wyszukaj ręcznie.',409);
      const p=matches[0];
      return workerJson({ok:true,part:{id:p.id,number:p.part_number,name:p.name,
        sap:p.sap_number||null,needsVerification:p.review_status==='PENDING'}});
    }

    const displayNames=warehouseId==='PL-TYCHY'&&url.searchParams.get('stockDisplay')==='1'&&await hasTychyStockDisplayNames(env.DB);
    const filters=['p.active=1'];
    const params=[warehouseId];
    if(query) {
      filters.push("(p.part_number LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\' "+
        "OR p.sap_number LIKE ? ESCAPE '\\' "+
        "OR ix.new_index LIKE ? ESCAPE '\\' "+
        "OR (ix.old_active=1 AND ix.old_index LIKE ? ESCAPE '\\')"+
        (displayNames?" OR dn.display_name LIKE ? ESCAPE '\\'":"")+")");
      const q='%'+query.replace(/[\\%_]/g,'\\$&')+'%';
      params.push(q,q,q,q,q,...(displayNames?[q]:[]));
    }
    const sql='SELECT p.id,COALESCE(ix.new_index,p.part_number) AS part_number,p.name,p.sap_number,s.quantity '+
      (displayNames?',dn.display_name AS stock_display_name ':'')+
      (verifiedTable?' ,v.status AS review_status ':' ,NULL AS review_status ')+
      'FROM parts p LEFT JOIN warehouse_stock s '+
      'ON s.part_id=p.id AND s.warehouse_id=? '+
      'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id '+
      (verifiedTable?'LEFT JOIN pl_part_verifications v ON v.part_id=p.id ':'')+
      (displayNames?'LEFT JOIN pl_tychy_stock_display_names dn ON dn.part_id=p.id ':'')+
      'WHERE '+filters.join(' AND ')+' '+
      'ORDER BY '+(displayNames?'COALESCE(dn.display_name,p.name)':'p.name')+' COLLATE NOCASE,p.id LIMIT ? OFFSET ?';
    params.push(PAGE_SIZE+1,Number(pageValue)*PAGE_SIZE);
    const result=await env.DB.prepare(sql).bind(...params).all();
    const rows=result.results||[];
    return workerJson({
      ok:true,
      warehouse:{id:warehouse.id,name:warehouse.name},
      stock:{
        items:rows.slice(0,PAGE_SIZE).map(p=>({
          id:p.id,
          number:p.part_number,
          name:p.name,
          ...(displayNames?{stock_display_name:p.stock_display_name||null}:{}),
          sap:p.sap_number||null,
          needsVerification:p.review_status==='PENDING',
          quantity:p.quantity===null||p.quantity===undefined?null:Number(p.quantity)
        })),
        page:Number(pageValue),
        hasMore:rows.length>PAGE_SIZE,
        knownItems:Number(count?.known_items||0),
        catalogItems:Number(count?.catalog_items||0)
      }
    });
  }catch(error) {
    console.error('GPBS PL stock read failed',error?.name||'Error');
    return failure('Nie udało się pobrać stanów magazynowych.',503);
  }
}

export function onRequestPost() {
  return failure('Ten moduł jest tylko do odczytu.',405);
}
