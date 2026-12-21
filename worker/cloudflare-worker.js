/**
 * HR10 Transit - Cloudflare Worker Security Proxy, Multi-Bus Live & 15s Edge Cache (v1.5.0-beta)
 *
 * Required Cloudflare Worker Variables & Secrets (Settings -> Variables and Secrets):
 *   FIREBASE_DB_URL      = https://<your-project>-default-rtdb.firebaseio.com
 *   FIREBASE_AUTH_SECRET = (Database Secret from Firebase Project Settings)
 *   ALLOWED_ORIGIN       = *
 *   SCHEDULE_JSON_URL    = https://raw.githubusercontent.com/hrlivetracking-cyber/hr10-bus-tracker/main/data/schedule.json
 */

const ALLOWED_DIRS = new Set(["sonipat_to_khanpur", "khanpur_to_sonipat"]);
const ALLOWED_MSGS = new Set([
  "Bus start ho gayi",
  "Bus abhi khadi hai",
  "Bus late hai",
  "Bus ruki hui hai",
  "Bus chal padi",
  "Seat available",
  "Bus full / Standing",
  "Bus cancelled"
]);

const STATE_CACHE_SECONDS = 15;
const LIVE_COOLDOWN_MS = 12000;
const ALERT_COOLDOWN_MS = 15000;
const LIVE_EXPIRE_MS = 10 * 60 * 1000;
const ALERT_PRUNE_MS = 3 * 60 * 60 * 1000;
const DEFAULT_APK_URL = "https://github.com/hrlivetracking-cyber/hr10-bus-tracker/releases/latest";

const rateCooldowns = new Map();

function checkRateLimit(ip, sid, bucket, cooldownMs) {
  // Combine IP + session ID so multiple commuters sharing a mobile CGNAT IP do not block each other
  const key = `${bucket}:${ip || "unknown"}:${sid || "anon"}`;
  const now = Date.now();
  const last = rateCooldowns.get(key) || 0;
  if (now - last < cooldownMs) {
    return { allowed: false, retryAfterSec: Math.ceil((cooldownMs - (now - last)) / 1000) };
  }
  rateCooldowns.set(key, now);
  if (rateCooldowns.size > 2500) {
    for (const [k, ts] of rateCooldowns.entries()) {
      if (now - ts > 60000) rateCooldowns.delete(k);
    }
  }
  return { allowed: true };
}

function corsHeaders(request, env) {
  const reqOrigin = request.headers.get("Origin") || "*";
  const configured = String(env.ALLOWED_ORIGIN || "*").trim();
  let allowOrigin = "*";
  if (configured !== "*") {
    const allowedList = configured.split(",").map(s => s.trim()).filter(Boolean);
    allowedList.push("https://localhost", "http://localhost");
    allowOrigin = allowedList.includes(reqOrigin) ? reqOrigin : (allowedList[0] || "*");
  }
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json"
  };
}

function normalizeDbBase(raw) {
  let s = String(raw || "").trim().replace(/^["']+|["']+$/g, "").replace(/\/+$/, "");
  if (!s) return "";
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  try {
    const parsed = new URL(s);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === "https:" &&
      (host.endsWith(".firebaseio.com") || host.endsWith(".firebasedatabase.app"))
    ) {
      return `https://${host}`;
    }
  } catch {}
  return "";
}

function cleanText(val, maxLen) {
  return String(val || "").replace(/[<>]/g, "").trim().slice(0, maxLen);
}

function cleanId(val, maxLen) {
  return String(val || "").replace(/[^a-z0-9_]/g, "").slice(0, maxLen);
}

function isValidCoord(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= 28.92 && lat <= 29.25 && lng >= 76.70 && lng <= 77.12;
}

function buildFirebaseUrl(dbBase, path, authSecret, extraQuery) {
  const params = [];
  if (extraQuery) params.push(extraQuery);
  if (authSecret) params.push(`auth=${encodeURIComponent(authSecret)}`);
  return `${dbBase}${path}${params.length ? "?" + params.join("&") : ""}`;
}

async function safeJson(res) {
  const text = await res.text();
  if (!text || text === "null") return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    throw new Error("invalid_json");
  }
}

