# Guardlet Pi-hole Companion

A minimal Manifest V3 browser extension designed to run alongside Pi-hole.
It injects a small `MAIN`-world scriptlet strictly on your chosen domains at `document_start`, with **zero background service worker**.

## Included features
- No background service worker (`background` field omitted)
- No `<all_urls>` permission requested at install time
- On-demand toolbar popup (`popup.html`) with one-click **Add domain** using `activeTab`, `scripting`, and optional per-host permissions
- Canonical `rules.json` file for GitHub-based syncing without re-downloading ZIP files
- Built-in static domains: natashaskitchen.com

## First-time install in Chrome, Edge, or Brave
1. Unzip this folder to a permanent directory (for example `~/Extensions/guardlet-extension`).
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the folder.

## Sync with GitHub (never download a ZIP again)
1. Create an empty GitHub repository named `guardlet-extension`.
2. Initialize this folder once:
```bash
git init
git add .
git commit -m "Initial Guardlet extension"
git branch -M main
git remote add origin https://github.com/<your-user>/guardlet-extension.git
git push -u origin main
```
3. Whenever you update `rules.json` or scripts on GitHub:
   - **Option A (local repo sync):** run `./sync.sh` (macOS/Linux) or `.\sync.ps1` (Windows), then click Reload in `chrome://extensions`.
   - **Option B (popup raw sync):** click the Guardlet toolbar icon and click **Sync from GitHub** pointing to `https://raw.githubusercontent.com/<your-user>/guardlet-extension/main/rules.json`.

## Companion Pi-hole Regex Deny Rules
- `(\.|^)content-loader\.com$`
