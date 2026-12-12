# AH AI PROFIT — Firestore Security Specification

## Data Invariants
1. User profiles (`/users/{userId}`) cannot self-assign `vipStatus: 'active'` or admin privileges; initial creation must enforce `vipStatus == 'none'` unless performed by an admin.
2. PII (`email`) is strictly isolated in `/users/{userId}/private/info` and readable/writable only by the owner or verified admin.
3. Trade signals, journal entries, price alerts, and chart layouts are strictly owned (`ownerId == request.auth.uid`); `list` queries enforce `resource.data.ownerId == request.auth.uid`.
4. All timestamps (`createdAt`, `updatedAt`) are enforced to equal `request.time`.
5. Terminal statuses (`vipMemberships.status == 'rejected'`, `priceAlerts.status == 'TRIGGERED'`) cannot be mutated by non-admins.
6. Document IDs are bounded `<= 128` chars matching `^[a-zA-Z0-9_\-]+$`, and all strings have explicit `.size()` ceilings.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Write**: Create `/tradeSignals/sig1` without `request.auth`.
2. **Unverified Email Write**: Create `/journalEntries/j1` with `email_verified: false`.
3. **Self-VIP Privilege Escalation**: Create `/users/u1` with `vipStatus: 'active'` as regular user `u1`.
4. **Shadow Ghost Field Injection**: Create `/priceAlerts/a1` with extra key `isAdminOverride: true`.
5. **Identity Spoofing on Create**: Create `/journalEntries/j1` with `ownerId: 'victim_uid'` while signed in as `attacker_uid`.
6. **Immutable Owner Tampering on Update**: Update `/tradeSignals/sig1` changing `ownerId` or `createdAt`.
7. **PII Cross-User Read**: Read `/users/victim_uid/private/info` as non-admin `attacker_uid`.
8. **Blanket List Query Scraping**: List `/journalEntries` without filtering `ownerId == request.auth.uid`.
9. **Path ID Poisoning**: Create `/priceAlerts/invalid$id!with*badchars` or `>128` chars.
10. **Denial-of-Wallet Oversized String**: Create `/journalEntries/j1` with `notes` exceeding 2000 characters.
11. **Backdated Timestamp Spoofing**: Create `/tradeSignals/sig1` with `createdAt` not equal to `request.time`.
12. **Terminal State Bypass**: Non-admin updates `/priceAlerts/a1` after `status == 'TRIGGERED'`.
