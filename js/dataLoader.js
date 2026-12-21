window.HR10_DATA = (function () {
  const VARIANT_KEY = 'hr10_selected_variant_v11';
  const REMOTE_SCHED_KEY = 'hr10_remote_schedule_v1';
  const REMOTE_SYNC_TS_KEY = 'hr10_remote_schedule_sync_ts_v1';
  const LANG_KEY = 'hr10_lang_v1';
  const FAV_STOP_KEY = 'hr10_favorite_stop_v1';
  const ARRIVAL_ALERT_KEY = 'hr10_arrival_alert_enabled_v1';
  const THEME_KEY = 'hr10_theme_v1';
  const SYNC_COOLDOWN_MS = 10 * 60 * 1000;

  const ALLOWED_VARIANTS = {
    all: true,
    via_sekhpura: true,
    via_purkhas_direct: true,
    via_bajana_purkhas: true,
    via_barwasni: true,
    via_juan_rolad: true,
    via_ganaur: true
  };

  function applyCachedSchedule(cfg) {
    if (!cfg) return cfg;
    try {
      const raw = localStorage.getItem(REMOTE_SCHED_KEY);
      if (!raw) return cfg;
      const saved = JSON.parse(raw);
      if (saved && Array.isArray(saved.scheduled_trips) && saved.scheduled_trips.length >= 10) {
        cfg.scheduled_trips = saved.scheduled_trips;
        if (saved.timetable_fetched_date) cfg.timetable_fetched_date = saved.timetable_fetched_date;
        if (saved.last_verified_date) cfg.last_verified_date = saved.last_verified_date;
        if (saved.official_source_url) cfg.official_source_url = saved.official_source_url;
      }
    } catch (e) {}
    return cfg;
  }

  function getConfigSync() {
    const cfg = window.HR10_ROUTE_CONFIG || null;
    return applyCachedSchedule(cfg);
  }

  function validateRemoteTrips(trips) {
    if (!Array.isArray(trips) || trips.length < 10 || trips.length > 200) return false;
    return trips.every(function (t) {
      return t && typeof t === 'object' &&
        (t.direction_id === 'sonipat_to_khanpur' || t.direction_id === 'khanpur_to_sonipat') &&
        typeof t.departure_time === 'string' && /^\d{1,2}:\d{2}$/.test(t.departure_time);
    });
  }

  async function syncRemoteSchedule(config, onUpdated, force) {
    if (!config || !config.firebase || !config.firebase.proxyURL) return false;
    const now = Date.now();
    try {
      const lastSync = Number(localStorage.getItem(REMOTE_SYNC_TS_KEY) || 0);
      if (!force && now - lastSync < SYNC_COOLDOWN_MS) return false;
    } catch (e) {}

    const url = config.firebase.proxyURL.replace(/\/+$/, '') + '/api/schedule';
    try {
      const fetcher = (window.HR10_LIVE && window.HR10_LIVE.fetchWithTimeout)
        ? window.HR10_LIVE.fetchWithTimeout
        : fetch;
      const res = await fetcher(url, { cache: 'no-store' }, 5000);
      if (!res.ok) return false;
      const data = await res.json();
      try { localStorage.setItem(REMOTE_SYNC_TS_KEY, String(now)); } catch (e) {}
      if (!data || data.unchanged || !validateRemoteTrips(data.scheduled_trips)) return false;

      const cleanPayload = {
        timetable_fetched_date: String(data.timetable_fetched_date || config.timetable_fetched_date || '28 Nov 2026').slice(0, 32),
        last_verified_date: String(data.last_verified_date || data.timetable_fetched_date || '05 Dec 2026').slice(0, 32),
        official_source_url: 'https://hartrans.gov.in/document-category/bus-time-table/',
        scheduled_trips: data.scheduled_trips
      };
      try { localStorage.setItem(REMOTE_SCHED_KEY, JSON.stringify(cleanPayload)); } catch (e) {}
      applyCachedSchedule(config);
      if (typeof onUpdated === 'function') onUpdated(config);
      return true;
    } catch (e) {
      return false;
    }
  }

  function getSelectedVariant() {
    try {
      const val = localStorage.getItem(VARIANT_KEY);
      if (val && ALLOWED_VARIANTS[val]) return val;
    } catch (e) {}
    return 'all';
  }

  function setSelectedVariant(variantId) {
    if (!ALLOWED_VARIANTS[variantId]) return;
    try { localStorage.setItem(VARIANT_KEY, variantId); } catch (e) {}
  }

  function getLanguage() {
    try {
      const val = localStorage.getItem(LANG_KEY);
      return val === 'hi' ? 'hi' : 'en';
    } catch (e) {
      return 'en';
    }
  }

  function setLanguage(lang) {
    const clean = lang === 'hi' ? 'hi' : 'en';
    try { localStorage.setItem(LANG_KEY, clean); } catch (e) {}
    return clean;
  }

  function getFavoriteStop() {
    try {
      return localStorage.getItem(FAV_STOP_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function setFavoriteStop(stopId) {
    const clean = String(stopId || '').replace(/[^a-z0-9_]/g, '').slice(0, 30);
    try {
      if (!clean) localStorage.removeItem(FAV_STOP_KEY);
      else localStorage.setItem(FAV_STOP_KEY, clean);
    } catch (e) {}
    return clean;
  }

  function isArrivalAlertEnabled() {
    try {
      return localStorage.getItem(ARRIVAL_ALERT_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function setArrivalAlertEnabled(enabled) {
    try { localStorage.setItem(ARRIVAL_ALERT_KEY, enabled ? '1' : '0'); } catch (e) {}
  }


  function getTheme() {
    try {
      const v = localStorage.getItem(THEME_KEY);
      return (v === 'dark' || v === 'light' || v === 'system') ? v : 'system';
    } catch (e) {
      return 'system';
    }
  }

  function setTheme(mode) {
    const clean = (mode === 'dark' || mode === 'light' || mode === 'system') ? mode : 'system';
    try { localStorage.setItem(THEME_KEY, clean); } catch (e) {}
    return clean;
  }

  return {
    getConfigSync,
    getTheme,
    setTheme,
    syncRemoteSchedule,
    getSelectedVariant,
    setSelectedVariant,
    getLanguage,
    setLanguage,
    getFavoriteStop,
    setFavoriteStop,
    isArrivalAlertEnabled,
    setArrivalAlertEnabled
  };
})();
