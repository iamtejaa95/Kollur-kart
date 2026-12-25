# Kollur Kart — Backend Hosting, SMS Auth & APK Setup

An Android APK only bundles the **frontend** web UI (`dist/`). It does **not** run Node.js or PostgreSQL inside the phone. For orders, shops, drivers, and live updates to work inside an installed APK, the backend (`server.ts`) must be hosted on an always-on HTTPS server connected to your Neon PostgreSQL database.

## 1. Live Backend Already Configured

The frontend now defaults directly to your live Render + Neon backend (`https://kollur-kart.onrender.com`), so the app preview, installed mobile app (PWA), and APK builds no longer fall back to `localhost`. You can still override it anytime with `VITE_API_BASE_URL` at build time.

## 2. Enable Fast2SMS OTPs on Render

1. Open your service in the **Render Dashboard → Environment**.
2. Add:
   - `FAST2SMS_API_KEY` — paste your Fast2SMS API key from **Fast2SMS → Dev API** (keep API access turned ON in Fast2SMS).
   - *(Optional)* `FAST2SMS_ROUTE=otp` if using Fast2SMS OTP route, or `FAST2SMS_SENDER_ID` + `FAST2SMS_TEMPLATE_ID` once you have an approved DLT template.
3. Click **Save Changes** (Render redeploys automatically).
4. Check status anytime at `https://kollur-kart.onrender.com/api/health` (`sms_configured: true`, `sms_provider: "fast2sms"`).

*(Other supported gateways: Twilio `TWILIO_ACCOUNT_SID`/`TWILIO_AUTH_TOKEN`/`TWILIO_FROM_NUMBER`, MSG91 `MSG91_AUTH_KEY`/`MSG91_TEMPLATE_ID`, Fast2Factor `FAST2FACTOR_API_KEY`.)*

## 3. Install Like an App on Your Phone (No Computer Needed)

Open `https://kollur-kart.onrender.com` in Chrome on Android → tap **⋮ → Add to Home screen / Install app**. It installs full-screen with the Kollur Kart icon and connects straight to your live Neon database.

## 4. Optional: Build an Android APK with Capacitor

```bash
npm run build
npx cap sync android
npx cap open android
```

Because `https://kollur-kart.onrender.com` is the default API host, the APK connects straight to Render and Neon automatically.

