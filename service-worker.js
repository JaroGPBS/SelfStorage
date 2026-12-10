const CACHE_NAME = 'selfstorage-shell-v266';
const SCANNER_LIBRARY_URL = 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';
const LOCAL_DATA_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const API_CACHE_DB = 'selfstorage-api-cache-v1';
const API_CACHE_STORE = 'entries';
const TEAM_CACHE_KEY = 'team';
const START_DATA_CACHE_KEY = 'startData';
const WAREHOUSE_CACHE_PREFIX = 'warehouse:';
const PENDING_VISIT_PREFIX = 'pendingVisit:';
const pendingVisitSyncs = new Map();
const authChecks = new Map();

const APP_SHELL = [
  './',
  './index.html',
  './css/app.css?v=8',
  './css/warehouse.css?v=23',
  './css/theme-gpbs.css?v=46',
  './js/gpbs-dialogs.js?v=1',
  './js/app.js?v=166',
  './js/pl-integration.js?v=49',
  './js/api.js?v=4',
  './js/api.js',
  './js/device.js',
  './js/storage.js',
  './js/scanner.js?v=2',
  './js/scanner.js',
  './js/offline.js',
  './js/operation-flow.js?v=3',
  './js/manual-part.js?v=2',
  './js/install.js?v=1',
  './js/auth.js?v=3',
  './js/runtime-fixes.js?v=10',
  './js/admin-ui.js?v=62',
  './js/belleville-serial-match.js?v=1',
  './js/belleville-module-scan.js?v=10',
  './manifest.webmanifest',
  './icons/app-icon.svg',
  './icons/app-icon-192.png?v=8',
  './icons/app-icon-512.png?v=8',
  './icons/gpbs-logo.svg',
  './icons/jaro-signature.svg',
  './images/warehouse-background.jpg?v=2'
];

function openApiCacheDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(API_CACHE_DB, 1);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(API_CACHE_STORE)) {
        db.createObjectStore(API_CACHE_STORE);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readApiCache(key) {
  const db = await openApiCacheDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(API_CACHE_STORE, 'readonly');
    const request = tx.objectStore(API_CACHE_STORE).get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
  });
}

async function writeApiCache(key, value) {
  const db = await openApiCacheDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(API_CACHE_STORE, 'readwrite');
    tx.objectStore(API_CACHE_STORE).put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function deleteApiCache(key) {
  const db = await openApiCacheDb();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(API_CACHE_STORE, 'readwrite');
    tx.objectStore(API_CACHE_STORE).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

function isFresh(entry) {
  const verifiedAt = Number(entry?.verifiedAt || 0);
  return verifiedAt > 0 && Date.now() - verifiedAt < LOCAL_DATA_MAX_AGE_MS;
}

async function hashPin(pin) {
  const value = `selfstorage-local-login:${String(pin || '')}`;
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function jsonResponse(data) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: {
      'Content-Type': 'application/json;charset=UTF-8',
      'Cache-Control': 'no-store'
    }
  });
}

async function readResponseJson(response) {
  try {
    return await response.clone().json();
  } catch {
    return null;
  }
}

async function notifyClients(message) {
  const windows = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true
  });

  for (const client of windows) {
    client.postMessage(message);
  }
}

function normalizeWarehouseCode(value) {
  return String(value || '').trim().toUpperCase();
}

function pendingVisitKey(visitId) {
  return `${PENDING_VISIT_PREFIX}${String(visitId || '')}`;
}

async function postApiPayload(incoming) {
  return fetch('/api/fr', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(incoming)
  });
}

async function cacheWarehouse(code, warehouse) {
  const cleanCode = normalizeWarehouseCode(code);
  if (!cleanCode || !warehouse) return;

  await writeApiCache(`${WAREHOUSE_CACHE_PREFIX}${cleanCode}`, {
    warehouse,
    verifiedAt: Date.now()
  });
}

function visitSyncOk() {
  return {
    ok: true,
    retryable: false,
    error: null
  };
}

function visitSyncError(error, retryable) {
  return {
    ok: false,
    retryable: Boolean(retryable),
    error: String(error || 'Nie udało się potwierdzić rozpoczęcia wizyty.').trim()
  };
}

