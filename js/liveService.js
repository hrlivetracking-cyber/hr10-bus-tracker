/**
 * HR10 Transit - Dual-Mode Live Service (Cloudflare Worker Proxy + Native Capacitor Background GPS)
 * v1.2.0-beta:
 * - Zero location requests on startup (trust-first progressive permissions).
 * - Notification permission helper for startup & foreground service readiness.
 * - Native @capacitor/geolocation for on-demand Map & Quick-Update checks.
 * - Native @capacitor-community/background-geolocation for persistent background GPS sharing with notification.
 * - Graceful web browser fallback when opened outside the APK.
 */
window.HR10_LIVE = (function () {
  const DEFAULT_PROXY_URL = 'https://hr10-api.hrlivetracking.workers.dev';
  const DEFAULT_DB_URL = '';
  const CACHE_LIVE_KEY = 'hr10_fb_live_cache_beta1';
  const CACHE_ALERTS_KEY = 'hr10_fb_alerts_cache_beta1';
  const BROADCAST_KEY = 'hr10_in_bus_state_beta1';
  const NATIVE_WATCHER_KEY = 'hr10_native_watcher_id_beta1';
  const LAST_WRITE_KEY = 'hr10_last_write_ts_beta1';
  const DAILY_AUTO_KEY = 'hr10_daily_commuter_auto_v1';
  const NUDGE_DISMISSED_KEY = 'hr10_nudge_dismissed_ts_v1';

  const EXPIRE_MS = 10 * 60 * 1000;          // Server bus dot expires after 10 min of silence
  const BROADCAST_MAX_MS = 75 * 60 * 1000;   // Full 62-min Sonipat-Khanpur trip + buffer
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
  let webWatchId = null;
  let nativeWatcherId = null;
  let firstRoadSample = null;
  let emaSpeedKmh = 0;
  let localAutoDetectRunning = false;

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

  // Unified one-time GPS fetch: uses native Capacitor Geolocation on APK, navigator.geolocation on web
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

  /* ---------- Network Sync (Cloudflare Worker) ---------- */
  async function syncAllState() {
    const proxy = getProxyUrl();
    if (proxy) {
      try {
        const appVer = (window.HR10_ROUTE_CONFIG && window.HR10_ROUTE_CONFIG.app_version) || '1.2.0';
        const res = await fetchWithTimeout(proxy + '/api/state?v=' + encodeURIComponent(appVer), { cache: 'no-store' });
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
    if (!getDbUrl()) return readCache(CACHE_LIVE_KEY, {});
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
      if (!getDbUrl()) return { ok: true, remote: false, data: compact };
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

  /* ---------- Smart Bus Broadcast (Native Background GPS + Web Fallback) ---------- */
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
    writeCache(BROADCAST_KEY, { active: false, detectedDir: null, status: 'idle' });
  }

  async function handleIncomingGpsPoint(lat, lng, speedKmh, config, cb) {
    const st = getBroadcastState();
    if (!st.active) {
      stopBroadcast();
      if (cb.onStateChange) cb.onStateChange(getBroadcastState());
      return;
    }

    const geo = window.HR10_GEOGUARD.analyzePointOnRoute(lat, lng, config);
    if (!geo.onMainRoad) {
      stopBroadcast();
      if (cb.onNotInBus) cb.onNotInBus(geo.distanceFromRoadM);
      if (cb.onStateChange) cb.onStateChange(getBroadcastState());
      return;
    }

    const currentSample = { lat: lat, lng: lng, progressKm: geo.progressKm, ts: Date.now() };
    let detectedDir = st.detectedDir;

    if (!detectedDir) {
      if (!firstRoadSample) {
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
      }

      detectedDir = window.HR10_GEOGUARD.detectDirection(firstRoadSample, currentSample);
      if (!detectedDir) return;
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

    // Clean any previous active watcher first
    if (webWatchId !== null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(webWatchId); } catch (e) {}
      webWatchId = null;
    }
    await clearNativeWatcherSilently();
    firstRoadSample = null;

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

    // 1. NATIVE ANDROID APK PATH (Persistent Background GPS + Foreground Notification)
    if (useNativeBg) {
      try {
        // Ensure Notification permission on Android 13+ so Foreground Service notification displays cleanly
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
            handleIncomingGpsPoint(location.latitude, location.longitude, speedKmh, config, cb);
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

    // 2. WEB BROWSER FALLBACK PATH
    if (!navigator.geolocation) {
      stopBroadcast();
      if (cb.onError) cb.onError('GPS is not supported on this browser.');
      if (cb.onStateChange) cb.onStateChange(getBroadcastState());
      return;
    }

    webWatchId = navigator.geolocation.watchPosition(
      function (pos) {
        const speedKmh = pos.coords.speed ? Math.max(0, pos.coords.speed * 3.6) : 0;
        handleIncomingGpsPoint(pos.coords.latitude, pos.coords.longitude, speedKmh, config, cb);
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

  // On pagehide: stop foreground polling only; DO NOT kill native Android background GPS service!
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

    // Respect recent nudge dismissal (30 min cooldown)
    try {
      const lastDismiss = Number(sessionStorage.getItem(NUDGE_DISMISSED_KEY) || 0);
      if (lastDismiss && Date.now() - lastDismiss < 30 * 60 * 1000) return;
    } catch (e) {}

    // Trust-first: ONLY run if location permission is ALREADY granted (never prompt on startup)
    const perm = await checkLocationPermissionStatus();
    if (perm !== 'granted') return;

    localAutoDetectRunning = true;
    try {
      const p1 = await getCurrentPositionSafe({ enableHighAccuracy: true, timeout: 5000, maximumAge: 2000, requestPermission: false });
      if (!p1 || !p1.coords) return;
      const g1 = window.HR10_GEOGUARD.analyzePointOnRoute(p1.coords.latitude, p1.coords.longitude, config);
      if (!g1.onMainRoad) return;

      // Wait ~6 seconds locally to verify movement speed > 15 km/h (zero server upload)
      await new Promise(function (r) { setTimeout(r, 6000); });
      if (getBroadcastState().active) return;

      const p2 = await getCurrentPositionSafe({ enableHighAccuracy: true, timeout: 5000, maximumAge: 1000, requestPermission: false });
      if (!p2 || !p2.coords) return;
      const g2 = window.HR10_GEOGUARD.analyzePointOnRoute(p2.coords.latitude, p2.coords.longitude, config);
      if (!g2.onMainRoad) return;

      const distM = window.HR10_GEOGUARD.haversineMeters(
        p1.coords.latitude, p1.coords.longitude,
        p2.coords.latitude, p2.coords.longitude
      );
      const dtSec = Math.max(1, ((p2.timestamp || Date.now()) - (p1.timestamp || (Date.now() - 6000))) / 1000);
      const calcSpeedKmh = (distM / dtSec) * 3.6;
      const reportedSpeedKmh = (p2.coords.speed && p2.coords.speed > 0) ? p2.coords.speed * 3.6 : 0;
      const speedKmh = Math.max(calcSpeedKmh, reportedSpeedKmh);

      if (speedKmh < 15) return;

      const detectedDir = window.HR10_GEOGUARD.detectDirection(g1, g2) || 'sonipat_to_khanpur';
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

  return {
    isNativeApk,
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
