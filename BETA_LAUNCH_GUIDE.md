# HR10 Transit — Beta v1.0 Launch Guide (Phone-Friendly, ₹0 Budget)

Follow these 4 steps in exact order to launch with Cloudflare + GitHub + Android APK:

## Step 1: Deploy Cloudflare Worker (Security Wall + 15s Edge Cache)
1. Login to `dash.cloudflare.com` -> **Workers & Pages** -> **Create** -> **Create Worker**.
2. Name it `hr10-api` and tap **Deploy**.
3. Tap **Edit Code**, delete the default code, paste everything from `worker/cloudflare-worker.js`, and tap **Deploy**.
4. Go to Worker **Settings -> Variables and Secrets** and add:
   - `FIREBASE_DB_URL` = `https://hr-bus-live-tracking-app-default-rtdb.firebaseio.com`
   - `FIREBASE_AUTH_SECRET` = *(From Firebase Console -> Project Settings -> Service accounts -> Database secrets -> Show & copy)*
   - `ALLOWED_ORIGIN` = `*` *(Later you can set your exact Cloudflare Pages URL)*
5. Test your Worker by opening `https://hr10-api.<your-subdomain>.workers.dev/api/health` in browser. It should show `"ok": true, "configured": true`.

## Step 2: Lock Firebase Database (Maximum Security)
1. Once Step 1 works, open Firebase Console -> **Realtime Database -> Rules**.
2. Paste `firebase_rules_proxy_locked.json` (`".read": false, ".write": false`) and tap **Publish**.
3. Now nobody can access Firebase directly — all traffic MUST pass through your Cloudflare Worker (with 15s caching + IP rate limits + coordinate validation).

## Step 3: Connect Worker URL & Host on Cloudflare Pages
1. Open `data/route-config.js` (and `data/route-config.json`), find `"proxyURL": ""` and put your Worker URL:
   `"proxyURL": "https://hr10-api.<your-subdomain>.workers.dev"`
2. Upload all files (except `backend/`) to a **Public GitHub Repository** (e.g., `hr10-bus-tracker`).
3. In Cloudflare Dashboard -> **Workers & Pages -> Create -> Pages -> Connect to Git**, pick your repo, leave Build Command blank, Output directory `/` (root), and tap **Save and Deploy**.
4. Your fast HTTPS web app is now live at `https://hr10-transit.pages.dev`! Every future GitHub commit auto-updates it in ~30 seconds.

## Step 4: Build Beta Android APK via GitHub Actions (No PC Needed)
1. In your GitHub repo, open the **Actions** tab -> **Build HR10 Beta Android APK** -> **Run workflow**.
2. Wait ~3–4 minutes for the green tick, then download **HR10-Transit-Beta-APK** from **Artifacts**.
3. Scan the APK on `virustotal.com`, upload it to GitHub **Releases (`v1.0-beta`)**, and share both the Web link and Release APK link in your HR10 group!

### Pro Tip for Super-Fast Beta Updates (No APK Reinstall!)
If you want your Beta APK users to receive instant UI & timetable updates automatically whenever you push to GitHub (without downloading a new APK every time):
Open `capacitor.config.json` and add `"url": "https://your-site.pages.dev"` inside `"server"`:
```json
"server": {
  "url": "https://hr10-transit.pages.dev",
  "androidScheme": "https"
}
```
Then build the APK once — after that, every GitHub edit goes live inside everyone's APK automatically!
