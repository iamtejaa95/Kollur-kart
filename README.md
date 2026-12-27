<div align="center">

<img src="./public/pwa-512x512.png" width="92" alt="Kollur Kart App Icon" />

# Kollur Kart

**Fresh Groceries, Dairy & Daily Essentials Delivered Across Kollur Double Bedroom (2BHK) Township, Hyderabad**

Built exclusively for residents served by **Complex 1 (West Market)**, **Complex 2 (Center Bus-Stop Hub)**, and **Complex 3 (East Market)** across all **17,000 flats** — order from your own neighborhood shops with fast doorstep delivery, an artistic cream-and-olive live Kollur Township GPS map, flexible payment at your door, and full support in **English · తెలుగు · हिन्दी · اردو**.

[![Open Kollur Kart](https://img.shields.io/badge/Shop%20Now-kollur--kart.onrender.com-3E5221?style=for-the-badge&logo=googlechrome&logoColor=white)](https://kollur-kart.onrender.com)
[![Download Android App](https://img.shields.io/badge/Download%20APK-Android%20Latest-2E7D32?style=for-the-badge&logo=android&logoColor=white)](https://github.com/iamtejaa95/Kollur-kart/releases/latest)

<br/>

[Open Web App](https://kollur-kart.onrender.com) · [Download Android APK](https://github.com/iamtejaa95/Kollur-kart/releases/latest)

</div>

---

## Mobile App Preview

> Crafted strictly for effortless one-handed mobile shopping in **Light** and **Dark** themes.

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./docs/screenshots/mobile-home-light.png" width="215" alt="Kollur Kart Home Light Mode" /><br/>
      <sub><b>Storefront (Light Theme)</b><br/>Pick your Complex, Block &amp; Flat for fast neighborhood shopping</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/mobile-home-dark.png" width="215" alt="Kollur Kart Home Dark Mode" /><br/>
      <sub><b>Storefront (Dark Theme)</b><br/>Live free-delivery savings meter &amp; quick add-to-cart</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/mobile-shops-directory.png" width="215" alt="Complex 1 to 3 Shops Directory" /><br/>
      <sub><b>Shops Directory</b><br/>Browse open shops across Complex 1, 2 &amp; 3 with zero distance fees</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="./docs/screenshots/mobile-search.png" width="215" alt="Search and Combos" /><br/>
      <sub><b>Quick Search &amp; Combos</b><br/>Instant search across vegetables, dairy, rice, spices &amp; breakfast</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/mobile-orders-live.png" width="215" alt="Live Animated Order Progress" /><br/>
      <sub><b>Live Order Progress</b><br/>Illustrated cutouts glide across Confirmed → Packing → Bike → Handover PIN → Tick</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/screenshots/mobile-live-map.png" width="215" alt="Artistic Kollur 2BHK Live GPS Map" /><br/>
      <sub><b>Live Kollur Township Map</b><br/>Artistic cream-and-olive street map tracking your rider live during active orders</sub>
    </td>
  </tr>
</table>

---

## Order Journey Flowchart

Every order follows a simple, protected path from your phone straight to your flat door:

```mermaid
flowchart LR
    A["1. Place Order<br/>Pick shop, block &amp; flat"] --> B{"2. Shop Confirms<br/>within 3 minutes"}
    B -- "Confirmed" --> C["3. Freshly Packed<br/>Basket checked &amp; sealed"]
    B -- "No reply in 3 min" --> R["Auto-Cancelled<br/>Zero charge · Reorder easily"]
    C --> D["4. Out for Delivery<br/>Live GPS map unlocks in Orders"]
    D --> E["5. Safe Door Handover<br/>Share your 4-digit PIN"]
```

---

## Payment Options Flow

Choose whichever way feels easiest for your household — online or right at your doorstep:

```mermaid
flowchart TD
    S["At Checkout"] --> U["Pay via UPI Online"]
    S --> C["Cash / Pay on Delivery"]

    U --> U1["Open GPay · PhonePe · Paytm · FamPay"]
    U1 --> U2["Direct payment to the shop"]
    U2 --> U3["Order receipt saved in app"]

    C --> C1["Pick your note: ₹100 / ₹200 / ₹500"]
    C1 --> C2["Rider brings exact change to your door"]
    C2 --> C3["Pay only after sharing your Delivery PIN"]
```

---

## Delivery Pricing & Free-Delivery Savings

Transparent neighborhood rates with **zero distance surcharge** whether you order from **Complex 1**, **Complex 2**, or **Complex 3**:

```mermaid
xychart-beta
    title "Delivery Fee by Basket Size & Free-Delivery Unlock (₹)"
    x-axis ["1–3 Items (<₹299)", "4–6 Items (<₹299)", "7+ Items (<₹299)", "Orders ₹299+"]
    y-axis "Delivery Fee (INR)" 0 --> 60
    bar [30, 40, 50, 0]
```

| Order Size | Standard Fee | Cross-Complex Fee | You Pay on Delivery |
| :--- | :---: | :---: | :---: |
| **1–3 items** (under ₹299) | ₹30 | **₹0** | **₹30** |
| **4–6 items** (under ₹299) | ₹40 | **₹0** | **₹40** |
| **7+ items** (under ₹299) | ₹50 | **₹0** | **₹50** |
| **Any order ₹299 & above** | ~~₹30–₹50~~ | **₹0** | **FREE (₹0)** |

> **Tip:** Add essentials or monthly staples to cross **₹299** and save **₹30–₹50 instantly** on every single order.

---

## Built for Kollur 2BHK Residents

- **Three Market Hubs, Zero Distance Fees**: Shop freely from **Complex 1 (West Market)**, **Complex 2 (Center Bus-Stop Hub)**, or **Complex 3 (East Market)** with **₹0** cross-complex charges.
- **Artistic Live Kollur Township Map (Active Orders Only)**: Keep browsing clean in the Shops Directory — and the moment your order is on the way, tap the floating progress bar or open **Orders** to watch your animated scooter rider glide across our illustrated cream-and-olive Kollur 2BHK street map right to your flat.
- **Morning & Evening Milk Plans**: Subscribe once for daily cow milk delivery (`6–8 AM` or `5–7 PM`) and pause or resume anytime right from your Orders screen.
- **4 Languages Built In**: Switch effortlessly between **English**, **Telugu (`తెలుగు`)**, **Hindi (`हिन्दी`)**, and **Urdu (`اردو`)** at any time.
- **Day & Night Comfort**: Warm cream-and-olive Light Mode for bright daytime balconies and deep botanical olive Dark Mode for cozy evening browsing.

---

## How the Whole App Works (Storefront, Shop & Driver)

Kollur Kart connects **three dedicated portals** over one synchronized real-time workflow so orders move cleanly from a flat in Complexes 1–3 to local shop counters and back to the doorstep:

```mermaid
flowchart TB
    C["Customer Storefront<br/>Browse Complexes 1–3 · Basket · Checkout"] -->|"Order + Address + Payment Mode"| API["Core App Server<br/>Server-validated totals, stock &amp; PIN"]
    API -->|"3-min SLA Alert"| S["Shopkeeper Portal<br/>Accept · Pack · Ready for Pickup"]
    S -->|"Ready Batch"| R["Delivery Driver Portal<br/>Pickup · Live Township GPS · Door Handover"]
    R -->|"4-digit Delivery PIN Verified"| DONE["Order Completed<br/>Receipt &amp; Cash/UPI Ledger Settled"]
```

### Shopkeeper Portal
Local store owners manage incoming household orders, stock, and payouts from one mobile-friendly workspace:
- **Live Order Queue & 3-Minute SLA**: New orders ring in with an auto-countdown timer; shopkeepers confirm orders, mark partial out-of-stock items if needed (automatically recalculating the customer bill), advance status to **Packing**, and hand off at **Ready for Pickup**.
- **Store Availability & Notices**: One-tap Open/Closed switch, scheduled store hours, and optional custom customer notices (for example, afternoon break timings).
- **Catalog, Photos & Bulk Import**: Add or update products in **English, తెలుగు, हिन्दी, and اردو**, adjust stock quantities with low-stock alerts, upload crisp photos directly to cloud media storage, or import entire price lists via **`.json` / `.csv` files**.
- **Daily Milk Plans & COD Ledger**: Track active morning/evening household milk subscriptions and reconcile cash collected by delivery riders at the end of the day.

### Delivery Driver (Rider) Portal
Riders assigned to **Complexes 1, 2, and 3** handle multi-shop pickups and flat-door handovers:
- **Smart Pickup Batching & Open Queue**: Groups orders bound for the same destination so riders can pick up across nearby shops in one trip.
- **Active-Delivery Live GPS Map**: Shares real-time scooter location onto the illustrated **Kollur Township Map** only while an order is actively out for delivery, pausing automatically once delivered.
- **Doorstep Payment Helpers**: Displays the customer's booked cash note (`₹100` / `₹200` / `₹500`) so riders carry exact change, tracks cash-in-hand limits, and provides a one-tap **"No change — request Shop UPI"** toggle when needed.
- **4-Digit Delivery PIN Verification**: Every delivery requires the customer's **4-digit Handover PIN** plus slide-to-confirm protection before marking an order delivered.

---

## How Database, Sync & Media Architecture Work

Kollur Kart combines fast direct cloud reads and CDN-hosted product photography with a hardened transactional backend:

```mermaid
flowchart LR
    UI["Web / Android App"] -->|"Compressed Photo Upload"| CDN["Cloud Media Storage<br/>Cloudinary / Storage CDN"]
    UI -->|"Fast Public Catalog Read"| MIRROR["Cloud Read Mirror<br/>Catalog, Categories &amp; Status"]
    UI -->|"Authenticated Orders &amp; Mutations"| SRV["Node / Express API<br/>Rate Limits · Signed Tokens · Atomic Checks"]
    SRV -->|"Supavisor Transaction Pool (:6543)"| PG[("Managed PostgreSQL<br/>Orders, Shops, Catalog &amp; Ledgers")]
    PG -.->|"Sync Updates"| MIRROR
```

- **PostgreSQL + Transaction Pooling**: Primary state (orders, complex inventory, rider assignments, milk plans, and cash ledgers) lives in **PostgreSQL** accessed through **Supavisor transaction pooling**, allowing short-lived concurrent bursts during morning and evening rush hours without exhausting database connections.
- **Hybrid Fast Reads & Resilient Sync**: Public storefront catalogs and category configurations sync via lightweight read mirrors and client-side caching so scrolling stays snappy even on weak lobby Wi-Fi, while sensitive actions (placing orders, deducting stock, checking coupons, verifying handover PINs) always execute atomically on the server.
- **Server-Side Validation & Financial Integrity**: Item prices, delivery fees, free-delivery thresholds, and payment state transitions are always recalculated server-side with idempotency keys—preventing duplicate orders on flaky mobile networks.
- **Direct Cloud Media Delivery**: Uploaded product photos and payment screenshots are resized, sharpened, and compressed on-device before uploading straight to **Cloudinary / cloud object storage**, keeping server load minimal and product grids fast.

---

## Install on Your Phone

### Option 1: Install Android App (APK)
1. Tap **[Download Android APK](https://github.com/iamtejaa95/Kollur-kart/releases/latest)** on your phone.
2. Open the downloaded **`kollur-kart.apk`** file to install Kollur Kart.

### Option 2: Instant Web App (No Download Needed)
1. Visit **[kollur-kart.onrender.com](https://kollur-kart.onrender.com)** in Chrome on Android or Safari on iPhone.
2. Tap your browser menu (`⋮` or Share) → **Add to Home Screen / Install App**.

---

<div align="center">
  Made with care for <b>Kollur Double Bedroom (2BHK) Township</b> · Hyderabad
</div>