async function syncPendingVisitStart(visitId) {
  const id = String(visitId || '').trim();
  if (!id) return visitSyncOk();

  if (pendingVisitSyncs.has(id)) {
    return pendingVisitSyncs.get(id);
  }

  const promise = (async () => {
    const key = pendingVisitKey(id);
    const pending = await readApiCache(key);
    if (!pending?.incoming) return visitSyncOk();

    try {
      const response = await postApiPayload(pending.incoming);
      const data = await readResponseJson(response);

      if (!response.ok) {
        const error = data?.error || data?.message || `Błąd HTTP ${response.status}`;
        await writeApiCache(key, {
          ...pending,
          lastError: error,
          lastTryAt: Date.now()
        });
        return visitSyncError(error, true);
      }

      if (!data?.ok) {
        const error = data?.error || data?.message || 'Serwer odrzucił rozpoczęcie wizyty.';
        await writeApiCache(key, {
          ...pending,
          lastError: error,
          lastTryAt: Date.now()
        });
        return visitSyncError(error, false);
      }

      const code = pending.incoming?.payload?.kodMagazynu;
      if (data.magazyn) {
        await cacheWarehouse(code, data.magazyn);
      }

      await deleteApiCache(key);
      return visitSyncOk();
    } catch (error) {
      console.warn('Nie udało się zsynchronizować rozpoczęcia wizyty.', error);

      try {
        await writeApiCache(key, {
          ...pending,
          lastError: error?.message || String(error),
          lastTryAt: Date.now()
        });
      } catch (cacheError) {
        console.warn('Nie udało się zapisać błędu synchronizacji wizyty.', cacheError);
      }

      return visitSyncError(
        'Nie udało się połączyć z serwerem. Aplikacja ponowi próbę automatycznie.',
        true
      );
    }
  })().finally(() => {
    pendingVisitSyncs.delete(id);
  });

  pendingVisitSyncs.set(id, promise);
  return promise;
}

async function handleStartVisitRequest(request, incoming, event) {
  const code = normalizeWarehouseCode(incoming?.payload?.kodMagazynu);
  const visitId = String(incoming?.payload?.idWizyty || '').trim();

  if (code && visitId) {
    try {
      const cached = await readApiCache(`${WAREHOUSE_CACHE_PREFIX}${code}`);

      if (cached?.warehouse && isFresh(cached)) {
        await writeApiCache(pendingVisitKey(visitId), {
          incoming,
          createdAt: Date.now(),
          lastError: null,
          lastTryAt: null
        });

        const syncPromise = syncPendingVisitStart(visitId);
        event?.waitUntil(syncPromise);

        return jsonResponse({
          ok: true,
          idWizyty: visitId,
          start: new Date().toISOString(),
          status: 'AKTYWNA',
          magazyn: cached.warehouse,
          localCache: true
        });
      }
    } catch (error) {
      console.warn('Nie udało się użyć lokalnej pamięci magazynu.', error);
    }
  }

  const response = await fetch(request);
  const data = await readResponseJson(response);

  if (response.ok && data?.ok && code && data?.magazyn) {
    try {
      await cacheWarehouse(code, data.magazyn);
    } catch (error) {
      console.warn('Nie udało się zapisać magazynu w pamięci telefonu.', error);
    }
  }

  return response;
}

async function ensureVisitStartBeforeRequest(incoming) {
  const visitId = String(incoming?.payload?.idWizyty || '').trim();
  if (!visitId) return visitSyncOk();
  return syncPendingVisitStart(visitId);
}

function sameTeamData(cachedTeam, serverTeam) {
  return String(cachedTeam?.id || '') === String(serverTeam?.id || '') &&
    String(cachedTeam?.nazwa || '') === String(serverTeam?.nazwa || '') &&
    String(cachedTeam?.rola || '') === String(serverTeam?.rola || '');
}