// Normalize multi-bus live structure ({ [dir]: { [sid]: payload } }) while keeping legacy flat records readable
function filterAndCollectExpiredLive(rawLive, now) {
  const active = { sonipat_to_khanpur: {}, khanpur_to_sonipat: {} };
  const expiredPaths = [];

  if (!rawLive || typeof rawLive !== "object") {
    return { active, expiredPaths };
  }

  for (const dir of ALLOWED_DIRS) {
    const bucket = rawLive[dir];
    if (!bucket || typeof bucket !== "object") continue;

    // Legacy single-bus object directly under /live/hr10/{dir}
    if (typeof bucket.ts === "number" && typeof bucket.lat === "number") {
      if (now - bucket.ts <= LIVE_EXPIRE_MS && now - bucket.ts >= -15000) {
        const sid = cleanId(bucket.sid || "legacy_01", 20) || "legacy_01";
        active[dir][sid] = bucket;
      }
      continue;
    }

    // Multi-bus map: /live/hr10/{dir}/{sid}
    for (const [sidKey, entry] of Object.entries(bucket)) {
      if (!entry || typeof entry !== "object" || typeof entry.ts !== "number") {
        expiredPaths.push(`/live/hr10/${dir}/${sidKey}.json`);
        continue;
      }
      if (now - entry.ts > LIVE_EXPIRE_MS || now - entry.ts < -15000) {
        expiredPaths.push(`/live/hr10/${dir}/${sidKey}.json`);
      } else {
        active[dir][sidKey] = entry;
      }
    }
  }

  return { active, expiredPaths };
}

async function pruneExpiredFirebaseNodes(dbBase, authSecret, expiredPaths, rawAlerts, now) {
  const deletes = expiredPaths.slice(0, 10);

  // Also prune expired alerts (>3h old) from the fetched batch so Firebase never bloats
  if (rawAlerts && typeof rawAlerts === "object") {
    for (const [alertKey, alertVal] of Object.entries(rawAlerts)) {
      if (!alertVal || typeof alertVal.ts !== "number" || now - alertVal.ts > ALERT_PRUNE_MS) {
        deletes.push(`/alerts/hr10/${alertKey}.json`);
      }
    }
  }

  if (!deletes.length) return;
  await Promise.allSettled(
    deletes.slice(0, 12).map(path =>
      fetch(buildFirebaseUrl(dbBase, path, authSecret), { method: "DELETE" })
    )
  );
}

