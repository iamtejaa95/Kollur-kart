# Kollur Kart — Automated Android APK & Signing Guide

`.github/workflows/android-apk.yml` runs automatically **on every push** (any branch or version tag) and can also be triggered manually from the GitHub **Actions** tab.

## Step 1: Download Your Test APK Immediately (No Setup Needed)

1. Push your code to GitHub (or tap **Actions → Build & Sign Kollur Kart Android APK → Run workflow**).
2. The workflow installs Node dependencies, runs TypeScript lint checks, runs unit tests, builds `dist/`, and packages an Android APK using Capacitor.
3. Open the finished run → scroll to **Artifacts** → download `kollur-kart-apk-<run_number>` (`kollur-kart-debug.apk`) directly onto your Android phone and install it.

> **Tip for Live Backend Sync:** Add a GitHub Actions secret named `CAPACITOR_SERVER_URL` set to your published live app URL so the Android APK loads your live backend and shared shop/order database in real time.

## Step 2: Generate Your Android Release Keystore (Optional, for Play Store / Signed Releases)

Run this on any computer with Java 17+:

```bash
keytool -genkey -v \
  -keystore kollur-upload.jks \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -alias kollur-kart
```

Convert the keystore file to a single Base64 string:

- **macOS / Linux:**
  ```bash
  base64 -w 0 kollur-upload.jks > keystore.b64
  ```
- **Windows PowerShell:**
  ```powershell
  [Convert]::ToBase64String([IO.File]::ReadAllBytes("kollur-upload.jks")) | Set-Content keystore.b64
  ```

Store `kollur-upload.jks` and both passwords safely offline. Never commit `.jks`, `.b64`, or `key.properties` to Git.

## Step 3: Add GitHub Repository Secrets (for Signed Release APKs)

Open your GitHub repository → **Settings → Secrets and variables → Actions → New repository secret** and add:

| Secret | Value |
| --- | --- |
| `CAPACITOR_SERVER_URL` | Your live deployed Kollur Kart URL (optional, recommended) |
| `KEYSTORE_BASE64` | Entire content of `keystore.b64` |
| `KEYSTORE_PASSWORD` | Your keystore password |
| `KEY_ALIAS` | `kollur-kart` |
| `KEY_PASSWORD` | Your key password |

## Step 4: Publish a Shareable Release on GitHub

Create a release directly in GitHub (**Releases → Draft a new release → Publish release**) or push any tag:

```bash
git tag v1.0.0
git push origin v1.0.0
```

GitHub automatically builds the APK from the synced code and attaches `kollur-kart-*.apk` under **Releases** (as well as under **Actions → Artifacts**), ready to share inside Kollur Double Bedroom (Complex 1, 2 & 3).
