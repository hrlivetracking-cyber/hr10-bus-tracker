# HR10 Transit (Beta v1.5.0 - Native Background GPS Ready)

Unofficial, open-source, zero-login community bus timetable and live corridor tracker for daily commuters between **Sonipat** and **Khanpur Kalan** (HR10 Purkhas corridor, Haryana).

## Highlights
- **Trust-First Permissions:** Requests Notification permission on first open; requests Location only when opening the Map, posting a route alert, or turning on Live Bus Sharing.
- **Native Background GPS Sharing (APK):** Uses `@capacitor-community/background-geolocation` + Android Foreground Service Notification so live bus updates keep working even with the screen locked.
- **Verified 34 km Main-Road Corridor & 40 Daily Departures:** MapLibre GL JS with strict road snapping and schedule-based amber possibility zones.
- **Cloudflare Worker Proxy:** All live GPS and community alerts route through `https://hr10-api.hrlivetracking.workers.dev` with 15-second edge caching and rate-limiting.

## Disclaimer
Independent community utility — not affiliated with Haryana Roadways or any government authority.