export default {
  async fetch(request, env, ctx) {
    const headers = corsHeaders(request, env);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    const url = new URL(request.url);
    const dbBase = normalizeDbBase(env.FIREBASE_DB_URL);
    const authSecret = String(env.FIREBASE_AUTH_SECRET || "").trim().replace(/^["']+|["']+$/g, "");
    const clientIp = request.headers.get("CF-Connecting-IP") || "anon";

    if (request.method === "GET" && url.pathname === "/api/version") {
      const latestVersion = String(env.LATEST_APP_VERSION || "1.5.0").trim();
      const downloadUrl = String(env.APK_DOWNLOAD_URL || DEFAULT_APK_URL).trim();
      const releaseNotes = String(
        env.UPDATE_NOTES || "HR10 Transit v1.5 Beta: Dark mode, Apple-style onboarding guide, village timetable search, 1-tap ETA share, and multi-route GPS fixes."
      ).trim();
      const forceUpdate = String(env.FORCE_UPDATE || "false").toLowerCase() === "true";

      return new Response(JSON.stringify({
        ok: true,
        latestVersion,
        downloadUrl,
        releaseNotes,
        forceUpdate,
        ts: Date.now()
      }), {
        status: 200,
        headers: Object.assign({}, headers, {
          "Cache-Control": "public, max-age=300"
        })
      });
    }

    if (request.method === "GET" && url.pathname === "/api/schedule") {
      const scheduleUrl = String(env.SCHEDULE_JSON_URL || "").trim();
      if (!scheduleUrl) {
        return new Response(JSON.stringify({ ok: true, unchanged: true }), {
          status: 200,
          headers: Object.assign({}, headers, { "Cache-Control": "public, max-age=300" })
        });
      }
      const schedCacheKey = new Request(`${url.origin}/api/schedule`, { method: "GET" });
      try {
        const cached = await caches.default.match(schedCacheKey);
        if (cached) {
          const res = new Response(cached.body, cached);
          Object.entries(headers).forEach(([k, v]) => res.headers.set(k, v));
          res.headers.set("X-HR10-Cache", "HIT");
          return res;
        }
      } catch {}

      try {
        const upstream = await fetch(scheduleUrl, { headers: { "Accept": "application/json" } });
        if (!upstream.ok) {
          return new Response(JSON.stringify({ ok: false, error: "Schedule upstream failed" }), {
            status: 502,
            headers
          });
        }
        const data = await safeJson(upstream);
        const out = new Response(JSON.stringify(data), {
          status: 200,
          headers: Object.assign({}, headers, {
            "Cache-Control": "public, max-age=600",
            "X-HR10-Cache": "MISS"
          })
        });
        try {
          if (ctx && typeof ctx.waitUntil === "function") {
            ctx.waitUntil(caches.default.put(schedCacheKey, out.clone()));
          }
        } catch {}
        return out;
      } catch {
        return new Response(JSON.stringify({ ok: false, error: "Schedule fetch error" }), {
          status: 502,
          headers
        });
      }
    }

    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/api/health")) {
      return new Response(JSON.stringify({
        ok: true,
        service: "hr10-transit-worker",
        version: "1.5.0-beta",
        configured: Boolean(dbBase),
        hasSecret: Boolean(authSecret),
        hasScheduleUrl: Boolean(String(env.SCHEDULE_JSON_URL || "").trim()),
        ts: Date.now()
      }), { status: 200, headers });
    }

    if (!dbBase) {
      return new Response(JSON.stringify({
        error: "Invalid FIREBASE_DB_URL configuration"
      }), { status: 500, headers });
    }

    const stateCacheKey = new Request(`${url.origin}/api/state`, { method: "GET" });

    function maybeInjectOldApkNotice(bodyStr, clientVer) {
      const notifyOld = String(env.OLD_APK_NOTICE_ENABLED || "true").toLowerCase() !== "false";
      if (clientVer || !notifyOld) return bodyStr;
      try {
        const parsed = JSON.parse(bodyStr);
        if (!parsed.alerts || typeof parsed.alerts !== "object") parsed.alerts = {};
        const shortUrl = String(env.APK_DOWNLOAD_URL || DEFAULT_APK_URL)
          .replace(/^https?:\/\//i, "")
          .slice(0, 72);
        const latestVer = String(env.LATEST_APP_VERSION || "1.5.0").trim();
        parsed.alerts.a_update_notice = {
          dir: "sonipat_to_khanpur",
          stop: "App Update v" + latestVer,
          stopId: "sonipat_bus_stand",
          msg: "New APK available! Download from GitHub",
          matchedBus: shortUrl,
          lat: 28.99643,
          lng: 77.02378,
          ts: Date.now()
        };
        return JSON.stringify(parsed);
      } catch {
        return bodyStr;
      }
    }

    if (request.method === "GET" && url.pathname === "/api/state") {
      const clientVer = cleanText(url.searchParams.get("v") || "", 20);
      try {
        const cached = await caches.default.match(stateCacheKey);
        if (cached) {
          const rawBody = await cached.text();
          const finalBody = maybeInjectOldApkNotice(rawBody, clientVer);
          return new Response(finalBody, {
            status: 200,
            headers: Object.assign({}, headers, { "X-HR10-Cache": "HIT" })
          });
        }
      } catch {}

      try {
        const [liveRes, alertRes] = await Promise.all([
          fetch(buildFirebaseUrl(dbBase, "/live/hr10.json", authSecret)),
          fetch(buildFirebaseUrl(dbBase, "/alerts/hr10.json", authSecret, "orderBy=%22%24key%22&limitToLast=12"))
        ]);

        if (!liveRes.ok || !alertRes.ok) {
          return new Response(JSON.stringify({
            error: "Database authorization or read failed",
            liveStatus: liveRes.status,
            alertStatus: alertRes.status
          }), { status: 502, headers });
        }

        const [rawLive, rawAlerts] = await Promise.all([safeJson(liveRes), safeJson(alertRes)]);
        const now = Date.now();
        const { active: cleanLive, expiredPaths } = filterAndCollectExpiredLive(rawLive, now);

        const freshAlerts = {};
        for (const [k, v] of Object.entries(rawAlerts)) {
          if (v && typeof v.ts === "number" && now - v.ts <= ALERT_PRUNE_MS && now - v.ts >= -15000) {
            freshAlerts[k] = v;
          }
        }

        const bodyStr = JSON.stringify({ live: cleanLive, alerts: freshAlerts, cachedAt: now });

        const response = new Response(bodyStr, {
          status: 200,
          headers: Object.assign({}, headers, {
            "Cache-Control": `public, max-age=${STATE_CACHE_SECONDS}`,
            "X-HR10-Cache": "MISS"
          })
        });

        try {
          if (ctx && typeof ctx.waitUntil === "function") {
            ctx.waitUntil(caches.default.put(stateCacheKey, response.clone()));
            ctx.waitUntil(pruneExpiredFirebaseNodes(dbBase, authSecret, expiredPaths, rawAlerts, now));
          }
        } catch {}

        if (!clientVer) {
          const legacyBody = maybeInjectOldApkNotice(bodyStr, clientVer);
          return new Response(legacyBody, {
            status: 200,
            headers: Object.assign({}, headers, { "X-HR10-Cache": "MISS" })
          });
        }
        return response;
      } catch {
        return new Response(JSON.stringify({
          error: "Upstream sync failed"
        }), { status: 502, headers });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/live") {
      let body;
      try {
        body = await request.json();
      } catch {
        return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400, headers });
      }

      const sid = cleanId(body.sid, 20);
      if (!/^t_[a-z0-9]{6,16}$/.test(sid)) {
        return new Response(JSON.stringify({ error: "Invalid session id" }), { status: 400, headers });
      }

      const limit = checkRateLimit(clientIp, sid, "live", LIVE_COOLDOWN_MS);
      if (!limit.allowed) {
        return new Response(JSON.stringify({
          error: "Rate limited",
          retryAfterSec: limit.retryAfterSec
        }), { status: 429, headers });
      }

      const dir = body.dir || body.directionId;
      if (!ALLOWED_DIRS.has(dir)) {
        return new Response(JSON.stringify({ error: "Invalid direction" }), { status: 400, headers });
      }

      const lat = Number(body.lat);
      const lng = Number(body.lng);
      if (!isValidCoord(lat, lng)) {
        return new Response(JSON.stringify({ error: "Outside HR10 corridor" }), { status: 403, headers });
      }

      const payload = {
        sid,
        stop: cleanText(body.stop || "HR10 Road", 45),
        stopId: cleanId(body.stopId || "", 30),
        msg: cleanText(body.msg || "Live bus on HR10", 80),
        lat: Number(lat.toFixed(5)),
        lng: Number(lng.toFixed(5)),
        km: Number.isFinite(Number(body.km)) ? Number(Math.max(0, Math.min(45, Number(body.km))).toFixed(1)) : 0,
        speed_kmh: Number.isFinite(Number(body.speed_kmh)) ? Math.max(0, Math.min(100, Math.round(Number(body.speed_kmh)))) : 0,
        ts: Date.now(),
        flags: 0
      };

      try {
        // Store per-session under /live/hr10/{dir}/{sid} so multiple buses in the same direction never overwrite each other
        const putRes = await fetch(buildFirebaseUrl(dbBase, `/live/hr10/${dir}/${sid}.json`, authSecret), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });

        try {
          if (putRes.ok && ctx && typeof ctx.waitUntil === "function") {
            ctx.waitUntil(caches.default.delete(stateCacheKey));
          }
        } catch {}

        return new Response(JSON.stringify({ ok: putRes.ok, data: payload }), {
          status: putRes.ok ? 200 : 502,
          headers
        });
      } catch {
        return new Response(JSON.stringify({ error: "Live sync failed" }), { status: 502, headers });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/alert") {
      let body;
      try {
        body = await request.json();
      } catch {
        return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400, headers });
      }

      const sid = cleanId(body.sid || "", 20);
      const limit = checkRateLimit(clientIp, sid || "alert", "alert", ALERT_COOLDOWN_MS);
      if (!limit.allowed) {
        return new Response(JSON.stringify({
          error: "Rate limited",
          retryAfterSec: limit.retryAfterSec
        }), { status: 429, headers });
      }

      if (!ALLOWED_DIRS.has(body.dir) || !ALLOWED_MSGS.has(body.msg)) {
        return new Response(JSON.stringify({ error: "Invalid direction or message" }), { status: 400, headers });
      }

      const lat = Number(body.lat);
      const lng = Number(body.lng);
      if (!isValidCoord(lat, lng)) {
        return new Response(JSON.stringify({ error: "Outside HR10 corridor" }), { status: 403, headers });
      }

      const now = Date.now();
      const rand4 = Math.random().toString(36).slice(2, 6).replace(/[^a-z0-9]/g, "0").padEnd(4, "0");
      const key = `a_${now}_${rand4}`;
      const payload = {
        dir: body.dir,
        stop: cleanText(body.stop || "HR10 Road", 45),
        stopId: cleanId(body.stopId || "", 30),
        msg: body.msg,
        matchedBus: cleanText(body.matchedBus || "Scheduled HR10 Bus", 75),
        lat: Number(lat.toFixed(5)),
        lng: Number(lng.toFixed(5)),
        ts: now
      };

      try {
        const putRes = await fetch(buildFirebaseUrl(dbBase, `/alerts/hr10/${key}.json`, authSecret), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });

        try {
          if (putRes.ok && ctx && typeof ctx.waitUntil === "function") {
            ctx.waitUntil(caches.default.delete(stateCacheKey));
          }
        } catch {}

        return new Response(JSON.stringify({ ok: putRes.ok, data: payload }), {
          status: putRes.ok ? 200 : 502,
          headers
        });
      } catch {
        return new Response(JSON.stringify({ error: "Alert sync failed" }), { status: 502, headers });
      }
    }

    return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers });
  }
};
