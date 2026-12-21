/* XSS-Hardened UI Engine + Custom Asset Renderer + Minimised Bell Sheet + Verified 196-Pt Road Map */
window.HR10_UI = (function () {
  const ICONS = {
    bus: '<svg class="icon" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="14" rx="3"/><path d="M4 11h16"/><path d="M8 18v2"/><path d="M16 18v2"/><circle cx="8" cy="14.5" r="1"/><circle cx="16" cy="14.5" r="1"/></svg>',
    busXs: '<svg class="icon icon-xs" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="14" rx="3"/><path d="M4 11h16"/><circle cx="8" cy="14.5" r="1"/><circle cx="16" cy="14.5" r="1"/></svg>',
    shield: '<svg class="icon" viewBox="0 0 24 24"><path d="M12 3l7 3v6c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6l7-3z"/></svg>',
    back: '<svg class="icon" viewBox="0 0 24 24"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>',
    close: '<svg class="icon icon-sm" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    chevronDown: '<svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>',
    chevronRight: '<svg class="icon icon-xs" viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg>',
    navArrow: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 2.5L19.2 19.6L12 16.1L4.8 19.6L12 2.5Z"/></svg>',
    crosshair: '<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/></svg>',
    layers: '<svg class="icon" viewBox="0 0 24 24"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/></svg>',
    refresh: '<svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>',
    fit: '<svg class="icon" viewBox="0 0 24 24"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/></svg>',
    gmapPin: '<svg class="icon icon-xs" viewBox="0 0 24 24"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.5"/></svg>',
    map: '<svg class="icon" viewBox="0 0 24 24"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>',
    bell: '<svg class="icon" viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    bellXs: '<svg class="icon icon-xs" viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    radio: '<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49"/><path d="M7.76 16.24a6 6 0 0 1 0-8.49"/></svg>',
    download: '<svg class="icon" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    star: '<svg class="icon icon-xs" viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    share: '<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>',
    search: '<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>'
  };

  let toastEl = null;
  let toastTimer = null;
  let alertBannerEl = null;
  let alertBannerTimer = null;
  let mapLibrePromise = null;

  // Strict HTML encoder to prevent Stored/Reflected XSS in all dynamic views & MapLibre popups
  function escapeHtml(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }


  /* Lightweight EN / Hindi Localization (Zero-Emoji) */
  const HI_STOPS = {
    sonipat_bus_stand: 'सोनीपत बस स्टैंड',
    tharu: 'थारू',
    shahzadpur: 'शहजादपुर',
    sandal: 'संदल',
    chatiya: 'चिटाना / चटिया',
    panchi: 'पांची',
    udesipur: 'उदेशीपुर',
    purkhas: 'पुरखास',
    shekhpura: 'शेखपुरा मोड़',
    bhambari: 'भंबेवा / भंभारी',
    saiya_khera: 'सैया खेड़ा',
    kalana: 'कलाना',
    moi_hooda: 'मोई हुड्डा',
    dubheta: 'दुभेटा',
    kasandi: 'कसांडी',
    khanpur_kalan: 'खानपुर कलां'
  };

  const I18N = {
    en: {
      nextUp: 'Next: Sonipat to Khanpur',
      nextDn: 'Next: Khanpur to Sonipat',
      viewSchedule: 'View Full Bus Schedule',
      insideBus: 'Inside this bus?',
      insideSub: 'Auto-checks main road & direction',
      noLive: 'Nobody sharing live right now',
      tapToTrack: 'Tap to Track',
      quickSteps: 'Quick Route Steps',
      fullLine: 'Full Line',
      myStop: 'My Stop',
      pickStop: 'Select your daily stop',
      dirUp: 'Sonipat to Khanpur',
      dirDn: 'Khanpur to Sonipat',
      tomorrow: 'Tomorrow'
    },
    hi: {
      nextUp: 'अगली: सोनीपत से खानपुर',
      nextDn: 'अगली: खानपुर से सोनीपत',
      viewSchedule: 'पूरा बस टाइमटेबल देखें',
      insideBus: 'क्या आप इस बस में हैं?',
      insideSub: 'मेन रोड और दिशा अपने-आप जांचेगा',
      noLive: 'अभी कोई लाइव लोकेशन शेयर नहीं कर रहा',
      tapToTrack: 'लाइव मैप देखें',
      quickSteps: 'त्वरित रूट स्टॉप्स',
      fullLine: 'पूरा रूट',
      myStop: 'मेरा स्टॉप',
      pickStop: 'अपना रोज़ का स्टॉप चुनें',
      dirUp: 'सोनीपत से खानपुर',
      dirDn: 'खानपुर से सोनीपत',
      tomorrow: 'कल'
    }
  };

  function getLang() {
    return (window.HR10_DATA && typeof window.HR10_DATA.getLanguage === 'function')
      ? window.HR10_DATA.getLanguage()
      : 'en';
  }

  function t(key) {
    const lang = getLang();
    return (I18N[lang] && I18N[lang][key]) || (I18N.en && I18N.en[key]) || key;
  }

  function formatStopName(stop) {
    if (!stop) return '';
    if (getLang() === 'hi' && stop.id && HI_STOPS[stop.id]) {
      return HI_STOPS[stop.id];
    }
    return stop.name || '';
  }

  function renderBrandAsset(containerEl, type, sizeClass) {
    if (!containerEl) return;
    const cfg = window.HR10_ROUTE_CONFIG || {};
    const branding = cfg.branding || {};
    const rawSrc = type === 'app'
      ? (branding.app_icon || './assets/app-icon.png')
      : (branding.bus_icon || './assets/bus-icon.png');
    // Only allow safe local relative asset paths
    const src = /^\.\/assets\/[a-zA-Z0-9._-]+$/.test(rawSrc) ? rawSrc : './assets/bus-icon.png';
    const fallbackSvg = sizeClass === 'asset-bus-img-xs' ? ICONS.busXs : ICONS.bus;

    const img = document.createElement('img');
    img.src = src;
    img.alt = type === 'app' ? 'HR10 App Icon' : 'Bus Icon';
    img.className = sizeClass || (type === 'app' ? 'asset-app-img' : 'asset-bus-img');
    img.onerror = function () {
      containerEl.innerHTML = fallbackSvg;
    };
    containerEl.innerHTML = '';
    containerEl.appendChild(img);
  }

  function ensureMapLibreLoaded() {
    if (window.maplibregl) return Promise.resolve(window.maplibregl);
    if (mapLibrePromise) return mapLibrePromise;

    const SOURCES = [
      { js: './vendor/maplibre/maplibre-gl.js', css: './vendor/maplibre/maplibre-gl.css' },
      { js: 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js', css: 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css' },
      { js: 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js', css: 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css' }
    ];

    mapLibrePromise = new Promise(function (resolve) {
      function tryIndex(idx) {
        if (window.maplibregl) { resolve(window.maplibregl); return; }
        if (idx >= SOURCES.length) { resolve(null); return; }
        const pair = SOURCES[idx];

        const oldCss = document.querySelector('link[data-ml-css]');
        if (oldCss) oldCss.remove();
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.setAttribute('data-ml-css', '1');
        css.href = pair.css;
        document.head.appendChild(css);

        const sc = document.createElement('script');
        sc.src = pair.js;
        sc.async = true;
        sc.onload = function () {
          if (window.maplibregl) resolve(window.maplibregl);
          else tryIndex(idx + 1);
        };
        sc.onerror = function () {
          sc.remove();
          tryIndex(idx + 1);
        };
        document.head.appendChild(sc);
      }
      tryIndex(0);
    });
    return mapLibrePromise;
  }

  function showToast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast-container';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = String(msg || '');
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('show');
    }, 2500);
  }

  function showNotInBusBanner(distanceMeters) {
    if (!alertBannerEl) {
      alertBannerEl = document.createElement('div');
      alertBannerEl.className = 'not-in-bus-banner';
      alertBannerEl.innerHTML =
        '<div>' +
          '<div class="not-in-bus-text">Sorry! Looks like you are not inside the bus.</div>' +
          '<div class="not-in-bus-sub" id="notInBusSub"></div>' +
        '</div>' +
        '<button type="button" class="banner-close-btn" aria-label="Close">' + ICONS.close + '</button>';
      alertBannerEl.querySelector('.banner-close-btn').addEventListener('click', function () {
        alertBannerEl.classList.remove('show');
      });
      document.body.appendChild(alertBannerEl);
    }
    const sub = alertBannerEl.querySelector('#notInBusSub');
    if (sub) {
      sub.textContent = Number.isFinite(distanceMeters)
        ? 'You are ~' + Math.round(distanceMeters) + 'm away from the HR10 main bus road.'
        : 'Move onto the HR10 main bus road to share live bus location.';
    }
    alertBannerEl.classList.add('show');
    clearTimeout(alertBannerTimer);
    alertBannerTimer = setTimeout(function () {
      alertBannerEl.classList.remove('show');
    }, 5200);
  }

  function getGoogleMapsPinUrl(lat, lng) {
    const la = Number(lat), ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return 'https://maps.google.com/';
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(la.toFixed(5) + ',' + ln.toFixed(5));
  }

  function getGoogleMapsDirUrl(lat, lng) {
    const la = Number(lat), ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return 'https://maps.google.com/';
    return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(la.toFixed(5) + ',' + ln.toFixed(5));
  }

  function createBusOrbElement(mode, bearingDeg) {
    const el = document.createElement('div');
    if (mode === 'live') {
      el.className = 'bus-orb live';
      el.innerHTML = '<span class="bus-orb-halo"></span><span class="bus-orb-ring"></span><span class="bus-orb-core"></span>';
      renderBrandAsset(el.querySelector('.bus-orb-core'), 'bus', 'asset-bus-img-xs');
      return el;
    }
    // Soft glowing amber zone with centered directional SVG arrow (root stays untransformed for MapLibre)
    const angle = Number.isFinite(bearingDeg) ? Math.round(((bearingDeg % 360) + 360) % 360) : 0;
    el.className = 'bus-orb possible';
    el.innerHTML =
      '<span class="bus-orb-zone-core"></span>' +
      '<span class="bus-orb-zone-wave"></span>' +
      '<span class="bus-orb-arrow" style="transform: rotate(' + angle + 'deg);">' + ICONS.navArrow + '</span>';
    return el;
  }

  function createAlertPinElement() {
    const el = document.createElement('div');
    el.className = 'alert-map-pin';
    el.innerHTML = ICONS.bellXs;
    return el;
  }

  function attachBellMiniSheet(triggerEl, config, onAfterPost) {
    if (!triggerEl || !config) return;

    let backdrop = document.getElementById('bellSheetBackdrop');
    let sheet = document.getElementById('bellMiniSheet');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'bellSheetBackdrop';
      backdrop.className = 'sheet-backdrop';
      document.body.appendChild(backdrop);

      sheet = document.createElement('section');
      sheet.id = 'bellMiniSheet';
      sheet.className = 'bell-mini-sheet';
      sheet.setAttribute('aria-label', 'Live Bus Updates');
      sheet.innerHTML =
        '<div class="sheet-grabber"></div>' +
        '<div class="sheet-top-bar">' +
          '<div class="sheet-title">Quick Bus Update</div>' +
          '<button type="button" class="icon-btn" id="closeBellSheetBtn" style="width:32px; height:32px;" aria-label="Close">' + ICONS.close + '</button>' +
        '</div>' +
        '<div id="bellSheetBody"></div>' +
        '<div style="display:flex; justify-content:space-between; align-items:center; margin:8px 0 8px;">' +
          '<span style="font-size:12px; font-weight:700; color:var(--text-secondary);">Recent Community Updates</span>' +
          '<a href="./map.html" style="font-size:12px; font-weight:700; color:var(--google-blue); text-decoration:none;">View on Map</a>' +
        '</div>' +
        '<div id="bellSheetFeed"></div>';
      document.body.appendChild(sheet);
    }

    let currentGeo = null;
    let selectedDir = 'sonipat_to_khanpur';
    let lastPostTs = 0;
    let isPosting = false;

    function closeSheet() {
      backdrop.classList.remove('open');
      sheet.classList.remove('open');
    }

    backdrop.onclick = closeSheet;
    sheet.querySelector('#closeBellSheetBtn').onclick = closeSheet;

    async function renderMiniFeed() {
      const feedEl = sheet.querySelector('#bellSheetFeed');
      const list = await window.HR10_LIVE.fetchAlertsFromFirebase();
      if (!list.length) {
        feedEl.innerHTML = '<div class="mini-feed-item"><span style="font-size:12px; color:var(--text-secondary);">No recent updates yet.</span></div>';
        return;
      }
      feedEl.innerHTML = list.slice(0, 3).map(function (u, i) {
        const ageMin = Math.max(0, Math.floor((Date.now() - u.ts) / 60000));
        return '<div class="mini-feed-item ' + (i === 0 ? 'latest' : '') + '">' +
          '<span style="color:var(--google-blue); margin-top:2px;">' + ICONS.bellXs + '</span>' +
          '<div style="min-width:0;">' +
            '<div style="font-size:12.5px; font-weight:700; color:var(--navy);">' + escapeHtml(u.stop) + ' - ' + escapeHtml(u.msg) + '</div>' +
            (u.matchedBus ? '<div style="font-size:11px; color:#059669; font-weight:600; margin-top:1px;">' + escapeHtml(u.matchedBus) + '</div>' : '') +
            '<div style="font-size:10.5px; color:var(--text-secondary); margin-top:2px;">' + (ageMin === 0 ? 'Just now' : ageMin + 'm ago') + '</div>' +
          '</div>' +
        '</div>';
      }).join('');
    }

    function renderZoneControls() {
      const bodyEl = sheet.querySelector('#bellSheetBody');

      if (!currentGeo) {
        bodyEl.innerHTML =
          '<div class="sheet-zone-box">' +
            '<div><div class="sheet-zone-title">Checking your location...</div>' +
            '<div class="sheet-zone-sub">Verifying if you are near HR10 road or bus stand</div></div>' +
            '<span style="color:var(--google-blue);">' + ICONS.crosshair + '</span>' +
          '</div>';
        return;
      }

      if (currentGeo.error) {
        bodyEl.innerHTML =
          '<div class="not-nearby-box">' +
            '<div class="not-nearby-title">You are not near the bus route</div>' +
            '<div class="not-nearby-sub">' + escapeHtml(currentGeo.error) + '</div>' +
            '<button type="button" class="btn-white-pill" id="recheckBellGpsBtn" style="margin-top:10px;">Re-check GPS</button>' +
          '</div>';
        bodyEl.querySelector('#recheckBellGpsBtn').onclick = checkGpsNow;
        return;
      }

      if (currentGeo.alertZone === 'off_route') {
        bodyEl.innerHTML =
          '<div class="not-nearby-box">' +
            '<div class="not-nearby-title">You are not near the bus route</div>' +
            '<div class="not-nearby-sub">You are ~' + Math.round(currentGeo.distanceFromRoadM) + 'm away from the HR10 bus route.</div>' +
            '<button type="button" class="btn-white-pill" id="recheckBellGpsBtn" style="margin-top:10px;">Re-check Location</button>' +
          '</div>';
        bodyEl.querySelector('#recheckBellGpsBtn').onclick = checkGpsNow;
        return;
      }

      if (currentGeo.alertZone === 'terminal' && currentGeo.terminal) {
        selectedDir = currentGeo.terminal.direction_id;
        const stopObj = config.stops.find(s => s.id === currentGeo.terminal.id) || currentGeo.nearestStop;
        const match = window.HR10_ENGINE.matchBusAtStopNow(config, stopObj, selectedDir);
        const matchTxt = match ? match.label : 'HR10 Scheduled Bus';

        bodyEl.innerHTML =
          '<div class="sheet-zone-box zone-terminal">' +
            '<div>' +
              '<div class="sheet-zone-title">At ' + escapeHtml(currentGeo.terminal.name) + '</div>' +
              '<div class="sheet-zone-sub">' + escapeHtml(matchTxt) + '</div>' +
            '</div>' +
            '<button type="button" class="icon-btn" id="recheckBellGpsBtn" style="width:32px; height:32px;" title="Refresh GPS">' + ICONS.crosshair + '</button>' +
          '</div>' +
          '<div class="report-options-grid cols-3">' +
            '<button type="button" class="report-action-btn" data-msg="Bus start ho gayi"><span>Bus start ho gayi</span><span class="report-action-tag">Started</span></button>' +
            '<button type="button" class="report-action-btn" data-msg="Bus abhi khadi hai"><span>Bus abhi khadi hai</span><span class="report-action-tag">Waiting</span></button>' +
            '<button type="button" class="report-action-btn" data-msg="Bus late hai"><span>Bus late hai</span><span class="report-action-tag">Late</span></button>' +
          '</div>' +
          '<div class="crowd-tags-row">' +
            '<button type="button" class="report-action-btn crowd-tag-btn" data-msg="Seat available">Seat available</button>' +
            '<button type="button" class="report-action-btn crowd-tag-btn" data-msg="Bus full / Standing">Bus full</button>' +
            '<button type="button" class="report-action-btn crowd-tag-btn" data-msg="Bus cancelled">Cancelled</button>' +
          '</div>';

        bodyEl.querySelector('#recheckBellGpsBtn').onclick = checkGpsNow;
        bindReportButtons(bodyEl, currentGeo.terminal.name, currentGeo.terminal.id, matchTxt);
        return;
      }

      const stopName = currentGeo.nearestStop ? currentGeo.nearestStop.name : 'HR10 Main Road';
      const stopId = currentGeo.nearestStop ? currentGeo.nearestStop.id : '';
      const match = window.HR10_ENGINE.matchBusAtStopNow(config, currentGeo.nearestStop, selectedDir);
      const matchTxt = match ? match.label : 'HR10 Bus';

      bodyEl.innerHTML =
        '<div class="sheet-zone-box zone-ok">' +
          '<div>' +
            '<div class="sheet-zone-title">Near ' + escapeHtml(stopName) + '</div>' +
            '<div class="sheet-zone-sub">' + Math.round(currentGeo.distanceFromRoadM) + 'm from HR10 road - ' + escapeHtml(matchTxt) + '</div>' +
          '</div>' +
          '<button type="button" class="icon-btn" id="recheckBellGpsBtn" style="width:32px; height:32px;" title="Refresh GPS">' + ICONS.crosshair + '</button>' +
        '</div>' +
        '<div class="segmented" style="margin-bottom:10px;">' +
          '<button type="button" class="seg-btn ' + (selectedDir === 'sonipat_to_khanpur' ? 'active' : '') + '" data-bdir="sonipat_to_khanpur">Sonipat to Khanpur</button>' +
          '<button type="button" class="seg-btn ' + (selectedDir === 'khanpur_to_sonipat' ? 'active' : '') + '" data-bdir="khanpur_to_sonipat">Khanpur to Sonipat</button>' +
        '</div>' +
        '<div class="report-options-grid">' +
          '<button type="button" class="report-action-btn" data-msg="Bus ruki hui hai"><span>Bus ruki hui hai</span><span class="report-action-tag">Stopped</span></button>' +
          '<button type="button" class="report-action-btn" data-msg="Bus chal padi"><span>Bus chal padi</span><span class="report-action-tag">Moving</span></button>' +
        '</div>' +
          '<div class="crowd-tags-row">' +
            '<button type="button" class="report-action-btn crowd-tag-btn" data-msg="Seat available">Seat available</button>' +
            '<button type="button" class="report-action-btn crowd-tag-btn" data-msg="Bus full / Standing">Bus full</button>' +
            '<button type="button" class="report-action-btn crowd-tag-btn" data-msg="Bus cancelled">Cancelled</button>' +
          '</div>';

      bodyEl.querySelector('#recheckBellGpsBtn').onclick = checkGpsNow;
      bodyEl.querySelectorAll('[data-bdir]').forEach(function (b) {
        b.onclick = function () {
          selectedDir = b.dataset.bdir;
          renderZoneControls();
        };
      });
      bindReportButtons(bodyEl, stopName, stopId, matchTxt);
    }

    function bindReportButtons(bodyEl, stopName, stopId, matchTxt) {
      bodyEl.querySelectorAll('.report-action-btn').forEach(function (btn) {
        btn.onclick = async function () {
          if (isPosting) return;
          const elapsed = Date.now() - lastPostTs;
          if (elapsed < 6000) {
            showToast('Wait ' + Math.ceil((6000 - elapsed) / 1000) + 's before posting again');
            return;
          }
          isPosting = true;
          const origHtml = btn.innerHTML;
          btn.textContent = 'Pinning on map...';
          try {
            const res = await window.HR10_LIVE.postGeoAlert({
              directionId: selectedDir,
              stopName: stopName,
              stopId: stopId,
              lat: currentGeo.snappedLat,
              lng: currentGeo.snappedLng,
              matchedBus: matchTxt,
              message: btn.dataset.msg
            });
            lastPostTs = Date.now();
            showToast(res.remote ? 'Update pinned on HR10 map!' : 'Saved locally (offline)');
            await renderMiniFeed();
            if (typeof onAfterPost === 'function') onAfterPost();
          } finally {
            btn.innerHTML = origHtml;
            isPosting = false;
          }
        };
      });
    }

    function checkGpsNow() {
      currentGeo = null;
      renderZoneControls();

      window.HR10_LIVE.getCurrentPositionSafe({ enableHighAccuracy: true, timeout: 8000, requestPermission: true })
        .then(function (pos) {
          currentGeo = window.HR10_GEOGUARD.analyzePointOnRoute(pos.coords.latitude, pos.coords.longitude, config);
          renderZoneControls();
        })
        .catch(function () {
          currentGeo = { error: 'Location permission is required to verify you are near the HR10 route.' };
          renderZoneControls();
        });
    }

    triggerEl.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      backdrop.classList.add('open');
      sheet.classList.add('open');
      checkGpsNow();
      renderMiniFeed();
    });
  }

  const MAP_STYLES = {
    positron: 'https://tiles.openfreemap.org/styles/positron',
    liberty: 'https://tiles.openfreemap.org/styles/liberty'
  };


  /* Auto-snap alternate routes to real OSM roads via OSRM once & cache locally */
  const ALT_SNAP_CACHE_KEY = 'hr10_snapped_alt_routes_v1';
  let altSnapAttempted = false;

  function applyCachedAltRoutes(config) {
    if (!config || !Array.isArray(config.alternate_routes)) return;
    try {
      const raw = localStorage.getItem(ALT_SNAP_CACHE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;
      config.alternate_routes.forEach(function (rt) {
        const pts = saved[rt.variant_id];
        if (Array.isArray(pts) && pts.length >= 20) {
          rt.coords = pts;
        }
      });
    } catch (e) {}
  }

  async function syncSnappedAlternateRoutes(config, map) {
    if (altSnapAttempted || !config || !Array.isArray(config.alternate_routes)) return;
    altSnapAttempted = true;
    applyCachedAltRoutes(config);

    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(ALT_SNAP_CACHE_KEY) || '{}') || {};
    } catch (e) { saved = {}; }

    const needsFetch = config.alternate_routes.filter(function (rt) {
      return rt && rt.variant_id && Array.isArray(rt.coords) && rt.coords.length >= 2 &&
        (!Array.isArray(saved[rt.variant_id]) || saved[rt.variant_id].length < 20);
    });
    if (!needsFetch.length) return;

    let updated = false;
    for (let i = 0; i < needsFetch.length; i++) {
      const rt = needsFetch[i];
      // Pick up to 12 evenly spaced waypoints so OSRM URL stays short and fast
      const src = rt.coords;
      const step = Math.max(1, Math.floor((src.length - 1) / 10));
      const wp = [];
      for (let j = 0; j < src.length; j += step) wp.push(src[j]);
      if (wp[wp.length - 1] !== src[src.length - 1]) wp.push(src[src.length - 1]);
      const coordStr = wp.map(function (c) { return c[0] + ',' + c[1]; }).join(';');
      const url = 'https://router.project-osrm.org/route/v1/driving/' + coordStr + '?overview=full&geometries=geojson';
      try {
        const fetcher = (window.HR10_LIVE && window.HR10_LIVE.fetchWithTimeout)
          ? window.HR10_LIVE.fetchWithTimeout
          : fetch;
        const res = await fetcher(url, { cache: 'force-cache' }, 6500);
        if (!res.ok) continue;
        const data = await res.json();
        const geom = data && data.routes && data.routes[0] && data.routes[0].geometry && data.routes[0].geometry.coordinates;
        if (Array.isArray(geom) && geom.length >= 20) {
          rt.coords = geom;
          saved[rt.variant_id] = geom;
          updated = true;
        }
      } catch (e) {}
    }

    if (updated) {
      try { localStorage.setItem(ALT_SNAP_CACHE_KEY, JSON.stringify(saved)); } catch (e) {}
      if (map) {
        applyVerifiedRoadLayers(map, config.verified_road_path || [], config);
      }
    }
  }

  function applyVerifiedRoadLayers(map, coords, config) {
    if (!map || !coords || coords.length < 2) return;
    try {
      // Draw alternate HR10 routes first (dashed colored corridors) so main blue corridor sits cleanly on top
      const altRoutes = (config && Array.isArray(config.alternate_routes)) ? config.alternate_routes : [];
      altRoutes.forEach(function (rt) {
        if (!rt || !Array.isArray(rt.coords) || rt.coords.length < 2) return;
        const srcId = 'hr10-alt-' + rt.variant_id;
        const feat = {
          type: 'Feature',
          properties: { label: rt.label || rt.variant_id, variant_id: rt.variant_id },
          geometry: { type: 'LineString', coordinates: rt.coords }
        };
        if (map.getSource(srcId)) {
          map.getSource(srcId).setData(feat);
          return;
        }
        map.addSource(srcId, { type: 'geojson', data: feat });
        map.addLayer({
          id: srcId + '-casing',
          type: 'line',
          source: srcId,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#FFFFFF', 'line-width': 5.5, 'line-opacity': 0.85 }
        });
        map.addLayer({
          id: srcId + '-line',
          type: 'line',
          source: srcId,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': rt.color || '#7C3AED',
            'line-width': 3.2,
            'line-opacity': 0.88,
            'line-dasharray': [2.2, 1.4]
          }
        });
      });

      const feature = { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } };
      if (map.getSource('hr10-road')) {
        map.getSource('hr10-road').setData(feature);
        return;
      }
      map.addSource('hr10-road', { type: 'geojson', data: feature });
      map.addLayer({
        id: 'hr10-road-casing',
        type: 'line',
        source: 'hr10-road',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#FFFFFF', 'line-width': 8.5, 'line-opacity': 0.94 }
      });
      map.addLayer({
        id: 'hr10-road-line',
        type: 'line',
        source: 'hr10-road',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#1A73E8', 'line-width': 5, 'line-opacity': 0.96 }
      });
    } catch (e) {}
  }

  async function createVerifiedRoadMap(containerId, config, options) {
    const opts = options || {};
    const ml = await ensureMapLibreLoaded();
    if (!ml) return null;

    const roadCoords = config.verified_road_path || [];
    let map = null;
    try {
      map = new ml.Map({
        container: containerId,
        style: opts.style || MAP_STYLES.positron,
        center: [76.91, 29.08],
        zoom: 10.4,
        pitch: opts.pitch || 0,
        interactive: opts.interactive !== false,
        fadeDuration: 0,
        attributionControl: false
      });
    } catch (e) {
      return null;
    }

    let stopMarkers = [];
    let alertMarkers = [];
    let isDestroyed = false;

    function fitToRoute(durationMs) {
      if (isDestroyed || !map || roadCoords.length < 2) return;
      try {
        const bounds = new ml.LngLatBounds();
        roadCoords.forEach(c => bounds.extend(c));
        ((config && config.alternate_routes) || []).forEach(function (rt) {
          (rt.coords || []).forEach(function (c) { bounds.extend(c); });
        });
        map.fitBounds(bounds, { padding: opts.fitPadding || 34, duration: durationMs || 0 });
      } catch (e) {}
    }

    function renderStopPins(variantId) {
      if (isDestroyed || !map) return;
      stopMarkers.forEach(m => { try { m.remove(); } catch (e) {} });
      stopMarkers = [];

      const stopList = window.HR10_ENGINE
        ? window.HR10_ENGINE.getOrderedStops(config, 'sonipat_to_khanpur', variantId)
        : config.stops;

      stopList.filter(s => s.coordinates).forEach(function (s, idx) {
        const isTerminal = idx === 0 || idx === stopList.length - 1;
        const el = document.createElement('div');
        el.className = 'stop-pin' + (isTerminal ? ' terminal' : '');
        el.title = s.name;

        const marker = new ml.Marker({ element: el, anchor: 'center' }).setLngLat([s.coordinates.lng, s.coordinates.lat]);
        if (opts.interactive !== false) {
          const gmapDir = getGoogleMapsDirUrl(s.coordinates.lat, s.coordinates.lng);
          marker.setPopup(new ml.Popup({ offset: 14 }).setHTML(
            '<div style="font-weight:700; font-size:13.5px;">' + escapeHtml(s.name) + '</div>' +
            '<div style="font-size:11.5px; color:#5F6C82; margin-top:2px;">Main Road Stop - ' + escapeHtml(s.km_from_sonipat) + ' km</div>' +
            '<a href="' + escapeHtml(gmapDir) + '" target="_blank" rel="noopener noreferrer" style="display:inline-block; margin-top:6px; font-size:12px; font-weight:700; color:#1A73E8; text-decoration:none;">Get directions in Google Maps</a>'
          ));
        }
        marker.addTo(map);
        stopMarkers.push(marker);
      });
    }

    function renderCommunityAlertsOnMap(alerts) {
      if (isDestroyed || !map) return;
      alertMarkers.forEach(m => { try { m.remove(); } catch (e) {} });
      alertMarkers = [];

      (alerts || []).forEach(function (a) {
        if (!Number.isFinite(a.lat) || !Number.isFinite(a.lng)) return;
        const ageMin = Math.max(0, Math.floor((Date.now() - a.ts) / 60000));
        const marker = new ml.Marker({ element: createAlertPinElement(), anchor: 'center' }).setLngLat([a.lng, a.lat]);
        if (opts.interactive !== false) {
          marker.setPopup(new ml.Popup({ offset: 16 }).setHTML(
            '<div style="font-weight:700; font-size:12.5px; color:#4F46E5;">Community Update</div>' +
            '<div style="font-weight:700; font-size:13.5px; margin-top:2px;">' + escapeHtml(a.msg) + '</div>' +
            '<div style="font-size:11.5px; color:#5F6C82; margin-top:3px;">Location: <strong>' + escapeHtml(a.stop) + '</strong></div>' +
            (a.matchedBus ? '<div style="font-size:11.5px; color:#059669; font-weight:600; margin-top:2px;">Bus: ' + escapeHtml(a.matchedBus) + '</div>' : '') +
            '<div style="font-size:11px; color:#94A3B8; margin-top:3px;">Reported ' + (ageMin === 0 ? 'just now' : ageMin + 'm ago') + '</div>'
          ));
        }
        marker.addTo(map);
        alertMarkers.push(marker);
      });
    }

    const initialVariant = opts.variantId || (window.HR10_DATA ? window.HR10_DATA.getSelectedVariant() : 'all');

    applyCachedAltRoutes(config);
    map.on('style.load', function () {
      if (isDestroyed) return;
      applyVerifiedRoadLayers(map, roadCoords, config);
      syncSnappedAlternateRoutes(config, map);
      if (typeof opts.onStyleReady === 'function') opts.onStyleReady(map, roadCoords);
    });

    map.on('load', function () {
      if (isDestroyed) return;
      renderStopPins(initialVariant);
      fitToRoute(0);
      if (typeof opts.onRouteReady === 'function') opts.onRouteReady(roadCoords);
    });

    const onResize = function () { if (!isDestroyed && map) map.resize(); };
    window.addEventListener('resize', onResize);
    window.addEventListener('pagehide', function () {
      isDestroyed = true;
      window.removeEventListener('resize', onResize);
      try { map.remove(); } catch (e) {}
    });

    map.hr10FitRoute = function () { fitToRoute(380); };
    map.hr10SetVariant = renderStopPins;
    map.hr10GetRoadCoords = function (variantId) {
      if (variantId && config && Array.isArray(config.alternate_routes)) {
        const found = config.alternate_routes.find(function (r) { return r.variant_id === variantId; });
        if (found && found.coords && found.coords.length >= 2) return found.coords;
      }
      return roadCoords;
    };
    map.hr10RenderAlerts = renderCommunityAlertsOnMap;
    return map;
  }



  /* Dark Mode Controller (System / Light / Dark + Native StatusBar Sync) */
  function resolveThemeMode(mode) {
    if (mode === 'dark' || mode === 'light') return mode;
    try {
      return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    } catch (e) {
      return 'light';
    }
  }

  function applyTheme(mode) {
    const m = mode || (window.HR10_DATA && window.HR10_DATA.getTheme ? window.HR10_DATA.getTheme() : 'system');
    const resolved = resolveThemeMode(m);
    document.documentElement.setAttribute('data-theme', resolved);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0B1120' : '#10B981');
    try {
      const cap = window.Capacitor;
      if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
        const StatusBar = cap.Plugins && cap.Plugins.StatusBar;
        if (StatusBar) {
          if (typeof StatusBar.setStyle === 'function') {
            StatusBar.setStyle({ style: resolved === 'dark' ? 'DARK' : 'LIGHT' });
          }
          if (typeof StatusBar.setBackgroundColor === 'function') {
            StatusBar.setBackgroundColor({ color: resolved === 'dark' ? '#0B1120' : '#F6F8FB' });
          }
        }
      }
    } catch (e) {}
    return resolved;
  }

  try {
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onSysChange = function () {
        if (window.HR10_DATA && window.HR10_DATA.getTheme && window.HR10_DATA.getTheme() === 'system') {
          applyTheme('system');
        }
      };
      if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onSysChange);
    }
  } catch (e) {}

  /* Native/Web 1-Tap Share Helper with Clipboard Fallback */
  async function shareText(title, text) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: title || 'HR10 Transit', text: text });
        return true;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return false;
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        showToast('Copied bus update to clipboard');
        return true;
      }
    } catch (e) {}
    showToast('Copy not supported on this device');
    return false;
  }

  /* Apple-Style Smooth First-Time Onboarding Guide (Supports Replay & EN/HI) */
  function maybeShowOnboardingGuide(onDone, forceShow) {
    const KEY = 'hr10_onboarding_done_v1';
    if (!forceShow) {
      try {
        if (localStorage.getItem(KEY)) {
          if (typeof onDone === 'function') onDone();
          return;
        }
      } catch (e) {}
    }

    if (document.getElementById('hr10OnboardBackdrop')) return;
    const isHi = getLang() === 'hi';
    const slides = isHi ? [
      {
        icon: ICONS.map,
        theme: '',
        title: 'HR10 लाइव बस ट्रैकिंग',
        desc: 'सोनीपत से खानपुर रूट पर लाइव बस देखें, या लाइव GPS न होने पर टाइमटेबल के हिसाब से संभावित लोकेशन देखें।'
      },
      {
        icon: ICONS.star,
        theme: '',
        title: 'अपना रोज़ का स्टॉप चुनें',
        desc: 'होम स्क्रीन पर अपना गांव/स्टॉप पिन करें ताकि अगली बस का सही समय और 2 स्टॉप पहले अलर्ट मिल सके।'
      },
      {
        icon: ICONS.radio,
        theme: 'green',
        title: '1-टैप लाइव शेयरिंग',
        desc: 'बस में सफर करते समय "क्या आप इस बस में हैं?" ऑन करें। उतरते ही यह अपने-आप सुरक्षित रूप से बंद हो जाएगा।'
      }
    ] : [
      {
        icon: ICONS.map,
        theme: '',
        title: 'Live HR10 Bus Tracking',
        desc: 'See live buses moving on the Sonipat - Khanpur corridor, or check amber schedule zones when nobody is sharing.'
      },
      {
        icon: ICONS.star,
        theme: '',
        title: 'Pin Your Daily Stop',
        desc: 'Pick your village stop in My Stop on Home to get exact next-bus timings and optional 2-stop arrival alerts.'
      },
      {
        icon: ICONS.radio,
        theme: 'green',
        title: '1-Tap Anonymous Sharing',
        desc: 'Turn on "Inside this bus?" while travelling to help fellow commuters. It auto-stops safely when you get off.'
      }
    ];

    let step = 0;
    const backdrop = document.createElement('div');
    backdrop.id = 'hr10OnboardBackdrop';
    backdrop.className = 'onboard-backdrop';
    backdrop.innerHTML =
      '<div class="onboard-card" role="dialog" aria-modal="true" aria-label="Welcome to HR10 Transit">' +
        '<div class="onboard-icon-wrap" id="obIcon"></div>' +
        '<div class="onboard-title" id="obTitle"></div>' +
        '<div class="onboard-desc" id="obDesc"></div>' +
        '<div class="onboard-dots" id="obDots"></div>' +
        '<div class="onboard-actions">' +
          '<button type="button" class="onboard-skip" id="obSkip">Skip</button>' +
          '<button type="button" class="onboard-next" id="obNext">Next</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(backdrop);

    function renderStep() {
      const s = slides[step];
      const iconEl = backdrop.querySelector('#obIcon');
      iconEl.className = 'onboard-icon-wrap' + (s.theme ? ' ' + s.theme : '');
      iconEl.innerHTML = s.icon;
      backdrop.querySelector('#obTitle').textContent = s.title;
      backdrop.querySelector('#obDesc').textContent = s.desc;
      backdrop.querySelector('#obDots').innerHTML = slides.map(function (_, i) {
        return '<span class="onboard-dot' + (i === step ? ' active' : '') + '"></span>';
      }).join('');
      backdrop.querySelector('#obNext').textContent = step === slides.length - 1 ? 'Get Started' : 'Next';
    }

    function finish() {
      try { localStorage.setItem(KEY, '1'); } catch (e) {}
      backdrop.classList.remove('open');
      setTimeout(function () {
        backdrop.remove();
        if (typeof onDone === 'function') onDone();
      }, 280);
    }

    backdrop.querySelector('#obSkip').addEventListener('click', finish);
    backdrop.querySelector('#obNext').addEventListener('click', function () {
      if (step < slides.length - 1) {
        step += 1;
        renderStep();
      } else {
        finish();
      }
    });

    renderStep();
    requestAnimationFrame(function () { backdrop.classList.add('open'); });
  }

  /* Clean, trust-first startup Notification Prompt (NEVER requests location on startup) */
  async function maybePromptNotificationsOnStart() {
    const KEY = 'hr10_notif_prompt_done_v1';
    try {
      if (localStorage.getItem(KEY)) return;
    } catch (e) {}

    if (!window.HR10_LIVE || typeof window.HR10_LIVE.getNotificationPermissionStatus !== 'function') return;
    const current = await window.HR10_LIVE.getNotificationPermissionStatus();
    if (current === 'granted' || current === 'unsupported') {
      try { localStorage.setItem(KEY, current); } catch (e) {}
      return;
    }

    setTimeout(function () {
      if (document.getElementById('hr10NotifBackdrop')) return;
      const backdrop = document.createElement('div');
      backdrop.id = 'hr10NotifBackdrop';
      backdrop.className = 'perm-modal-backdrop';

      const card = document.createElement('div');
      card.className = 'perm-modal-card';
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-labelledby', 'hr10NotifTitle');
      card.innerHTML =
        '<div class="perm-modal-icon">' + ICONS.bell + '</div>' +
        '<div class="perm-modal-title" id="hr10NotifTitle">Allow HR10 Notifications?</div>' +
        '<div class="perm-modal-desc">Receive bus updates and keep live trip sharing active if you choose to share later. Your location is not requested now.</div>' +
        '<div class="perm-modal-actions">' +
          '<button type="button" class="perm-btn-secondary" id="hr10NotifSkip">Not now</button>' +
          '<button type="button" class="perm-btn-primary" id="hr10NotifAllow">Allow</button>' +
        '</div>';

      backdrop.appendChild(card);
      document.body.appendChild(backdrop);
      requestAnimationFrame(function () { backdrop.classList.add('open'); });

      function closeModal(flag) {
        try { localStorage.setItem(KEY, flag); } catch (e) {}
        backdrop.classList.remove('open');
        setTimeout(function () { backdrop.remove(); }, 220);
      }

      document.getElementById('hr10NotifSkip').addEventListener('click', function () {
        closeModal('dismissed');
      });

      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) closeModal('dismissed');
      });

      document.getElementById('hr10NotifAllow').addEventListener('click', async function () {
        closeModal('asked');
        const res = await window.HR10_LIVE.requestNotificationPermission();
        if (res === 'granted') {
          showToast('Notifications enabled');
        } else {
          showToast('Notifications kept off');
        }
      });
    }, 550);
  }

  function showLocationSettingsPrompt() {
    if (document.getElementById('hr10LocSettingsBackdrop')) return;
    const backdrop = document.createElement('div');
    backdrop.id = 'hr10LocSettingsBackdrop';
    backdrop.className = 'perm-modal-backdrop';

    const card = document.createElement('div');
    card.className = 'perm-modal-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.innerHTML =
      '<div class="perm-modal-icon">' + ICONS.gmapPin + '</div>' +
      '<div class="perm-modal-title">Location Permission Required</div>' +
      '<div class="perm-modal-desc">Live bus sharing needs Location access to verify you are on the HR10 main road and share updates in the background.</div>' +
      '<div class="perm-modal-actions">' +
        '<button type="button" class="perm-btn-secondary" id="hr10LocClose">Cancel</button>' +
        '<button type="button" class="perm-btn-primary" id="hr10LocSettings">Open Settings</button>' +
      '</div>';

    backdrop.appendChild(card);
    document.body.appendChild(backdrop);
    requestAnimationFrame(function () { backdrop.classList.add('open'); });

    function close() {
      backdrop.classList.remove('open');
      setTimeout(function () { backdrop.remove(); }, 220);
    }

    document.getElementById('hr10LocClose').addEventListener('click', close);
    backdrop.addEventListener('click', function (e) { if (e.target === backdrop) close(); });
    document.getElementById('hr10LocSettings').addEventListener('click', function () {
      close();
      if (!window.HR10_LIVE.openAppLocationSettings()) {
        showToast('Enable Location permission in Phone Settings');
      }
    });
  }


  /* Global Android Hardware / Gesture Back Button Handler (@capacitor/app) */
  let backListenerAttached = false;
  let lastHomeBackPressTs = 0;

  function initAndroidBackButton() {
    if (backListenerAttached) return;
    try {
      const cap = window.Capacitor;
      if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return;
      const AppPlugin = cap.Plugins && cap.Plugins.App;
      if (!AppPlugin || typeof AppPlugin.addListener !== 'function') return;

      backListenerAttached = true;
      AppPlugin.addListener('backButton', function (data) {
        // Priority (a): Close any open modal, bottom sheet, or MapLibre popup first
        const bugModal = document.getElementById('bugReportBackdrop');
        if (bugModal && bugModal.classList.contains('open')) {
          bugModal.classList.remove('open');
          return;
        }

        const onboard = document.getElementById('hr10OnboardBackdrop');
        if (onboard && onboard.classList.contains('open')) {
          const skipOb = document.getElementById('obSkip');
          if (skipOb) skipOb.click();
          return;
        }

        const nudgeCard = document.getElementById('hr10NudgeCard');
        if (nudgeCard && nudgeCard.classList.contains('open')) {
          const skipNudge = document.getElementById('hr10NudgeDismiss');
          if (skipNudge) skipNudge.click();
          else nudgeCard.classList.remove('open');
          return;
        }

        const updateModal = document.getElementById('hr10UpdateBackdrop');
        if (updateModal && updateModal.classList.contains('open')) {
          const laterBtn = document.getElementById('hr10UpdateLater');
          if (laterBtn) laterBtn.click();
          return;
        }

        const notifModal = document.getElementById('hr10NotifBackdrop');
        if (notifModal && notifModal.classList.contains('open')) {
          const skipBtn = document.getElementById('hr10NotifSkip');
          if (skipBtn) skipBtn.click();
          else notifModal.classList.remove('open');
          return;
        }

        const locModal = document.getElementById('hr10LocSettingsBackdrop');
        if (locModal && locModal.classList.contains('open')) {
          const closeBtn = document.getElementById('hr10LocClose');
          if (closeBtn) closeBtn.click();
          else locModal.classList.remove('open');
          return;
        }

        const bellSheet = document.getElementById('bellMiniSheet');
        const bellBackdrop = document.getElementById('bellSheetBackdrop');
        if (bellSheet && bellSheet.classList.contains('open')) {
          bellSheet.classList.remove('open');
          if (bellBackdrop) bellBackdrop.classList.remove('open');
          return;
        }

        const openPopup = document.querySelector('.maplibregl-popup');
        if (openPopup) {
          const closePopupBtn = openPopup.querySelector('.maplibregl-popup-close-button');
          if (closePopupBtn) closePopupBtn.click();
          else openPopup.remove();
          return;
        }

        // Priority (b): On sub-pages, navigate back or fallback to index.html
        const path = (window.location.pathname || '').toLowerCase();
        const isHome = path === '/' || path === '' || path.endsWith('/index.html') || path.endsWith('index.html');
        if (!isHome) {
          if (data && data.canGoBack && window.history.length > 1) {
            window.history.back();
          } else {
            window.location.href = './index.html';
          }
          return;
        }

        // Priority (c): On index.html, double-press back within 2s to exit
        const now = Date.now();
        if (now - lastHomeBackPressTs < 2000) {
          if (typeof AppPlugin.exitApp === 'function') {
            AppPlugin.exitApp();
          }
        } else {
          lastHomeBackPressTs = now;
          showToast('Press back again to exit');
        }
      });
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAndroidBackButton);
  } else {
    initAndroidBackButton();
  }


  /* App Version Check: Popup Modal + Local Notification -> GitHub Releases */
  function parseSemverParts(verStr) {
    const clean = String(verStr || '0.0.0').replace(/^v/i, '').split('-')[0];
    const parts = clean.split('.').map(function (n) {
      const v = parseInt(n, 10);
      return Number.isFinite(v) ? v : 0;
    });
    while (parts.length < 3) parts.push(0);
    return parts.slice(0, 3);
  }

  function isNewerVersion(currentVer, latestVer) {
    const a = parseSemverParts(currentVer);
    const b = parseSemverParts(latestVer);
    for (let i = 0; i < 3; i++) {
      if (b[i] > a[i]) return true;
      if (b[i] < a[i]) return false;
    }
    return false;
  }

  function isSafeGithubUrl(url) {
    try {
      const parsed = new URL(String(url || ''));
      return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'github.com';
    } catch (e) {
      return false;
    }
  }

  async function sendUpdateNotification(latestVer) {
    const NOTIF_SENT_KEY = 'hr10_update_notif_ver_v1';
    try {
      if (localStorage.getItem(NOTIF_SENT_KEY) === latestVer) return;
    } catch (e) {}

    if (!window.HR10_LIVE) return;
    const status = await window.HR10_LIVE.getNotificationPermissionStatus();
    if (status !== 'granted') return;

    const title = 'HR10 Transit Update Available (v' + latestVer + ')';
    const body = 'New APK update available. Download the latest version from GitHub.';

    try {
      if (window.HR10_LIVE.isNativeApk() && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications) {
        await window.Capacitor.Plugins.LocalNotifications.schedule({
          notifications: [{
            id: 1012,
            title: title,
            body: body,
            schedule: { at: new Date(Date.now() + 800) }
          }]
        });
        try { localStorage.setItem(NOTIF_SENT_KEY, latestVer); } catch (e) {}
        return;
      }
      if (typeof window.Notification !== 'undefined' && window.Notification.permission === 'granted') {
        new window.Notification(title, { body: body, icon: './assets/app-icon.png' });
        try { localStorage.setItem(NOTIF_SENT_KEY, latestVer); } catch (e) {}
      }
    } catch (e) {}
  }

  function showUpdateModal(currentVer, latestVer, downloadUrl, releaseNotes, forceUpdate) {
    if (document.getElementById('hr10UpdateBackdrop')) return;

    const backdrop = document.createElement('div');
    backdrop.id = 'hr10UpdateBackdrop';
    backdrop.className = 'perm-modal-backdrop';

    const card = document.createElement('div');
    card.className = 'perm-modal-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'hr10UpdateTitle');

    const safeNotes = escapeHtml(releaseNotes || 'A new APK version is available with improvements and bug fixes.');
    const laterBtnHtml = forceUpdate
      ? ''
      : '<button type="button" class="perm-btn-secondary" id="hr10UpdateLater">Later</button>';

    card.innerHTML =
      '<div class="perm-modal-icon">' + ICONS.download + '</div>' +
      '<div class="perm-modal-title" id="hr10UpdateTitle">App Update Available (v' + escapeHtml(latestVer) + ')</div>' +
      '<div class="perm-modal-desc">' +
        'You are on <strong>v' + escapeHtml(currentVer) + '</strong>. ' + safeNotes +
      '</div>' +
      '<div class="perm-modal-actions">' +
        laterBtnHtml +
        '<a href="' + escapeHtml(downloadUrl) + '" target="_blank" rel="noopener noreferrer" class="perm-btn-primary" id="hr10UpdateDownload" style="text-align:center; text-decoration:none;">Download from GitHub</a>' +
      '</div>';

    backdrop.appendChild(card);
    document.body.appendChild(backdrop);
    requestAnimationFrame(function () { backdrop.classList.add('open'); });

    function closeModal() {
      backdrop.classList.remove('open');
      setTimeout(function () { backdrop.remove(); }, 220);
    }

    const laterBtn = document.getElementById('hr10UpdateLater');
    if (laterBtn) {
      laterBtn.addEventListener('click', function () {
        try { sessionStorage.setItem('hr10_update_dismissed_ver', latestVer); } catch (e) {}
        closeModal();
      });
    }
    if (!forceUpdate) {
      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) {
          try { sessionStorage.setItem('hr10_update_dismissed_ver', latestVer); } catch (e) {}
          closeModal();
        }
      });
    }
  }

  async function checkForAppUpdate(config, opts) {
    const manual = Boolean(opts && opts.manual);
    if (!config || !window.HR10_LIVE || typeof window.HR10_LIVE.fetchWithTimeout !== 'function') return false;
    const proxyUrl = (config.firebase && config.firebase.proxyURL)
      ? config.firebase.proxyURL.replace(/\/+$/, '')
      : '';
    if (!proxyUrl) return false;

    const currentVer = String(config.app_version || '1.5.0').split('-')[0];

    try {
      const res = await window.HR10_LIVE.fetchWithTimeout(proxyUrl + '/api/version', { cache: 'no-store' }, 4500);
      if (!res.ok) {
        if (manual) showToast('Could not reach update server');
        return false;
      }
      const data = await res.json();
      if (!data || !data.latestVersion) return false;

      const latestVer = String(data.latestVersion).trim();
      if (!isNewerVersion(currentVer, latestVer)) {
        if (manual) showToast('You are on the latest version (v' + currentVer + ')');
        return false;
      }

      const downloadUrl = isSafeGithubUrl(data.downloadUrl)
        ? data.downloadUrl
        : 'https://github.com/hrlivetracking-cyber/hr10-bus-tracker/releases/latest';

      sendUpdateNotification(latestVer);

      let dismissedVer = '';
      try { dismissedVer = sessionStorage.getItem('hr10_update_dismissed_ver') || ''; } catch (e) {}
      if (!manual && !data.forceUpdate && dismissedVer === latestVer) return true;

      setTimeout(function () {
        showUpdateModal(currentVer, latestVer, downloadUrl, data.releaseNotes, Boolean(data.forceUpdate));
      }, manual ? 100 : 900);
      return true;
    } catch (e) {
      if (manual) showToast('Offline - Could not check updates');
      return false;
    }
  }


  /* 1-Tap Bus Auto-Detect Nudge Slide-Up Card (Zero-Emoji) */
  function showBusNudgeCard(matchInfo, onShareNow) {
    if (document.getElementById('hr10NudgeCard')) return;
    const stopTxt = (matchInfo && matchInfo.nearestStop) ? matchInfo.nearestStop : 'HR10 Road';
    const card = document.createElement('section');
    card.id = 'hr10NudgeCard';
    card.className = 'nudge-slide-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Share live HR10 bus location');
    card.innerHTML =
      '<div class="nudge-head">' +
        '<div class="nudge-icon">' + ICONS.radio + '</div>' +
        '<div style="min-width:0; flex:1;">' +
          '<div class="nudge-title">Looks like you are on an HR10 bus</div>' +
          '<div class="nudge-sub">Near ' + escapeHtml(stopTxt) + ' • Share anonymously in 1 tap. Auto-stops when you get off.</div>' +
        '</div>' +
      '</div>' +
      '<label class="nudge-optin-row">' +
        '<input type="checkbox" id="hr10DailyAutoChk" />' +
        '<span>Auto-share next time (Daily Commuter)</span>' +
      '</label>' +
      '<div class="perm-modal-actions">' +
        '<button type="button" class="perm-btn-secondary" id="hr10NudgeDismiss">Not now</button>' +
        '<button type="button" class="perm-btn-primary" id="hr10NudgeShare">Share Live</button>' +
      '</div>';

    document.body.appendChild(card);
    requestAnimationFrame(function () { card.classList.add('open'); });

    function closeNudge() {
      card.classList.remove('open');
      setTimeout(function () { card.remove(); }, 240);
    }

    document.getElementById('hr10NudgeDismiss').addEventListener('click', function () {
      try { sessionStorage.setItem('hr10_nudge_dismissed_ts_v1', String(Date.now())); } catch (e) {}
      closeNudge();
    });

    document.getElementById('hr10NudgeShare').addEventListener('click', function () {
      const chk = document.getElementById('hr10DailyAutoChk');
      if (chk && chk.checked && window.HR10_LIVE && window.HR10_LIVE.setDailyCommuterAutoEnabled) {
        window.HR10_LIVE.setDailyCommuterAutoEnabled(true);
      }
      closeNudge();
      if (typeof onShareNow === 'function') onShareNow(matchInfo);
    });
  }


  /* Native Haptics with Silent Web Fallback */
  function haptic(type) {
    try {
      const cap = window.Capacitor;
      if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return;
      const Haptics = cap.Plugins && cap.Plugins.Haptics;
      if (!Haptics) return;
      if (type === 'success' || type === 'warning' || type === 'error') {
        if (typeof Haptics.notification === 'function') {
          Haptics.notification({ type: type.toUpperCase() });
        }
        return;
      }
      const style = type === 'medium' ? 'MEDIUM' : (type === 'heavy' ? 'HEAVY' : 'LIGHT');
      if (typeof Haptics.impact === 'function') {
        Haptics.impact({ style: style });
      }
    } catch (e) {}
  }

  /* Native Status Bar & Smooth Splash Screen Fade-Out */
  function initNativeShell() {
    try {
      const cap = window.Capacitor;
      if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return;
      const StatusBar = cap.Plugins && cap.Plugins.StatusBar;
      if (StatusBar) {
        if (typeof StatusBar.setStyle === 'function') StatusBar.setStyle({ style: 'LIGHT' });
        if (typeof StatusBar.setBackgroundColor === 'function') StatusBar.setBackgroundColor({ color: '#F6F8FB' });
      }
      const SplashScreen = cap.Plugins && cap.Plugins.SplashScreen;
      if (SplashScreen && typeof SplashScreen.hide === 'function') {
        setTimeout(function () {
          try { SplashScreen.hide({ fadeOutDuration: 280 }); } catch (e) {}
        }, 120);
      }
    } catch (e) {}
  }

  /* Offline Mode Pill Monitor */
  let offlinePillEl = null;
  function updateOfflineBanner() {
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (!offlinePillEl && isOffline) {
      offlinePillEl = document.createElement('div');
      offlinePillEl.className = 'offline-mode-pill';
      offlinePillEl.innerHTML = '<span class="offline-dot"></span><span>Offline Mode - Showing saved schedule</span>';
      document.body.appendChild(offlinePillEl);
    }
    if (offlinePillEl) {
      offlinePillEl.classList.toggle('show', isOffline);
    }
  }

  function initLifecycleAndHaptics() {
    initNativeShell();
    applyTheme();
    document.querySelectorAll('.disclaimer-close-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        try { localStorage.setItem('hr10_disclaimer_dismissed_v1', '1'); } catch (e) {}
        document.documentElement.classList.add('disclaimer-hidden');
      });
    });
    updateOfflineBanner();
    window.addEventListener('online', function () {
      updateOfflineBanner();
      showToast('Back online - Syncing live data');
    });
    window.addEventListener('offline', updateOfflineBanner);

    // Pause CSS animations when app goes to background
    document.addEventListener('visibilitychange', function () {
      document.body.classList.toggle('app-hidden', document.visibilityState === 'hidden');
    });

    // Lightweight delegated haptic feedback on interactive controls
    document.addEventListener('click', function (e) {
      const target = e.target && e.target.closest
        ? e.target.closest('button, .toggle-switch, .seg-btn, .mini-dir-btn, .hero-time-row, .icon-btn, .tool-fab, .map-bell-btn')
        : null;
      if (!target) return;
      if (target.classList.contains('toggle-switch')) haptic('medium');
      else haptic('light');
    }, { passive: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initLifecycleAndHaptics);
  } else {
    initLifecycleAndHaptics();
  }

  return {
    ICONS,
    haptic,
    initAndroidBackButton,
    checkForAppUpdate,
    showBusNudgeCard,
    shareText,
    applyTheme,
    maybeShowOnboardingGuide,
    maybePromptNotificationsOnStart,
    showLocationSettingsPrompt,
    MAP_STYLES,
    getLang,
    t,
    formatStopName,
    escapeHtml,
    renderBrandAsset,
    ensureMapLibreLoaded,
    showToast,
    showNotInBusBanner,
    getGoogleMapsPinUrl,
    getGoogleMapsDirUrl,
    createBusOrbElement,
    attachBellMiniSheet,
    createVerifiedRoadMap
  };
})();
