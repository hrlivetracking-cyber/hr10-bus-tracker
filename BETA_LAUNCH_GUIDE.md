# HR10 Transit — Final Beta Launch Checklist

Your Cloudflare Worker API (`https://hr10-api.hrlivetracking.workers.dev`) is already pre-configured in `data/route-config.js`, `data/route-config.json`, and `js/liveService.js`, and no raw database URLs or backend secrets are included in this repository.

## 1. Disconnect Git from `hr10-api` Worker
- Open Cloudflare Dashboard -> **Workers & Pages** -> `hr10-api` -> **Settings** -> **Build** and disconnect Git so future pushes never overwrite your live API Worker code.

## 2. Push to GitHub (`hr10-bus-tracker`)
- Upload all files from this folder directly to the root of your GitHub repository (`main` branch).

## 3. Host Web App on Cloudflare Pages
- Cloudflare Dashboard -> **Workers & Pages** -> **Create** -> **Pages** -> **Connect to Git** -> select `hr10-bus-tracker`.
- Build command: *(leave empty)* | Build output directory: `/` -> **Save and Deploy**.

## 4. Build Beta Android APK
- *(Optional auto-updating Beta APK)*: Add your new `.pages.dev` URL inside `capacitor.config.json` under `"server": { "url": "https://<your-site>.pages.dev", "androidScheme": "https" }` and commit.
- Open GitHub **Actions** -> **Build HR10 Beta Android APK** -> **Run workflow**.
- Download `HR10-Transit-Beta-APK` from Artifacts (~3-4 minutes), scan on VirusTotal, and publish under GitHub **Releases (`v1.0-beta`)**.

## 5. Lock Firebase RTDB Rules
- Paste `firebase_rules_proxy_locked.json` (`".read": false, ".write": false`) in Firebase Console -> Realtime Database -> Rules -> **Publish**, then verify `https://hr10-api.hrlivetracking.workers.dev/api/state` still returns JSON.
