# Kolluru Kart — Automated Android APK & Signing Guide

`.github/workflows/android-apk.yml` runs automatically **on every push** (any branch or version tag) and can also be triggered manually from the GitHub **Actions** tab.

## Step 1: Generate Your Android Release Keystore (one-time)

Run this on any computer with Java 17+:

```bash
keytool -genkey -v \
  -keystore kolluru-upload.jks \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -alias kolluru-kart
```

Convert the keystore file to a single Base64 string:

- **macOS / Linux:**
  ```bash
  base64 -w 0 kolluru-upload.jks > keystore.b64
  ```
- **Windows PowerShell:**
  ```powershell
  [Convert]::ToBase64String([IO.File]::ReadAllBytes("kolluru-upload.jks")) | Set-Content keystore.b64
  ```

Store `kolluru-upload.jks` and both passwords safely offline. Never commit `.jks`, `.b64`, or `key.properties` to Git.

## Step 2: Add GitHub Repository Secrets

Open your GitHub repository → **Settings → Secrets and variables → Actions → New repository secret** and add:

| Secret | Value |
| --- | --- |
| `KEYSTORE_BASE64` | Entire content of `keystore.b64` |
| `KEYSTORE_PASSWORD` | Your keystore password |
| `KEY_ALIAS` | `kolluru-kart` |
| `KEY_PASSWORD` | Your key password |
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_ANON_KEY` | Your Supabase public anon key |

## Step 3: Build Automatically on Every Push

- **Every push** to any branch triggers the workflow automatically.
  - If `pubspec.yaml` and `android/` exist at the root of the repo and secrets are configured, it outputs **signed release APKs**: `kolluru-kart-universal.apk` and `kolluru-kart-arm64.apk`.
  - If secrets are not set yet, it safely builds a **debug-signed test APK** (`kolluru-kart-debug.apk`).
  - If the repo still holds only the React web app, it runs `npm ci`, `npm run lint`, and `npm run build` cleanly without failing.
- After the run finishes, download the APK from **Actions → latest run → Artifacts**.

## Step 4: Publish a Public / Shareable Release on GitHub

Push a version tag to create a permanent GitHub Release with attached APKs:

```bash
git tag v1.0.0
git push origin v1.0.0
```

GitHub automatically attaches `kolluru-kart-universal.apk` and `kolluru-kart-arm64.apk` under **Releases**, ready to share inside Kolluru Double Bedroom (Complex 1, 2 & 3).