async function verifyCachedLogin(incoming, pinHash, cachedTeam) {
  const teamId = String(cachedTeam?.id || '').trim();
  if (!teamId) return false;

  if (authChecks.has(teamId)) {
    return authChecks.get(teamId);
  }

  const promise = (async () => {
    try {
      const response = await postApiPayload(incoming);
      const data = await readResponseJson(response);

      if (!response.ok || !data?.ok || !data?.ekipa) {
        const current = await readApiCache(TEAM_CACHE_KEY);
        if (current?.pinHash === pinHash) {
          await deleteApiCache(TEAM_CACHE_KEY);
        }

        await notifyClients({
          type: 'AUTH_REJECTED',
          message: data?.error || data?.message || 'PIN jest nieprawidłowy lub ekipa nie jest aktywna.'
        });
        return false;
      }

      const serverTeam = data.ekipa;
      await writeApiCache(TEAM_CACHE_KEY, {
        pinHash,
        team: serverTeam,
        verifiedAt: Date.now()
      });

      if (!sameTeamData(cachedTeam, serverTeam)) {
        if (String(cachedTeam?.id || '') !== String(serverTeam?.id || '')) {
          await deleteApiCache(START_DATA_CACHE_KEY);
        }

        await notifyClients({
          type: 'AUTH_REFRESH_REQUIRED',
          message: 'Dane ekipy zostały zmienione. Zaloguj się ponownie.'
        });
        return false;
      }

      await notifyClients({ type: 'AUTH_VERIFIED', idEkipy: teamId });
      return true;
    } catch (error) {
      console.warn('Weryfikacja logowania w tle nie powiodła się.', error);
      await notifyClients({
        type: 'AUTH_UNAVAILABLE',
        message: 'Nie udało się sprawdzić uprawnień. Sprawdź internet i zaloguj się ponownie.'
      });
      return false;
    }
  })().finally(() => {
    authChecks.delete(teamId);
  });

  authChecks.set(teamId, promise);
  return promise;
}

async function waitForPendingAuth(teamId) {
  const id = String(teamId || '').trim();
  if (!id) return false;

  const pending = authChecks.get(id);
  if (!pending) return true;

  return pending;
}

async function handleLoginRequest(request, incoming, event) {
  const pin = String(incoming?.payload?.pin || '').trim();

  if (/^\d{4}$/.test(pin)) {
    try {
      const pinHash = await hashPin(pin);
      const cached = await readApiCache(TEAM_CACHE_KEY);

      if (cached?.pinHash === pinHash && cached?.team) {
        const verification = verifyCachedLogin(incoming, pinHash, cached.team);
        event?.waitUntil(verification);

        return jsonResponse({
          ok: true,
          ekipa: cached.team,
          localCache: true,
          authPending: true
        });
      }
    } catch (error) {
      console.warn('Nie udało się odczytać lokalnej pamięci ekipy.', error);
    }
  }

  const response = await fetch(request);
  const data = await readResponseJson(response);

  if (response.ok && data?.ok && data?.ekipa && /^\d{4}$/.test(pin)) {
    try {
      const pinHash = await hashPin(pin);
      const previousTeam = await readApiCache(TEAM_CACHE_KEY);
      const teamChanged = previousTeam?.team?.id && previousTeam.team.id !== data.ekipa.id;

      await writeApiCache(TEAM_CACHE_KEY, {
        pinHash,
        team: data.ekipa,
        verifiedAt: Date.now()
      });

      if (teamChanged) {
        await deleteApiCache(START_DATA_CACHE_KEY);
      }

      await notifyClients({ type: 'AUTH_VERIFIED', idEkipy: data.ekipa.id });
    } catch (error) {
      console.warn('Nie udało się zapisać lokalnej pamięci ekipy.', error);
    }
  }

  return response;
}

async function handleStartDataRequest(request, incoming) {
  const teamId = String(incoming?.payload?.idEkipy || '').trim();
  const forceFresh = incoming?.payload?.fresh === true;

  if (teamId && !forceFresh) {
    try {
      const cached = await readApiCache(START_DATA_CACHE_KEY);
      if (cached?.teamId === teamId && cached?.data && isFresh(cached)) {
        return jsonResponse(cached.data);
      }
    } catch (error) {
      console.warn('Nie udało się odczytać lokalnej listy części.', error);
    }
  }

  const response = await fetch(request);
  const data = await readResponseJson(response);

  if (response.ok && data?.ok && teamId) {
    try {
      await writeApiCache(START_DATA_CACHE_KEY, {
        teamId,
        data,
        verifiedAt: Date.now()
      });
    } catch (error) {
      console.warn('Nie udało się zapisać lokalnej listy części.', error);
    }
  }

  return response;
}

