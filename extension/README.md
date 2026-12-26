# Guardlet Pi-hole Companion

A minimal Manifest V3 browser extension designed to run alongside Pi-hole.
It injects a small `MAIN`-world scriptlet strictly on your chosen domains at `document_start`, with a tiny **event-only background worker** that restores popup-added domains after reloads and badges uncovered sites running ads or anti-adblock scripts.

## Included features
- Event-only `background.js` service worker that auto-restores dynamic domain rules after extension reloads/updates and shows an amber `!` or `AD` toolbar badge on uncovered sites running anti-adblock or ad scripts
- Uses `webRequest` + `https://*/*` strictly in the background listener to alert you on uncovered tabs; `MAIN`-world injection still only runs on domains you add
- Proactive `MAIN`-world anti-Ad-Shield layers at `document_start`:
  - Defuses `<script src>` / `setAttribute("src", ...)` for blocked loader domains with a synthetic `load` event (stops `onerror` cascades before `ERR_CONNECTION_REFUSED` occurs)
  - Spoofs `fetch()` and `XMLHttpRequest` calls to blocked loader/telemetry domains (e.g. `error-report.com` `negotiate_fail`) with HTTP `200 OK`
  - Neutralizes `setTimeout`/`setInterval` watchdog retry timers referencing anti-adblock markers while letting normal timers run
  - Keeps `window.confirm()` / `window.alert()` suppression as a final safety net
- On-demand toolbar popup (`popup.html`) with one-click **Add domain** and live detection alerts
- Canonical `rules.json` file tracked in Git alongside the extension files
- Built-in static domains: natashaskitchen.com

## First-time install in Chrome, Edge, or Brave
1. Get the extension folder on your computer using **one** of the two GitHub setup options below.
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select this folder (for example `<your-repo>/extension/` if cloned from a project repo, or the unzipped folder root).

## Initialize & sync with GitHub (never download a ZIP again)
### Option 1: Your repo already exists on GitHub (recommended — use `git clone`)
Use this if you synced this project to GitHub first and your local computer does not have the files yet:
```bash
git clone https://github.com/<your-user>/guardlet-extension.git
```
No `git init`, `git add`, `git commit`, or `git push` is needed. Point Chrome **Load unpacked** at the cloned `extension/` folder.

### Option 2: Starting from a downloaded ZIP into an empty GitHub repo
Use this only if you unzipped the extension locally first and created a brand-new empty repository on GitHub:
```bash
git init
git add .
git commit -m "Initial Guardlet extension"
git branch -M main
git remote add origin https://github.com/<your-user>/guardlet-extension.git
git push -u origin main
```

### Updating later
- Run `./sync.sh` (macOS/Linux) or `.\sync.ps1` (Windows) — both run `git pull --ff-only` — then click **Reload** on Guardlet in `chrome://extensions`.

## Companion Pi-hole Regex Deny Rules
- `(\.|^)content-loader\.com$`
