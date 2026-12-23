# Kollur Kart Firestore Security Specification

## 1. Relationship Mapping & Master Source of Truth
- **Users & PII Split (`/users/{userId}` + `/users/{userId}/private/{profileId}`)**: Minimal public/role document holds no phone or apartment address; PII (`phone_e164`, `flat_no`, `block_tower`) is isolated under `/users/{userId}/private/profile` and readable only by owner or verified Admin.
- **Admins (`/admins/{userId}`)**: Verified Admin grant records, bootstrapped by `lharshini69@gmail.com` (`email_verified == true`).
- **Shops (`/shops/{shopId}`)**: Master storefront metadata (`ownerUid` tracks ownership without exposing `owner_phone` in shared shop reads).
- **Products (`/products/{productId}`)**: Catalog items bound via `shop_id` (`exists(/databases/$(database)/documents/shops/$(incoming().shop_id))`) and `ownerUid`. No base64 blobs (`thumb_url.size() <= 512`).
- **Orders & Order Items (`/orders/{orderId}` + `/orders/{orderId}/items/{itemId}`)**: Orders contain resident address/phone PII and are strictly gated to `ownerUid`, `shopOwnerUid`, `riderUid`, or `isAdmin()`. Line items live in the `/items` subcollection gated by `get()` on the parent order document (Master Gate).
- **Milk Subscriptions (`/milk_subscriptions/{subId}`)**: Resident subscriptions strictly scoped to `ownerUid`, `shopOwnerUid`, or `isAdmin()`.
- **Platform Config (`/platform_config/{configId}`)**: Admin-managed pricing and maintenance rules.

## 2. Data Invariants
1. Every document ID must satisfy `^[a-zA-Z0-9_\\-]+$` and length `<= 128`.
2. Users cannot self-assign `admin`, `shop`, or `delivery` roles on `/users/{userId}` creation or update; only `customer` self-registration is permitted without Admin privilege.
3. Every `create` payload must satisfy strict `keys().hasAll(...) && keys().hasOnly(...)` schema validation and `createdAt == request.time`, `updatedAt == request.time`.
4. Every `update` invokes `isValid[Entity](incoming())`, locks immutable ownership fields (`ownerUid`, `shop_id`, `createdAt`), uses `affectedKeys().hasOnly(...)` per action, and locks terminal order states (`delivered`, `cancelled`, `rejected`, `auto_rejected`) unless `isAdmin()`.
5. Order items in `/orders/{orderId}/items/{itemId}` cannot exist or be accessed unless the parent order exists and the caller is authorized on that parent order.
6. Collection `list` queries on PII collections (`orders`, `milk_subscriptions`, `users/.../private`) explicitly validate `resource.data.ownerUid == request.auth.uid` (or shop/rider/admin equality) inside rules.

## 3. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unverified Email Write**: `{ "uid": "u1", "displayName": "Test", "role": "customer" }` with `email_verified: false`.
2. **Self-Assigned Admin Escalation**: `{ "uid": "u1", "displayName": "Hacker", "role": "admin" }` on `/users/u1`.
3. **Shadow Field Injection on User Profile**: Adding `"isVerified": true` to `/users/u1/private/profile`.
4. **Cross-Owner Profile Read (`get`)**: User `u2` reading `/users/u1/private/profile`.
5. **Orphan Product Create**: Creating `/products/p999` referencing nonexistent `shop_id: "fake-shop-id"`.
6. **Oversized Base64 Image Poisoning**: Setting `thumb_url` on `/products/p1` to a >512 char `data:image/...` string.
7. **Order Identity Spoofing**: Creating `/orders/ord-1` with `ownerUid: "victim-uid"` while signed in as `"attacker-uid"`.
8. **Order Total / Price Tampering Update**: Customer updating `total_inr: 1` or `payment_status: "paid"` on `/orders/ord-1`.
9. **Terminal Order State Reopen**: Shopkeeper updating `status: "accepted"` when existing order `status == "delivered"`.
10. **Blanket List Scraping**: Running un-filtered `orders` query without `where('ownerUid', '==', auth.uid)` as non-admin.
11. **Timestamp Forgery**: Creating an order with `createdAt` set to a past timestamp instead of `request.time`.
12. **Resource / ID Poisoning**: Targeting `/orders/bad$id..or..1500chars` failing `isValidId()`.
