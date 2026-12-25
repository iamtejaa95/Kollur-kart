# Kollur Kart — Backend Hosting, SMS Auth & APK Setup

An Android APK only bundles the **frontend** web UI (`dist/`). It does **not** run Node.js or PostgreSQL inside the phone. For orders, shops, drivers, and live updates to work inside an installed APK, the backend (`server.ts`) must be hosted on an always-on HTTPS server connected to your Neon PostgreSQL database.

## 1. Why the APK Wasn't Connecting Before

When `VITE_API_BASE_URL` is blank during `npm run build`, the APK calls `/api/orders/place` against `https://localhost` (the phone itself), where no backend server exists. Setting `VITE_API_BASE_URL` before building fixes that.

## 2. Host the Backend (Docker)

1. Copy `.env.example` to `.env` on your server and set:
   - `DATABASE_URL` — your Neon PostgreSQL pooled connection string (`?sslmode=require`)
   - `APP_URL` — your deployed backend HTTPS URL (e.g. `https://api.kollurkart.com`)
   - `SESSION_SECRET` — a strong random string
   - **SMS OTP (pick one):**
     - Twilio: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
     - MSG91 (India): `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`
     - Fast2Factor (India): `FAST2FACTOR_API_KEY`
   - **Neon Auth Webhook (optional):**
     - Set `NEON_AUTH_WEBHOOK_SECRET` and point Neon Auth's `send.otp` webhook to `POST https://api.kollurkart.com/api/webhooks/neon-auth`
     - Note: Neon Auth's Phone Number plugin does **not** send SMS directly and only supports existing/linked accounts; direct SMS OTP on `/api/auth/otp/send` works for both new and existing residents.
2. Start the server:
   ```bash
   docker compose up -d --build
   ```
3. Verify Neon DB, latency, and SMS status:
   ```bash
   curl https://api.kollurkart.com/api/health
   ```

## 3. Build the Android APK Pointing to Your Live Backend

Set `VITE_API_BASE_URL` **before** `npm run build`:

```bash
VITE_API_BASE_URL=https://api.kollurkart.com npm run build
npx cap sync android
```

Then open the Android project in Android Studio (`npx cap open android`) to generate your signed APK.
