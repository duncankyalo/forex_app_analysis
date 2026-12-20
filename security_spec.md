# PipLedger Security Specification

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document lives inside `/users/{userId}` or a direct subcollection under `/users/{userId}/...`. A signed-in user may only read, create, update, or delete records where `request.auth.uid == userId` and `email_verified == true` for writes.
2. **Identity Integrity**: Every subcollection document contains an `ownerId` equal to `request.auth.uid` and path parameter `userId`. On updates, `ownerId`, `uid`, and `createdAt` are strictly immutable.
3. **Zero Shadow Fields**: On creation, every entity strictly enforces `keys().hasAll(...)` and `keys().hasOnly(...)`. On updates, every action branch enforces `diff().affectedKeys().hasOnly(...)` wrapped by the entity validation helper.
4. **Temporal Integrity**: `createdAt` must equal `request.time` on creation, and `updatedAt` must equal `request.time` on creation and update.
5. **Path Variable Hardening**: Every single-document operation validates document IDs against `^[a-zA-Z0-9_\-]+$` with maximum length 128.
6. **PII Protection**: User emails exist solely inside `/users/{userId}` which is readable exclusively by the matching `userId`. No blanket `isSignedIn()` reads exist anywhere.
7. **Bounds & Resource Protection**: Every string field enforces `.size()` limits matching `firebase-blueprint.json`; numeric trading fields enforce finite sane ranges (`accountBalance` 0–100,000,000; `riskPercent` 0.05–20; `lots` 0.01–1000; `chartUrl` restricted to empty string or `https://`).
8. **Secure List Queries**: Every `allow list` verifies `request.auth.uid == userId && resource.data.ownerId == request.auth.uid`.

## 2. Dirty Dozen Adversarial Payloads
1. **Identity Spoofing on Strategy Create**: Authenticated user A writes `/users/A/botStrategies/s1` with `ownerId: "userB"` -> Denied (`ownerId == request.auth.uid`).
2. **Cross-Tenant Read**: Authenticated user A reads `/users/B/journalEntries/j1` -> Denied (`isOwner(userId)`).
3. **Shadow Field Injection on Preset Create**: User A writes `/users/A/presets/p1` adding `"isAdmin": true` -> Denied (`keys().hasOnly(...)`).
4. **Shadow Field Injection on Profile Update**: User A updates `/users/A` adding `"planTier": "PRO"` -> Denied (`affectedKeys().hasOnly(...)`).
5. **Immutable Field Tampering**: User A updates `/users/A/journalEntries/j1` changing `createdAt` or `ownerId` -> Denied (`incoming().createdAt == existing().createdAt`).
6. **Client Timestamp Forgery**: User A creates `/users/A/journalEntries/j1` with `createdAt: "2020-01-01T00:00:00Z"` -> Denied (`incoming().createdAt == request.time`).
7. **ID Poisoning Attack**: User A writes `/users/A/presets/${"a".repeat(200)}` -> Denied (`isValidId(presetId)`).
8. **Value Poisoning on Update**: User A updates `/users/A/botStrategies/s1` setting `riskPercent: 500` or `name: "x".repeat(500)` -> Denied (`isValidBotStrategy`).
9. **XSS / Data URL Injection in Journal Chart URL**: User A writes `chartUrl: "javascript:alert(1)"` or a 1MB base64 data URL -> Denied (`chartUrl` regex requires `^$` or `^https://` and max 500 chars).
10. **Unverified Email Write**: User with `email_verified: false` attempts to create `/users/A/paperTrades/t1` -> Denied (`isVerifiedEmail()`).
11. **PII Leak Attempt**: User B calls `get` on `/users/A` to read User A's email -> Denied (`isOwner(userId)`).
12. **Unscoped List Query Attempt**: User A calls `list` on `/users/B/paperTrades` -> Denied (`isOwner(userId) && resource.data.ownerId == request.auth.uid`).
