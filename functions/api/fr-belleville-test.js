import {workerJson} from '../../lib/pl-worker-auth.js';
// Retired acceptance-test endpoint. Existing test records are retained, never promoted.
const retired=()=>workerJson({ok:false,error:'Ta wersja aplikacji nie jest już obsługiwana. Odśwież aplikację Belleville.'},410);
export const onRequestGet=retired;
export const onRequestPost=retired;
