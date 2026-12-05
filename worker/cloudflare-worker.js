/**
 * HR10 Transit - Cloudflare Worker Security Proxy & 15s Edge Cache (v1.0.2-beta)
 *
 * Required Cloudflare Worker Variables & Secrets (Settings -> Variables and Secrets):
 *   FIREBASE_DB_URL      = https://<your-project>-default-rtdb.firebaseio.com
 *   FIREBASE_AUTH_SECRET = (Database Secret from Firebase Project Settings)
 *   ALLOWED_ORIGIN       = *
 */

const ALLOWED_DIRS = new Set(["sonipat_to_khanpur", "khanpur_to_sonipat"]);
const ALLOWED_MSGS = new Set([
  "Bus start ho gayi",
  "Bus abhi khadi hai",
  "Bus late hai",
  "Bus ruki hui hai",
  "Bus chal padi"
]);

const STATE_CACHE_SECONDS = 15;
const LIVE_COOLDOWN_MS = 12000;
const ALERT_COOLDOWN_MS = 15000;

const ipCooldowns = new Map();

function checkRateLimit(ip, bucket, cooldownMs) {
  const key = `${bucket}:${ip || "unknown"}`;
  const now = Date.now();
  const last = ipCooldowns.get(key) || 0;
  if (now - last < cooldownMs) {
    return { allowed: false, retryAfterSec: Math.ceil((cooldownMs - (now - last)) / 1000) };
  }
  ipCooldowns.set(key, now);
  if (ipCooldowns.size > 2000) {
    for (const [k, ts] of ipCooldowns.entries()) {
      if (now - ts > 60000) ipCooldowns.delete(k);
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
      const latestVersion = String(env.LATEST_APP_VERSION || "1.3.0").trim();
      const downloadUrl = String(
        env.APK_DOWNLOAD_URL || "https://github.com/YOUR_GITHUB_USERNAME/hr10-bus-tracker/releases/latest"
      ).trim();
      const releaseNotes = String(
        env.UPDATE_NOTES || "New HR10 Transit APK update is available on GitHub with improvements and fixes."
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
        version: "1.0.2-beta",
        configured: Boolean(dbBase),
        hasSecret: Boolean(authSecret),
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
        const shortUrl = String(
          env.APK_DOWNLOAD_URL || "github.com/YOUR_GITHUB_USERNAME/hr10-bus-tracker/releases"
        ).replace(/^https?:\/\//i, "").slice(0, 72);
        const latestVer = String(env.LATEST_APP_VERSION || "1.3.0").trim();
        // Fresh timestamp on every poll so old APK bell stays glowing & pinned at top repeatedly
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
          fetch(buildFirebaseUrl(dbBase, "/alerts/hr10.json", authSecret, "orderBy=%22%24key%22&limitToLast=8"))
        ]);

        if (!liveRes.ok || !alertRes.ok) {
          return new Response(JSON.stringify({
            error: "Database authorization or read failed",
            liveStatus: liveRes.status,
            alertStatus: alertRes.status
          }), { status: 502, headers });
        }

        const [live, alerts] = await Promise.all([safeJson(liveRes), safeJson(alertRes)]);
        const bodyStr = JSON.stringify({ live, alerts, cachedAt: Date.now() });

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
      const limit = checkRateLimit(clientIp, "live", LIVE_COOLDOWN_MS);
      if (!limit.allowed) {
        return new Response(JSON.stringify({
          error: "Rate limited",
          retryAfterSec: limit.retryAfterSec
        }), { status: 429, headers });
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400, headers });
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

      const sid = cleanId(body.sid, 20);
      if (!/^t_[a-z0-9]{6,16}$/.test(sid)) {
        return new Response(JSON.stringify({ error: "Invalid session id" }), { status: 400, headers });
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
        const putRes = await fetch(buildFirebaseUrl(dbBase, `/live/hr10/${dir}.json`, authSecret), {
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
      const limit = checkRateLimit(clientIp, "alert", ALERT_COOLDOWN_MS);
      if (!limit.allowed) {
        return new Response(JSON.stringify({
          error: "Rate limited",
          retryAfterSec: limit.retryAfterSec
        }), { status: 429, headers });
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400, headers });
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
