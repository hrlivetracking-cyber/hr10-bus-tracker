# HR10 Transit - Beta v1.5.0 APK Launch Guide

## What's Upgraded in Beta v1.5.0
- **Trust-First Progressive Permissions:**
  1. **App Open (Home):** Asks ONLY for **Notification** permission via a clean prompt (zero location popups on startup).
  2. **Map Screen:** Requests foreground **Location** permission only when the user opens the Map or taps My Location.
  3. **Live Bus Sharing ("Inside this bus?"):** Activates native Android **Background Geolocation Foreground Service** (`@capacitor-community/background-geolocation`) with a persistent notification bar so GPS keeps sharing smoothly even when the screen is locked or the app is minimized.
- **Auto-Stop Safety:** Automatically stops background GPS and clears the notification when the user leaves the HR10 main road, toggles off, or completes the trip (75-min max safety cap).
- **Cloudflare Proxy Pre-Configured:** All API traffic goes exclusively through `https://hr10-api.hrlivetracking.workers.dev`.

## Steps to Build Your Upgraded APK
1. Upload/replace the files from this folder into your GitHub repository (`hr10-bus-tracker`, `main` branch).
2. Open GitHub **Actions** -> **Build HR10 Beta Android APK** -> **Run workflow**.
3. Wait ~3-4 minutes for the green check and download **`HR10-Transit-Beta-v1.5.0-APK`** from Artifacts.
4. Install on your Android phone and verify:
   - First open asks ONLY for Notification permission (no location prompt).
   - Opening Map asks for Location permission and shows your blue dot.
   - Turning ON "Inside this bus?" on the HR10 road shows the persistent foreground notification and keeps updating `/api/state` even with the screen locked.

## Optional: Auto-Updating Web Shell Inside APK
Once your Cloudflare Pages site (`https://<your-site>.pages.dev`) is live, if you want future UI changes to update inside installed APKs automatically without reinstalling, add `"url": "https://<your-site>.pages.dev"` inside `"server"` in `capacitor.config.json` before running the workflow.
