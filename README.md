# HR10 Transit — Beta v1.0 (Cloudflare + Capacitor APK Ready)

Unofficial, zero-login, open-source community bus tracker for Sonipat ↔ Khanpur Kalan (HR10).

## What's Inside Beta v1.0
- **Frontend PWA**: Minimalist Google-clean UI, exact 196-point verified main-road vector (`34 km`), 40 daily verified departures, multi-bus soft amber possibility zones, live green bus orb, and smart 3-zone Bell quick-update sheet.
- **Cloudflare Worker (`worker/cloudflare-worker.js`)**: Complete `/api/health`, `/api/state` (15s Edge Cache), `/api/live`, and `/api/alert` proxy with IP rate-limiting & corridor validation.
- **Security-Hardened**: Full XSS escaping, strict CSP headers (`*.workers.dev` & `*.pages.dev` enabled), `.gitignore`, and locked Firebase rules (`firebase_rules_proxy_locked.json`).
- **Auto-Build Android APK (`.github/workflows/build-apk.yml`)**: Capacitor 6 setup with GPS permissions & automatic Android launcher icon generation from `assets/app-icon.png`.

Read `BETA_LAUNCH_GUIDE.md` for step-by-step phone-friendly launch instructions.
