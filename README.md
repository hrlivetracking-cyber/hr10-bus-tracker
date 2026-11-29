# HR10 Transit (Beta v1.0)

Unofficial, open-source, zero-login community bus timetable and live corridor tracker for daily commuters between **Sonipat** and **Khanpur Kalan** (HR10 Purkhas corridor, Haryana).

## Key Features
- **Verified 34 km Main-Road Alignment:** 196-point road polyline rendered on MapLibre GL JS with strict road-corridor snapping.
- **Complete 40-Bus Daily Schedule:** 20 departures Sonipat to Khanpur + 20 departures Khanpur to Sonipat (via Purkhas, Sekhpura, and Bajana-Purkhas).
- **Live Community GPS & Multi-Bus Possibility Zones:** Real-time passenger location sharing with automatic main-road & direction verification, plus schedule-based glowing amber zones when no live GPS is active.
- **Privacy & Security First:** Zero accounts, zero phone numbers, zero tracking cookies, XSS-hardened UI with CSP headers, and all API traffic routed through a Cloudflare Worker edge-cache proxy (`https://hr10-api.hrlivetracking.workers.dev`).
- **Android APK Build Pipeline:** Automated Capacitor 6 Android APK workflow via GitHub Actions.

## Disclaimer
This is an independent community project and is **not affiliated with Haryana Roadways** or any government body.