async function handleApiRequest(request, event) {
  let incoming;

  try {
    incoming = await request.clone().json();
  } catch {
    return fetch(request);
  }

  if (incoming?.action === 'LOGIN') {
    return handleLoginRequest(request, incoming, event);
  }

  if (incoming?.action === 'POBIERZ_DANE_STARTOWE') {
    return handleStartDataRequest(request, incoming);
  }

  if (incoming?.action === 'SKAN_MAGAZYNU') {
    const authReady = await waitForPendingAuth(incoming?.payload?.idEkipy);
    if (!authReady) {
      return jsonResponse({
        ok: false,
        error: 'Brak aktywnych uprawnień. Zaloguj się ponownie.'
      });
    }

    return handleStartVisitRequest(request, incoming, event);
  }

  if (incoming?.action === 'ZAPISZ_SESJE' || incoming?.action === 'ZAKONCZ_WIZYTE') {
    const visitState = await ensureVisitStartBeforeRequest(incoming);

    if (!visitState.ok) {
      const visitId = String(incoming?.payload?.idWizyty || '').trim();

      if (!visitState.retryable && incoming?.action === 'ZAKONCZ_WIZYTE') {
        await notifyClients({
          type: 'VISIT_START_REJECTED',
          visitId,
          message: visitState.error
        });
      }

      if (visitState.retryable) {
        return jsonResponse({
          ok: false,
          code: 'VISIT_START_PENDING',
          error: visitState.error || 'Rozpoczęcie wizyty nie zostało jeszcze potwierdzone przez serwer. Aplikacja ponowi próbę automatycznie.'
        });
      }

      return jsonResponse({
        ok: false,
        code: 'VISIT_START_REJECTED',
        error: `Serwer odrzucił rozpoczęcie wizyty: ${visitState.error}`
      });
    }
  }

  return fetch(request);
}

async function cacheScannerLibrary(cache) {
  try {
    const request = new Request(SCANNER_LIBRARY_URL, {
      mode: 'no-cors',
      cache: 'no-store'
    });
    const response = await fetch(request);
    await cache.put(SCANNER_LIBRARY_URL, response.clone());
  } catch (error) {
    console.warn('Nie udało się wstępnie zapisać biblioteki skanera w cache.', error);
  }
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await cache.addAll(APP_SHELL.map(url=>new Request(url,{cache:'reload'})));
      await cacheScannerLibrary(cache);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys
        .filter(key => key !== CACHE_NAME)
        .map(key => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener('message', event => {
  const data = event?.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'CLEAR_PENDING_VISIT') {
    const visitId = String(data.visitId || '').trim();
    if (!visitId) return;
    event.waitUntil(deleteApiCache(pendingVisitKey(visitId)));
  }
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);

  // D1 endpoints use native, uncached authenticated requests.
  if (url.pathname === '/api') {
    if (request.method === 'POST') {
      event.respondWith(handleApiRequest(request, event));
    }
    return;
  }

  // Never cache authenticated PL route data, including offline fallback.
  if (url.origin===self.location.origin &&
      (url.pathname==='/api/pl/route'||url.pathname==='/api/pl-routes'||url.pathname==='/api/pl/session')) return;

  // Never cache per-team missed-week status or the live reminder text.
  if (url.pathname === '/api/fr-weekly' ||
      url.pathname === '/api/fr-weekly-message' ||
      url.pathname === '/api/fr-loading-plans' ||
      url.pathname === '/api/fr-belleville-operations') return;

  if (request.method !== 'GET') return;

  if (url.href === SCANNER_LIBRARY_URL) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async cache => {
        const cached = await cache.match(SCANNER_LIBRARY_URL);
        if (cached) return cached;

        try {
          const response = await fetch(request);
          await cache.put(SCANNER_LIBRARY_URL, response.clone());
          return response;
        } catch {
          return Response.error();
        }
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    try {
      const response = await fetch(request, request.mode==='navigate'||['script','style'].includes(request.destination)?{cache:'no-store'}:{});
      if (response && response.ok) {
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      const cached = await cache.match(request);
      if (cached) return cached;

      if (request.mode === 'navigate') {
        const fallback = await cache.match('./index.html');
        if (fallback) return fallback;
      }

      return Response.error();
    }
  })());
});
// System push intentionally does NOT open the weekly inventory or any other page.
// Tapping the reminder just dismisses it; work in the mobile app is never blocked.
self.addEventListener('push',event=>{
  event.waitUntil((async()=>{
    let message='Przypomnienie: wykonaj cotygodniową inwentaryzację części na samochodzie.';
    try {
      const response=await fetch('/api/fr-weekly-message',{cache:'no-store'});
      if(response.ok){
        const data=await response.json();
        if(typeof data.message==='string'&&data.message.length<=200)message=data.message;
      }
    }catch{}
    await self.registration.showNotification('GPBS Storage · Inwentaryzacja',{
      body:message,icon:'/icons/app-icon-192.png?v=8',
      badge:'/icons/app-icon-192.png?v=8',
      tag:'gbps-fr-weekly',renotify:false
    });
  })());
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
});
