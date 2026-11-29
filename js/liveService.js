/**
 * HR10 Transit — Dual-Mode Live Service (Cloudflare Worker Proxy + Direct REST Fallback)
 * - When `config.firebase.proxyURL` is set:
 *     * 1 single GET /api/state per 20s (served from Cloudflare 15s Edge Cache!)
 *     * POST /api/live & POST /api/alert go exclusively through Worker (Firebase URL & Secret stay 100% hidden)
 * - When `proxyURL` is empty (""):
 *     * Falls back seamlessly to direct Firebase RTDB REST API for quick local testing
 */
window.HR10_LIVE = (function () {
  const DEFAULT_PROXY_URL = 'https://hr10-api.hrlivetracking.workers.dev';
  const DEFAULT_DB_URL = '';
  const CACHE_LIVE_KEY = 'hr10_fb_live_cache_beta1';
  const CACHE_ALERTS_KEY = 'hr10_fb_alerts_cache_beta1';
  const BROADCAST_KEY = 'hr10_in_bus_state_beta1';
  const LAST_WRITE_KEY = 'hr10_last_write_ts_beta1';
  const EXPIRE_MS = 10 * 60 * 1000;
  const ALERT_MAP_TTL_MS = 35 * 60 * 1000;
  const POLL_MS = 20000;
  const WRITE_THROTTLE_MS = 20000;
  const FETCH_TIMEOUT_MS = 5000;

  const ALLOWED_DIRS = { sonipat_to_khanpur: true, khanpur_to_sonipat: true };
  const ALLOWED_ALERT_MSGS = {
    'Bus start ho gayi': true,
    'Bus abhi khadi hai': true,
    'Bus late hai': true,
    'Bus ruki hui hai': true,
    'Bus chal padi': true
  };

  let pollTimer = null;
  let pollVisibilityHandler = null;
  let watchId = null;
  let firstRoadSample = null;

  function getDbUrl() {
    const cfg = window.HR10_ROUTE_CONFIG && window.HR10_ROUTE_CONFIG.firebase;
    return (cfg && cfg.databaseURL) ? cfg.databaseURL : DEFAULT_DB_URL;
  }

  function getProxyUrl() {
    const cfg = window.HR10_ROUTE_CONFIG && window.HR10_ROUTE_CONFIG.firebase;
    return ((cfg && cfg.proxyURL) ? cfg.proxyURL : DEFAULT_PROXY_URL).replace(/\/+$/, '');
  }

  function sanitizeText(val, maxLen) {
    return String(val || '').replace(/[<>]/g, '').trim().slice(0, maxLen);
  }

  function sanitizeId(val, maxLen) {
    return String(val || '').replace(/[^a-z0-9_]/g, '').slice(0, maxLen);
  }

  function isValidCoord(lat, lng) {
    return Number.isFinite(lat) && Number.isFinite(lng) &&
      lat >= 28.92 && lat <= 29.25 && lng >= 76.70 && lng <= 77.12;
  }

  function isValidDir(dir) {
    return Boolean(ALLOWED_DIRS[dir]);
  }

  async function fetchWithTimeout(url, options, timeoutMs) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || FETCH_TIMEOUT_MS) : null;
    try {
      const opts = Object.assign({}, options || {});
      if (ctrl) opts.signal = ctrl.signal;
      return await fetch(url, opts);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function getSessionId() {
    let sid = '';
    try { sid = sessionStorage.getItem('hr10_anon_sid') || ''; } catch (e) {}
    if (!/^t_[a-z0-9]{6,16}$/.test(sid)) {
      sid = 't_' + Math.random().toString(36).slice(2, 10).replace(/[^a-z0-9]/g, '0');
      try { sessionStorage.setItem('hr10_anon_sid', sid); } catch (e) {}
    }
    return sid;
  }

  function readCache(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeCache(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  function sanitizeIncomingLive(raw) {
    if (!raw || typeof raw !== 'object') return {};
    const out = {};
    ['sonipat_to_khanpur', 'khanpur_to_sonipat'].forEach(function (dir) {
      const item = raw[dir];
      if (!item || typeof item !== 'object') return;
      if (typeof item.ts !== 'number' || !Number.isFinite(item.ts)) return;
      if (!isValidCoord(item.lat, item.lng)) return;
      out[dir] = {
        sid: sanitizeId(item.sid, 20),
        stop: sanitizeText(item.stop || 'HR10 Road', 45),
        stopId: sanitizeId(item.stopId, 30),
        msg: sanitizeText(item.msg || 'Live passenger on HR10', 80),
        lat: Number(item.lat),
        lng: Number(item.lng),
        km: Number.isFinite(item.km) ? Math.max(0, Math.min(45, Number(item.km))) : 0,
        speed_kmh: Number.isFinite(item.speed_kmh) ? Math.max(0, Math.min(100, Math.round(item.speed_kmh))) : 0,
        ts: item.ts,
        flags: Number.isFinite(item.flags) ? Math.max(0, Math.min(50, Math.round(item.flags))) : 0
      };
    });
    return out;
  }

  function sanitizeIncomingAlerts(raw) {
    if (!raw || typeof raw !== 'object') return [];
    const now = Date.now();
    return Object.values(raw)
      .filter(function (a) {
        return a && typeof a === 'object' &&
          isValidDir(a.dir) &&
          typeof a.ts === 'number' && Number.isFinite(a.ts) &&
          (now - a.ts) >= -15000 && (now - a.ts) < 3 * 60 * 60 * 1000 &&
          isValidCoord(a.lat, a.lng);
      })
      .map(function (a) {
        return {
          dir: a.dir,
          stop: sanitizeText(a.stop || 'HR10 Road', 45),
          stopId: sanitizeId(a.stopId, 30),
          msg: sanitizeText(a.msg || '', 80),
          matchedBus: sanitizeText(a.matchedBus || '', 75),
          lat: Number(a.lat),
          lng: Number(a.lng),
          ts: a.ts
        };
      })
      .sort(function (a, b) { return b.ts - a.ts; });
  }

  // Single combined state fetch when Cloudflare Worker proxyURL is configured
  async function syncAllState() {
    const proxy = getProxyUrl();
    if (proxy) {
      try {
        const res = await fetchWithTimeout(proxy + '/api/state', { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        const cleanLive = sanitizeIncomingLive(data && data.live);
        const cleanAlerts = sanitizeIncomingAlerts(data && data.alerts);
        writeCache(CACHE_LIVE_KEY, cleanLive);
        writeCache(CACHE_ALERTS_KEY, cleanAlerts);
        return { live: cleanLive, alerts: cleanAlerts };
      } catch (e) {
        return { live: readCache(CACHE_LIVE_KEY, {}), alerts: getCachedRecentAlerts() };
      }
    }
    const [live, alerts] = await Promise.all([fetchLiveFromFirebase(), fetchAlertsFromFirebase()]);
    return { live: live, alerts: alerts };
  }

  async function fetchLiveFromFirebase() {
    const proxy = getProxyUrl();
    if (proxy) {
      const state = await syncAllState();
      return state.live;
    }
    try {
      const res = await fetchWithTimeout(getDbUrl() + '/live/hr10.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const clean = sanitizeIncomingLive(data);
      writeCache(CACHE_LIVE_KEY, clean);
      return clean;
    } catch (e) {
      return readCache(CACHE_LIVE_KEY, {});
    }
  }

  function getActiveLive(directionId) {
    if (!isValidDir(directionId)) return null;
    const all = readCache(CACHE_LIVE_KEY, {});
    const item = all[directionId];
    if (!item || !item.ts) return null;
    const ageMs = Date.now() - item.ts;
    if (ageMs > EXPIRE_MS || ageMs < -15000) return null;
    return Object.assign({ directionId: directionId }, item, { ageMin: Math.max(0, Math.floor(ageMs / 60000)) });
  }

  function getAnyActiveLive() {
    const up = getActiveLive('sonipat_to_khanpur');
    const dn = getActiveLive('khanpur_to_sonipat');
    if (up && dn) return up.ts >= dn.ts ? up : dn;
    return up || dn || null;
  }

  async function publishLive(directionId, payload, force) {
    if (!isValidDir(directionId)) return { ok: false, error: 'Invalid direction' };
    if (!payload || !isValidCoord(payload.lat, payload.lng)) return { ok: false, error: 'Outside HR10 bounds' };

    const now = Date.now();
    const lastWrite = Number(localStorage.getItem(LAST_WRITE_KEY) || 0);
    if (!force && now - lastWrite < WRITE_THROTTLE_MS) {
      return { throttled: true };
    }

    const compact = {
      sid: getSessionId(),
      stop: sanitizeText(payload.stopName || 'HR10 Road', 45),
      stopId: sanitizeId(payload.stopId || '', 30),
      msg: sanitizeText(payload.message || 'Live passenger on HR10', 80),
      lat: Number(payload.lat.toFixed(5)),
      lng: Number(payload.lng.toFixed(5)),
      km: Number.isFinite(payload.km) ? Number(Math.max(0, Math.min(45, payload.km)).toFixed(1)) : 0,
      speed_kmh: Number.isFinite(payload.speed_kmh) ? Math.min(100, Math.max(0, Math.round(payload.speed_kmh))) : 0,
      ts: now,
      flags: 0
    };

    const cache = readCache(CACHE_LIVE_KEY, {});
    cache[directionId] = compact;
    writeCache(CACHE_LIVE_KEY, cache);
    try { localStorage.setItem(LAST_WRITE_KEY, String(now)); } catch (e) {}

    try {
      const proxy = getProxyUrl();
      if (proxy) {
        const res = await fetchWithTimeout(proxy + '/api/live', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.assign({ dir: directionId }, compact))
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return { ok: true, remote: true, data: compact };
      }

      const res = await fetchWithTimeout(getDbUrl() + '/live/hr10/' + directionId + '.json', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(compact)
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return { ok: true, remote: true, data: compact };
    } catch (e) {
      return { ok: true, remote: false, data: compact };
    }
  }

  async function postGeoAlert(payload) {
    if (!payload || !isValidDir(payload.directionId)) return { ok: false, remote: false };
    if (!ALLOWED_ALERT_MSGS[payload.message]) return { ok: false, remote: false };
    if (!isValidCoord(payload.lat, payload.lng)) return { ok: false, remote: false };

    const now = Date.now();
    const alertObj = {
      dir: payload.directionId,
      stop: sanitizeText(payload.stopName || 'HR10 Road', 45),
      stopId: sanitizeId(payload.stopId || '', 30),
      msg: payload.message,
      matchedBus: sanitizeText(payload.matchedBus || 'Scheduled HR10 Bus', 75),
      lat: Number(payload.lat.toFixed(5)),
      lng: Number(payload.lng.toFixed(5)),
      ts: now
    };

    const localList = readCache(CACHE_ALERTS_KEY, []);
    localList.unshift(alertObj);
    writeCache(CACHE_ALERTS_KEY, localList.slice(0, 10));

    try {
      const proxy = getProxyUrl();
      if (proxy) {
        const res = await fetchWithTimeout(proxy + '/api/alert', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(alertObj)
        });
        return { ok: true, remote: res.ok, data: alertObj };
      }
      const rand4 = Math.random().toString(36).slice(2, 6).replace(/[^a-z0-9]/g, '0').padEnd(4, '0');
      const key = 'a_' + now + '_' + rand4;
      const res = await fetchWithTimeout(getDbUrl() + '/alerts/hr10/' + key + '.json', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(alertObj)
      });
      return { ok: true, remote: res.ok, data: alertObj };
    } catch (e) {
      return { ok: true, remote: false, data: alertObj };
    }
  }

  async function fetchAlertsFromFirebase() {
    const proxy = getProxyUrl();
    if (proxy) {
      const state = await syncAllState();
      return state.alerts;
    }
    try {
      const res = await fetchWithTimeout(getDbUrl() + '/alerts/hr10.json?orderBy="$key"&limitToLast=8', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const raw = await res.json();
      const list = sanitizeIncomingAlerts(raw);
      writeCache(CACHE_ALERTS_KEY, list);
      return list;
    } catch (e) {
      return getCachedRecentAlerts();
    }
  }

  function getCachedRecentAlerts() {
    const list = readCache(CACHE_ALERTS_KEY, []);
    const now = Date.now();
    return list.filter(item => item && item.ts && (now - item.ts) < 3 * 60 * 60 * 1000 && (now - item.ts) >= -15000);
  }

  function getMapVisibleAlerts() {
    const now = Date.now();
    return getCachedRecentAlerts().filter(function (a) {
      return isValidCoord(a.lat, a.lng) && (now - a.ts) <= ALERT_MAP_TTL_MS;
    });
  }

  function startSmartPolling(onUpdate) {
    stopSmartPolling();
    let inFlight = false;
    async function tick() {
      if (inFlight || document.visibilityState === 'hidden') return;
      inFlight = true;
      try {
        await syncAllState();
        if (typeof onUpdate === 'function') onUpdate();
      } finally {
        inFlight = false;
      }
    }
    tick();
    pollTimer = setInterval(tick, POLL_MS);
    pollVisibilityHandler = function () {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', pollVisibilityHandler);
  }

  function stopSmartPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (pollVisibilityHandler) {
      document.removeEventListener('visibilitychange', pollVisibilityHandler);
      pollVisibilityHandler = null;
    }
  }

  function getBroadcastState() {
    const st = readCache(BROADCAST_KEY, { active: false, detectedDir: null, status: 'idle' });
    if (st.active && st.startedAt && Date.now() - st.startedAt > EXPIRE_MS) {
      const expired = { active: false, detectedDir: null, status: 'idle' };
      writeCache(BROADCAST_KEY, expired);
      return expired;
    }
    return st;
  }

  function stopBroadcast() {
    if (watchId !== null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(watchId); } catch (e) {}
      watchId = null;
    }
    firstRoadSample = null;
    writeCache(BROADCAST_KEY, { active: false, detectedDir: null, status: 'idle' });
  }

  function startSmartBusBroadcast(config, callbacks) {
    const cb = callbacks || {};
    if (!navigator.geolocation) {
      if (cb.onError) cb.onError('GPS is not supported on this browser.');
      return;
    }
    if (watchId !== null) {
      try { navigator.geolocation.clearWatch(watchId); } catch (e) {}
      watchId = null;
    }
    firstRoadSample = null;

    writeCache(BROADCAST_KEY, { active: true, detectedDir: null, status: 'checking_road', startedAt: Date.now() });
    if (cb.onStateChange) cb.onStateChange(getBroadcastState());

    watchId = navigator.geolocation.watchPosition(
      async function (pos) {
        const st = getBroadcastState();
        if (!st.active) {
          stopBroadcast();
          if (cb.onStateChange) cb.onStateChange(getBroadcastState());
          return;
        }

        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const speedKmh = pos.coords.speed ? Math.max(0, pos.coords.speed * 3.6) : 0;

        const geo = window.HR10_GEOGUARD.analyzePointOnRoute(lat, lng, config);
        if (!geo.onMainRoad) {
          stopBroadcast();
          if (cb.onNotInBus) cb.onNotInBus(geo.distanceFromRoadM);
          if (cb.onStateChange) cb.onStateChange(getBroadcastState());
          return;
        }

        const currentSample = { lat: lat, lng: lng, progressKm: geo.progressKm, ts: Date.now() };
        if (!firstRoadSample) {
          firstRoadSample = currentSample;
          writeCache(BROADCAST_KEY, {
            active: true, detectedDir: null, status: 'detecting_direction',
            nearestStop: geo.nearestStop ? geo.nearestStop.name : 'HR10 Road', startedAt: st.startedAt
          });
          if (cb.onStateChange) cb.onStateChange(getBroadcastState());
          return;
        }

        let detectedDir = st.detectedDir;
        if (!detectedDir) {
          detectedDir = window.HR10_GEOGUARD.detectDirection(firstRoadSample, currentSample);
          if (!detectedDir) return;
          writeCache(BROADCAST_KEY, {
            active: true, detectedDir: detectedDir, status: 'broadcasting',
            nearestStop: geo.nearestStop ? geo.nearestStop.name : 'HR10 Road', startedAt: st.startedAt
          });
          if (cb.onDirectionDetected) cb.onDirectionDetected(detectedDir);
          if (cb.onStateChange) cb.onStateChange(getBroadcastState());
        }

        const stopName = geo.nearestStop ? geo.nearestStop.name : 'HR10 Main Road';
        const stopId = geo.nearestStop ? geo.nearestStop.id : '';
        const res = await publishLive(detectedDir, {
          lat: geo.snappedLat, lng: geo.snappedLng, km: geo.progressKm, speed_kmh: speedKmh,
          stopId: stopId, stopName: stopName, message: 'Live bus near ' + stopName
        }, !st.hasPublishedOnce);

        if (!res.throttled) {
          writeCache(BROADCAST_KEY, {
            active: true, detectedDir: detectedDir, status: 'broadcasting',
            nearestStop: stopName, hasPublishedOnce: true, startedAt: st.startedAt
          });
          if (cb.onSynced) cb.onSynced(detectedDir, stopName, res.remote);
          if (cb.onStateChange) cb.onStateChange(getBroadcastState());
        }
      },
      function (err) {
        stopBroadcast();
        if (cb.onError) {
          cb.onError(err && err.code === 1
            ? 'Location permission denied. Enable GPS to share.'
            : 'Unable to get GPS signal. Move near a window.');
        }
        if (cb.onStateChange) cb.onStateChange(getBroadcastState());
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 9000 }
    );
  }

  window.addEventListener('pagehide', function () {
    stopSmartPolling();
    if (watchId !== null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(watchId); } catch (e) {}
      watchId = null;
    }
  });

  return {
    fetchWithTimeout,
    syncAllState,
    fetchLiveFromFirebase,
    getActiveLive,
    getAnyActiveLive,
    publishLive,
    postGeoAlert,
    fetchAlertsFromFirebase,
    getCachedRecentAlerts,
    getMapVisibleAlerts,
    startSmartPolling,
    stopSmartPolling,
    getBroadcastState,
    startSmartBusBroadcast,
    stopBroadcast
  };
})();
