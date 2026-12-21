/**
 * HR10 Transit - Dual-Mode Live Service (Multi-Bus Clustering + GPS Jitter Buffer + Native Background GPS)
 * v1.5.0-beta
 */
window.HR10_LIVE = (function () {
  const DEFAULT_PROXY_URL = 'https://hr10-api.hrlivetracking.workers.dev';
  const DEFAULT_DB_URL = '';
  const CACHE_LIVE_KEY = 'hr10_fb_live_cache_v14';
  const CACHE_ALERTS_KEY = 'hr10_fb_alerts_cache_beta1';
  const BROADCAST_KEY = 'hr10_in_bus_state_beta1';
  const NATIVE_WATCHER_KEY = 'hr10_native_watcher_id_beta1';
  const LAST_WRITE_KEY = 'hr10_last_write_ts_beta1';
  const DAILY_AUTO_KEY = 'hr10_daily_commuter_auto_v1';
  const NUDGE_DISMISSED_KEY = 'hr10_nudge_dismissed_ts_v1';
  const ARRIVAL_NOTIF_PREFIX = 'hr10_arrival_notif_ts_';

  const EXPIRE_MS = 10 * 60 * 1000;
  const BROADCAST_MAX_MS = 75 * 60 * 1000;
  const ALERT_MAP_TTL_MS = 35 * 60 * 1000;
  const POLL_MS = 20000;
  const WRITE_THROTTLE_MS = 20000;
  const FETCH_TIMEOUT_MS = 5000;
  const MAX_CONSECUTIVE_OFF_ROAD = 3;
  const MAX_ACCEPTABLE_ACCURACY_M = 120;
  const BROADCAST_CORRIDOR_TOLERANCE_M = 180;
  const CLUSTER_RADIUS_M = 220;
  const AUTO_DETECT_MIN_CONFIDENCE = 42;

  const ALLOWED_DIRS = { sonipat_to_khanpur: true, khanpur_to_sonipat: true };
  const ALLOWED_ALERT_MSGS = {
    'Bus start ho gayi': true,
    'Bus abhi khadi hai': true,
    'Bus late hai': true,
    'Bus ruki hui hai': true,
    'Bus chal padi': true,
    'Seat available': true,
    'Bus full / Standing': true,
    'Bus cancelled': true
  };

  let pollTimer = null;
  let pollVisibilityHandler = null;
  let webWatchId = null;
  let nativeWatcherId = null;
  let firstRoadSample = null;
  let emaSpeedKmh = 0;
  let offRoadStrikeCount = 0;
  let localAutoDetectRunning = false;
  let lastSyncTs = 0;
  let lastSyncOk = false;

  /* ---------- Native Capacitor Plugin Helpers ---------- */
  function isNativeApk() {
    try {
      return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    } catch (e) {
      return false;
    }
  }

  function getCapPlugin(name) {
    try {
      if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) {
        return window.Capacitor.Plugins[name];
      }
    } catch (e) {}
    return null;
  }

  async function getNotificationPermissionStatus() {
    const ln = getCapPlugin('LocalNotifications');
    if (isNativeApk() && ln && typeof ln.checkPermissions === 'function') {
      try {
        const res = await ln.checkPermissions();
        return (res && res.display) ? res.display : 'prompt';
      } catch (e) {
        return 'prompt';
      }
    }
    if (typeof window.Notification !== 'undefined') {
      if (window.Notification.permission === 'granted') return 'granted';
      if (window.Notification.permission === 'denied') return 'denied';
      return 'prompt';
    }
    return 'unsupported';
  }

  async function requestNotificationPermission() {
    const ln = getCapPlugin('LocalNotifications');
    if (isNativeApk() && ln && typeof ln.requestPermissions === 'function') {
      try {
        const res = await ln.requestPermissions();
        return (res && res.display) ? res.display : 'denied';
      } catch (e) {
        return 'denied';
      }
    }
    if (typeof window.Notification !== 'undefined' && typeof window.Notification.requestPermission === 'function') {
      try {
        const res = await window.Notification.requestPermission();
        return res === 'granted' ? 'granted' : 'denied';
      } catch (e) {
        return 'denied';
      }
    }
    return 'unsupported';
  }

  async function checkLocationPermissionStatus() {
    const geo = getCapPlugin('Geolocation');
    if (isNativeApk() && geo && typeof geo.checkPermissions === 'function') {
      try {
        const res = await geo.checkPermissions();
        return (res && (res.location || res.coarseLocation)) || 'prompt';
      } catch (e) {
        return 'prompt';
      }
    }
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      try {
        const st = await navigator.permissions.query({ name: 'geolocation' });
        return st.state || 'prompt';
      } catch (e) {}
    }
    return 'prompt';
  }

  async function requestLocationPermission() {
    const geo = getCapPlugin('Geolocation');
    if (isNativeApk() && geo && typeof geo.requestPermissions === 'function') {
      try {
        const res = await geo.requestPermissions();
        const status = (res && (res.location || res.coarseLocation)) || 'denied';
        return status === 'granted' ? 'granted' : 'denied';
      } catch (e) {
        return 'denied';
      }
    }
    return 'prompt';
  }

  function openAppLocationSettings() {
    const bg = getCapPlugin('BackgroundGeolocation');
    if (isNativeApk() && bg && typeof bg.openSettings === 'function') {
      try { bg.openSettings(); return true; } catch (e) {}
    }
    return false;
  }

  async function getCurrentPositionSafe(options) {
    const opts = Object.assign({ enableHighAccuracy: true, timeout: 8000, maximumAge: 4000, requestPermission: true }, options || {});
    const geo = getCapPlugin('Geolocation');

    if (isNativeApk() && geo && typeof geo.getCurrentPosition === 'function') {
      if (opts.requestPermission) {
        const status = await checkLocationPermissionStatus();
        if (status !== 'granted') {
          const req = await requestLocationPermission();
          if (req !== 'granted') {
            const err = new Error('Location permission denied');
            err.code = 1;
            throw err;
          }
        }
      }
      const pos = await geo.getCurrentPosition({
        enableHighAccuracy: opts.enableHighAccuracy,
        timeout: opts.timeout,
        maximumAge: opts.maximumAge
      });
      return pos;
    }

    if (!navigator.geolocation) {
      const err = new Error('GPS is not supported on this device.');
      err.code = 2;
      throw err;
    }

    return new Promise(function (resolve, reject) {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: opts.enableHighAccuracy,
        timeout: opts.timeout,
        maximumAge: opts.maximumAge
      });
    });
  }

  /* ---------- Core Config & Sanitizers ---------- */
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

  function cleanSingleLiveEntry(item, fallbackSid) {
    if (!item || typeof item !== 'object') return null;
    if (typeof item.ts !== 'number' || !Number.isFinite(item.ts)) return null;
    if (!isValidCoord(item.lat, item.lng)) return null;
    return {
      sid: sanitizeId(item.sid || fallbackSid || '', 20),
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
  }

  // Handles both multi-bus ({ [dir]: { [sid]: payload } }) and legacy single-bus ({ [dir]: payload })
  function sanitizeIncomingLive(raw) {
    const out = { sonipat_to_khanpur: {}, khanpur_to_sonipat: {} };
    if (!raw || typeof raw !== 'object') return out;
    ['sonipat_to_khanpur', 'khanpur_to_sonipat'].forEach(function (dir) {
      const bucket = raw[dir];
      if (!bucket || typeof bucket !== 'object') return;
      if (typeof bucket.ts === 'number' && typeof bucket.lat === 'number') {
        const cleaned = cleanSingleLiveEntry(bucket, 'legacy_01');
        if (cleaned) out[dir][cleaned.sid || 'legacy_01'] = cleaned;
        return;
      }
      Object.keys(bucket).forEach(function (sidKey) {
        const cleaned = cleanSingleLiveEntry(bucket[sidKey], sidKey);
        if (cleaned) out[dir][cleaned.sid || sidKey] = cleaned;
      });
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

  /* ---------- Multi-Bus Clustering & Favorite Stop Arrival Alert ---------- */
  function clusterDirectionLives(items, directionId) {
    const now = Date.now();
    const fresh = items
      .filter(function (item) {
        if (!item || !item.ts) return false;
        const ageMs = now - item.ts;
        return ageMs <= EXPIRE_MS && ageMs >= -15000;
      })
      .sort(function (a, b) { return b.ts - a.ts; });

    const clusters = [];
    fresh.forEach(function (item) {
      let merged = false;
      for (let i = 0; i < clusters.length; i++) {
        const c = clusters[i];
        const distM = (window.HR10_GEOGUARD && window.HR10_GEOGUARD.haversineMeters)
          ? window.HR10_GEOGUARD.haversineMeters(c.lat, c.lng, item.lat, item.lng)
          : Math.abs((c.km || 0) - (item.km || 0)) * 1000;
        if (distM <= CLUSTER_RADIUS_M) {
          c.sharersCount += 1;
          if (item.ts > c.ts) {
            c.ts = item.ts;
            c.lat = item.lat;
            c.lng = item.lng;
            c.km = item.km;
            c.stop = item.stop;
            c.stopId = item.stopId;
            c.speed_kmh = item.speed_kmh;
          }
          merged = true;
          break;
        }
      }
      if (!merged) {
        clusters.push(Object.assign(
          { directionId: directionId, sharersCount: 1 },
          item,
          { ageMin: Math.max(0, Math.floor((now - item.ts) / 60000)) }
        ));
      }
    });

    clusters.forEach(function (c) {
      c.ageMin = Math.max(0, Math.floor((now - c.ts) / 60000));
    });
    return clusters;
  }

  function getActiveLives(directionId) {
    if (!isValidDir(directionId)) return [];
    const all = readCache(CACHE_LIVE_KEY, { sonipat_to_khanpur: {}, khanpur_to_sonipat: {} });
    const bucket = all && all[directionId];
    if (!bucket || typeof bucket !== 'object') return [];
    const list = (typeof bucket.ts === 'number') ? [bucket] : Object.values(bucket);
    return clusterDirectionLives(list, directionId);
  }

  function getAllActiveLives() {
    const up = getActiveLives('sonipat_to_khanpur');
    const dn = getActiveLives('khanpur_to_sonipat');
    return up.concat(dn).sort(function (a, b) { return b.ts - a.ts; });
  }

  function getActiveLive(directionId) {
    const list = getActiveLives(directionId);
    return list.length ? list[0] : null;
  }

  function getAnyActiveLive() {
    const all = getAllActiveLives();
    return all.length ? all[0] : null;
  }

  async function checkFavoriteStopArrivalAlert() {
    if (!window.HR10_DATA || !window.HR10_ENGINE) return;
    if (!window.HR10_DATA.isArrivalAlertEnabled()) return;
    const favStopId = window.HR10_DATA.getFavoriteStop();
    if (!favStopId) return;
    const config = window.HR10_DATA.getConfigSync();
    if (!config) return;

    const status = await getNotificationPermissionStatus();
    if (status !== 'granted') return;

    ['sonipat_to_khanpur', 'khanpur_to_sonipat'].forEach(function (dirId) {
      const lives = getActiveLives(dirId);
      if (!lives.length) return;
      const stops = window.HR10_ENGINE.getOrderedStops(config, dirId, 'all');
      const favIdx = stops.findIndex(function (s) { return s.id === favStopId; });
      if (favIdx <= 0) return;

      const approaching = lives.find(function (bus) {
        const busIdx = stops.findIndex(function (s) { return s.id === bus.stopId; });
        return busIdx >= 0 && busIdx < favIdx && (favIdx - busIdx) <= 2;
      });
      if (!approaching) return;

      const throttleKey = ARRIVAL_NOTIF_PREFIX + dirId + '_' + favStopId;
      try {
        const lastTs = Number(localStorage.getItem(throttleKey) || 0);
        if (Date.now() - lastTs < 20 * 60 * 1000) return;
        localStorage.setItem(throttleKey, String(Date.now()));
      } catch (e) {}

      const favStop = stops[favIdx];
      const title = 'HR10 Bus Approaching ' + favStop.name;
      const body = 'Live bus near ' + (approaching.stop || 'previous stop') + ' (' +
        (dirId === 'sonipat_to_khanpur' ? 'Sonipat to Khanpur' : 'Khanpur to Sonipat') + ').';

      try {
        const ln = getCapPlugin('LocalNotifications');
        if (isNativeApk() && ln && typeof ln.schedule === 'function') {
          ln.schedule({
            notifications: [{
              id: dirId === 'sonipat_to_khanpur' ? 2041 : 2042,
              title: title,
              body: body,
              schedule: { at: new Date(Date.now() + 500) }
            }]
          });
        } else if (typeof window.Notification !== 'undefined' && window.Notification.permission === 'granted') {
          new window.Notification(title, { body: body, icon: './assets/app-icon.png' });
        }
      } catch (e) {}
    });
  }

  /* ---------- Network Sync (Cloudflare Worker) ---------- */
  async function syncAllState() {
    const proxy = getProxyUrl();
    if (proxy) {
      try {
        const appVer = (window.HR10_ROUTE_CONFIG && window.HR10_ROUTE_CONFIG.app_version) || '1.5.0-beta';
        const res = await fetchWithTimeout(proxy + '/api/state?v=' + encodeURIComponent(appVer), { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        const cleanLive = sanitizeIncomingLive(data && data.live);
        const cleanAlerts = sanitizeIncomingAlerts(data && data.alerts);
        writeCache(CACHE_LIVE_KEY, cleanLive);
        writeCache(CACHE_ALERTS_KEY, cleanAlerts);
        lastSyncTs = Date.now();
        lastSyncOk = true;
        checkFavoriteStopArrivalAlert();
        return { live: cleanLive, alerts: cleanAlerts };
      } catch (e) {
        lastSyncOk = false;
        return { live: readCache(CACHE_LIVE_KEY, { sonipat_to_khanpur: {}, khanpur_to_sonipat: {} }), alerts: getCachedRecentAlerts() };
      }
    }
    const [live, alerts] = await Promise.all([fetchLiveFromFirebase(), fetchAlertsFromFirebase()]);
    checkFavoriteStopArrivalAlert();
    return { live: live, alerts: alerts };
  }

  async function fetchLiveFromFirebase() {
    const proxy = getProxyUrl();
    if (proxy) {
      const state = await syncAllState();
      return state.live;
    }
    if (!getDbUrl()) return readCache(CACHE_LIVE_KEY, { sonipat_to_khanpur: {}, khanpur_to_sonipat: {} });
    try {
      const res = await fetchWithTimeout(getDbUrl() + '/live/hr10.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const clean = sanitizeIncomingLive(data);
      writeCache(CACHE_LIVE_KEY, clean);
      return clean;
    } catch (e) {
      return readCache(CACHE_LIVE_KEY, { sonipat_to_khanpur: {}, khanpur_to_sonipat: {} });
    }
  }

  async function publishLive(directionId, payload, force) {
    if (!isValidDir(directionId)) return { ok: false, error: 'Invalid direction' };
    if (!payload || !isValidCoord(payload.lat, payload.lng)) return { ok: false, error: 'Outside HR10 bounds' };

    const now = Date.now();
    const lastWrite = Number(localStorage.getItem(LAST_WRITE_KEY) || 0);
    if (!force && now - lastWrite < WRITE_THROTTLE_MS) {
      return { throttled: true };
    }

    const sid = getSessionId();
    const compact = {
      sid: sid,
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

    const cache = readCache(CACHE_LIVE_KEY, { sonipat_to_khanpur: {}, khanpur_to_sonipat: {} });
    if (!cache[directionId] || typeof cache[directionId] !== 'object' || typeof cache[directionId].ts === 'number') {
      cache[directionId] = {};
    }
    cache[directionId][sid] = compact;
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
      if (!getDbUrl()) return { ok: true, remote: false, data: compact };
      const res = await fetchWithTimeout(getDbUrl() + '/live/hr10/' + directionId + '/' + sid + '.json', {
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
      sid: getSessionId(),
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
    writeCache(CACHE_ALERTS_KEY, localList.slice(0, 12));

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
      if (!getDbUrl()) return { ok: true, remote: false, data: alertObj };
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
    if (!getDbUrl()) return getCachedRecentAlerts();
    try {
      const res = await fetchWithTimeout(getDbUrl() + '/alerts/hr10.json?orderBy="$key"&limitToLast=12', { cache: 'no-store' });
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

  /* ---------- Smart Bus Broadcast (GPS Jitter Buffer + Native Background GPS) ---------- */
  function getBroadcastState() {
    const st = readCache(BROADCAST_KEY, { active: false, detectedDir: null, status: 'idle' });
    if (st.active && st.startedAt && Date.now() - st.startedAt > BROADCAST_MAX_MS) {
      const expired = { active: false, detectedDir: null, status: 'idle' };
      writeCache(BROADCAST_KEY, expired);
      clearNativeWatcherSilently();
      return expired;
    }
    return st;
  }

  async function clearNativeWatcherSilently() {
    const bg = getCapPlugin('BackgroundGeolocation');
    let savedId = nativeWatcherId;
    try {
      if (!savedId) savedId = localStorage.getItem(NATIVE_WATCHER_KEY) || null;
      localStorage.removeItem(NATIVE_WATCHER_KEY);
    } catch (e) {}
    nativeWatcherId = null;
    if (bg && savedId && typeof bg.removeWatcher === 'function') {
      try { await bg.removeWatcher({ id: savedId }); } catch (e) {}
    }
  }

  function stopBroadcast() {
    if (webWatchId !== null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(webWatchId); } catch (e) {}
      webWatchId = null;
    }
    clearNativeWatcherSilently();
    firstRoadSample = null;
    emaSpeedKmh = 0;
    offRoadStrikeCount = 0;
    writeCache(BROADCAST_KEY, { active: false, detectedDir: null, status: 'idle' });
  }

  async function handleIncomingGpsPoint(lat, lng, speedKmh, accuracyM, config, cb) {
    const st = getBroadcastState();
    if (!st.active) {
      stopBroadcast();
      if (cb.onStateChange) cb.onStateChange(getBroadcastState());
      return;
    }

    // Ignore wildly inaccurate GPS spikes while already broadcasting
    if (st.hasPublishedOnce && Number.isFinite(accuracyM) && accuracyM > MAX_ACCEPTABLE_ACCURACY_M) {
      return;
    }

    const geo = window.HR10_GEOGUARD.analyzePointOnRoute(lat, lng, config);
    const isWithinCorridor = geo.onMainRoad || Boolean(geo.terminal) ||
      (st.hasPublishedOnce && geo.distanceFromRoadM <= BROADCAST_CORRIDOR_TOLERANCE_M);

    if (!isWithinCorridor) {
      // Initial check rejects immediately if clearly off-route; active broadcast uses 3-strike jitter buffer
      if (!st.hasPublishedOnce) {
        stopBroadcast();
        if (cb.onNotInBus) cb.onNotInBus(geo.distanceFromRoadM);
        if (cb.onStateChange) cb.onStateChange(getBroadcastState());
        return;
      }
      offRoadStrikeCount += 1;
      if (offRoadStrikeCount >= MAX_CONSECUTIVE_OFF_ROAD) {
        stopBroadcast();
        if (cb.onNotInBus) cb.onNotInBus(geo.distanceFromRoadM);
        if (cb.onStateChange) cb.onStateChange(getBroadcastState());
      }
      return;
    }

    offRoadStrikeCount = 0;

    const currentSample = { lat: lat, lng: lng, progressKm: geo.progressKm, ts: Date.now() };
    let detectedDir = st.detectedDir;

    if (!detectedDir) {
      // If user starts right at Sonipat Bus Stand or Khanpur Kalan Stand, direction is immediately known
      if (geo.terminal && geo.terminal.direction_id) {
        detectedDir = geo.terminal.direction_id;
      } else if (!firstRoadSample) {
        firstRoadSample = currentSample;
        writeCache(BROADCAST_KEY, {
          active: true,
          detectedDir: null,
          status: 'detecting_direction',
          nearestStop: geo.nearestStop ? geo.nearestStop.name : 'HR10 Road',
          backgroundNative: Boolean(st.backgroundNative),
          startedAt: st.startedAt
        });
        if (cb.onStateChange) cb.onStateChange(getBroadcastState());
        return;
      } else {
        detectedDir = window.HR10_GEOGUARD.detectDirection(firstRoadSample, currentSample);
        if (!detectedDir) return;
      }

      writeCache(BROADCAST_KEY, {
        active: true,
        detectedDir: detectedDir,
        status: 'broadcasting',
        nearestStop: geo.nearestStop ? geo.nearestStop.name : 'HR10 Road',
        backgroundNative: Boolean(st.backgroundNative),
        startedAt: st.startedAt
      });
      if (cb.onDirectionDetected) cb.onDirectionDetected(detectedDir);
      if (cb.onStateChange) cb.onStateChange(getBroadcastState());
    }

    const stopName = geo.nearestStop ? geo.nearestStop.name : 'HR10 Main Road';
    const stopId = geo.nearestStop ? geo.nearestStop.id : '';
    const smoothedSpeed = (window.HR10_ENGINE && typeof window.HR10_ENGINE.smoothSpeedEMA === 'function')
      ? window.HR10_ENGINE.smoothSpeedEMA(speedKmh, emaSpeedKmh, 0.3)
      : speedKmh;
    emaSpeedKmh = smoothedSpeed;

    const res = await publishLive(detectedDir, {
      lat: geo.snappedLat,
      lng: geo.snappedLng,
      km: geo.progressKm,
      speed_kmh: smoothedSpeed,
      stopId: stopId,
      stopName: stopName,
      message: 'Live bus near ' + stopName
    }, !st.hasPublishedOnce);

    if (!res.throttled) {
      writeCache(BROADCAST_KEY, {
        active: true,
        detectedDir: detectedDir,
        status: 'broadcasting',
        nearestStop: stopName,
        hasPublishedOnce: true,
        backgroundNative: Boolean(st.backgroundNative),
        startedAt: st.startedAt
      });
      if (cb.onSynced) cb.onSynced(detectedDir, stopName, res.remote);
      if (cb.onStateChange) cb.onStateChange(getBroadcastState());
    }
  }

  async function startSmartBusBroadcast(config, callbacks, resumeState) {
    const cb = callbacks || {};
    const bg = getCapPlugin('BackgroundGeolocation');
    const useNativeBg = Boolean(isNativeApk() && bg && typeof bg.addWatcher === 'function');

    if (webWatchId !== null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(webWatchId); } catch (e) {}
      webWatchId = null;
    }
    await clearNativeWatcherSilently();
    firstRoadSample = null;
    offRoadStrikeCount = 0;

    const initialState = resumeState && resumeState.active ? {
      active: true,
      detectedDir: resumeState.detectedDir || null,
      status: resumeState.status || 'checking_road',
      nearestStop: resumeState.nearestStop || '',
      hasPublishedOnce: Boolean(resumeState.hasPublishedOnce),
      backgroundNative: useNativeBg,
      startedAt: resumeState.startedAt || Date.now()
    } : {
      active: true,
      detectedDir: null,
      status: 'checking_road',
      backgroundNative: useNativeBg,
      startedAt: Date.now()
    };

    writeCache(BROADCAST_KEY, initialState);
    if (cb.onStateChange) cb.onStateChange(getBroadcastState());

    if (useNativeBg) {
      try {
        const notifStatus = await getNotificationPermissionStatus();
        if (notifStatus !== 'granted') {
          await requestNotificationPermission();
        }

        const id = await bg.addWatcher(
          {
            backgroundTitle: 'HR10 Live Bus Sharing Active',
            backgroundMessage: 'Sharing live bus location on HR10 route. Tap to open or stop.',
            requestPermissions: true,
            stale: false,
            distanceFilter: 25
          },
          function (location, error) {
            if (error) {
              if (error.code === 'NOT_AUTHORIZED') {
                stopBroadcast();
                if (cb.onPermissionDenied) {
                  cb.onPermissionDenied();
                } else if (cb.onError) {
                  cb.onError('Location permission denied. Enable GPS in App Settings to share.');
                }
                if (cb.onStateChange) cb.onStateChange(getBroadcastState());
              }
              return;
            }
            if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) return;
            const speedKmh = location.speed && location.speed > 0 ? Math.max(0, location.speed * 3.6) : 0;
            handleIncomingGpsPoint(location.latitude, location.longitude, speedKmh, location.accuracy, config, cb);
          }
        );

        nativeWatcherId = id;
        try { localStorage.setItem(NATIVE_WATCHER_KEY, String(id)); } catch (e) {}
        return;
      } catch (e) {
        stopBroadcast();
        if (cb.onError) cb.onError('Could not start background GPS. Check Location & Notification permissions.');
        if (cb.onStateChange) cb.onStateChange(getBroadcastState());
        return;
      }
    }

    if (!navigator.geolocation) {
      stopBroadcast();
      if (cb.onError) cb.onError('GPS is not supported on this browser.');
      if (cb.onStateChange) cb.onStateChange(getBroadcastState());
      return;
    }

    webWatchId = navigator.geolocation.watchPosition(
      function (pos) {
        const speedKmh = pos.coords.speed ? Math.max(0, pos.coords.speed * 3.6) : 0;
        handleIncomingGpsPoint(pos.coords.latitude, pos.coords.longitude, speedKmh, pos.coords.accuracy, config, cb);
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

  function resumeBroadcastIfActive(config, callbacks) {
    const st = getBroadcastState();
    if (st && st.active) {
      startSmartBusBroadcast(config, callbacks, st);
    }
  }

  window.addEventListener('pagehide', function () {
    stopSmartPolling();
    if (!isNativeApk() && webWatchId !== null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(webWatchId); } catch (e) {}
      webWatchId = null;
    }
  });

  /* ---------- Daily Commuter Auto-Mode & Local-Only Bus Auto-Detection ---------- */
  function isDailyCommuterAutoEnabled() {
    try { return localStorage.getItem(DAILY_AUTO_KEY) === '1'; } catch (e) { return false; }
  }

  function setDailyCommuterAutoEnabled(enabled) {
    try { localStorage.setItem(DAILY_AUTO_KEY, enabled ? '1' : '0'); } catch (e) {}
  }

  async function runLocalBusAutoDetect(config, callbacks) {
    const cb = callbacks || {};
    if (localAutoDetectRunning || !config || !window.HR10_GEOGUARD || !window.HR10_ENGINE) return;
    if (getBroadcastState().active) return;

    try {
      const lastDismiss = Number(sessionStorage.getItem(NUDGE_DISMISSED_KEY) || 0);
      if (lastDismiss && Date.now() - lastDismiss < 30 * 60 * 1000) return;
    } catch (e) {}

    const perm = await checkLocationPermissionStatus();
    if (perm !== 'granted') return;

    localAutoDetectRunning = true;
    try {
      const p1 = await getCurrentPositionSafe({ enableHighAccuracy: true, timeout: 5000, maximumAge: 2000, requestPermission: false });
      if (!p1 || !p1.coords) return;
      const g1 = window.HR10_GEOGUARD.analyzePointOnRoute(p1.coords.latitude, p1.coords.longitude, config);
      if (!g1.onMainRoad && !g1.terminal) return;

      await new Promise(function (r) { setTimeout(r, 6000); });
      if (getBroadcastState().active) return;

      const p2 = await getCurrentPositionSafe({ enableHighAccuracy: true, timeout: 5000, maximumAge: 1000, requestPermission: false });
      if (!p2 || !p2.coords) return;
      const g2 = window.HR10_GEOGUARD.analyzePointOnRoute(p2.coords.latitude, p2.coords.longitude, config);
      if (!g2.onMainRoad && !g2.terminal) return;

      const distM = window.HR10_GEOGUARD.haversineMeters(
        p1.coords.latitude, p1.coords.longitude,
        p2.coords.latitude, p2.coords.longitude
      );
      const dtSec = Math.max(1, ((p2.timestamp || Date.now()) - (p1.timestamp || (Date.now() - 6000))) / 1000);
      const calcSpeedKmh = (distM / dtSec) * 3.6;
      const reportedSpeedKmh = (p2.coords.speed && p2.coords.speed > 0) ? p2.coords.speed * 3.6 : 0;
      const speedKmh = Math.max(calcSpeedKmh, reportedSpeedKmh);

      if (speedKmh < 15 || speedKmh > 75) return;

      const detectedDir = window.HR10_GEOGUARD.detectDirection(g1, g2) || (g1.terminal && g1.terminal.direction_id);
      if (!detectedDir) return;

      const activeInfo = window.HR10_ENGINE.getActiveAndNextTrip(config, detectedDir, 'all');
      const inScheduleWindow = Boolean(activeInfo.runningTrips && activeInfo.runningTrips.length > 0);
      if (!inScheduleWindow) return;

      const confidence = window.HR10_ENGINE.computeBusConfidenceScore({
        inScheduleWindow: inScheduleWindow,
        speedKmh: speedKmh,
        accelMs2: 0.8,
        startedNearStand: Boolean(g1.terminal || g2.terminal),
        stopDwellCount: 0,
        hasNearbyCorroboration: Boolean(getActiveLive(detectedDir))
      });

      if (confidence < AUTO_DETECT_MIN_CONFIDENCE) return;

      const matchInfo = {
        directionId: detectedDir,
        nearestStop: g2.nearestStop ? g2.nearestStop.name : 'HR10 Main Road',
        speedKmh: Math.round(speedKmh),
        confidence: confidence
      };

      if (isDailyCommuterAutoEnabled()) {
        if (typeof cb.onAutoStart === 'function') cb.onAutoStart(matchInfo);
      } else if (typeof cb.onBusDetected === 'function') {
        cb.onBusDetected(matchInfo);
      }
    } catch (e) {
      // Silent local check failure
    } finally {
      localAutoDetectRunning = false;
    }
  }

  // Register lightweight offline Service Worker on Web/PWA (skip inside native Capacitor shell)
  if (!isNativeApk() && typeof navigator !== 'undefined' && 'serviceWorker' in navigator && window.location && /^https?:$/i.test(window.location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    });
  }

  function getLastSyncInfo() {
    return { ts: lastSyncTs, ok: lastSyncOk };
  }

  return {
    isNativeApk,
    getLastSyncInfo,
    isDailyCommuterAutoEnabled,
    setDailyCommuterAutoEnabled,
    runLocalBusAutoDetect,
    getNotificationPermissionStatus,
    requestNotificationPermission,
    checkLocationPermissionStatus,
    requestLocationPermission,
    openAppLocationSettings,
    getCurrentPositionSafe,
    fetchWithTimeout,
    syncAllState,
    fetchLiveFromFirebase,
    getActiveLives,
    getAllActiveLives,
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
    resumeBroadcastIfActive,
    stopBroadcast
  };
})();
