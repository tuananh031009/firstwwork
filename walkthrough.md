# Security Summary

## Scope & Reviewed Files
- `server.ts` (Authentication middleware, Tier 1–3 KYC/KYB endpoints, Job Risk Engine routes, Admin moderation routes, Decree 13 Privacy Erasure routes, and Internal Cron endpoint)
- `firestore.rules` & `storage.rules` (Firestore & Firebase Storage authorization boundaries)
- `src/services/kyc/storageAdmin.ts` (Private KYC file purging, 5-minute Signed URL issuance, and 7-day orphaned file cleanup)
- `src/pages/AdminDashboardPage.tsx`, `src/components/PersonalDataPrivacySection.tsx`, `src/components/Tier2KycWizard.tsx`, `src/components/Tier3BusinessWizard.tsx`

## Issues Resolved
1. **Strict Admin Claim Verification on Claims Sync (`server.ts`)**:
   - Unified `POST /api/verification/sync-claims` to check `caller.isAdmin === true` strictly when deciding `isAdminCaller`, matching all `/api/admin/*` handlers and ensuring consistent claim validation.
2. **Explicit Account Suspension Guard on Tier 2 Submission (`server.ts`)**:
   - Added an explicit `profile.isSuspended` check inside `POST /api/verification/tier2/submit` (returning HTTP `403 ACCOUNT_SUSPENDED`) before committing any KYC update, complementing the `prepare` step check so suspended accounts cannot submit directly via API.
3. **Safe Signed URL Scheme Validation (`src/pages/AdminDashboardPage.tsx`)**:
   - Enforced an explicit `https://` protocol check before storing or rendering Signed URL previews in the admin document viewer modal.

### Safeguards Verified
| Safeguard | Location | Protection |
| --- | --- | --- |
| Firebase ID Token & Ownership Checks | `server.ts` | Every protected `/api/*` endpoint verifies the `Authorization: Bearer <idToken>` header via Firebase Admin SDK (`verifyIdToken(token, true)`) and verifies resource ownership (`userId === caller.uid`) before reading or mutating records. |
| Constant-Time Cron Secret Verification | `server.ts` | `POST /api/internal/cron/cleanup-orphaned-kyc` authenticates Cloud Scheduler callers using `crypto.timingSafeEqual` against `CRON_SECRET` (>= 16 chars) or falls back to verified `isAdmin === true` Admin ID tokens. |
| Strict Admin Route & Action Protection | `server.ts`, `AdminDashboardPage.tsx` | All `/api/admin/*` endpoints require `caller.isAdmin === true` in Firebase Auth Custom Claims; non-admin requests receive HTTP `403`. |
| Client Privilege Escalation & IDOR Blocks | `firestore.rules` | `profiles` updates restrict clients strictly to `['displayName', 'updatedAt']`; `verification_documents` restricts reads to owner or Admin; `audit_logs` rejects all client writes; `job_posts` client updates cannot change `status` away from `DRAFT` or alter `riskScore`. |
| Private KYC Storage Isolation & Auto-Purge | `storage.rules`, `src/services/kyc/storageAdmin.ts` | `kyc-private/{userId}/{requestId}/{fileName}` denies all client `read, update, delete` operations, enforces `< 5MB` image uploads bound to server-issued `activeKycRequestId` Custom Claims, purges files upon `APPROVE`/`REJECT` or user data erasure, and removes unsubmitted orphaned files after 7 days. |

---

## PoC Verification

### 1. Penetration Scenario A — Client Attempts to Escalate `verificationTier: 3` via Firestore Client SDK
- **Vector**: Authenticated user sends a client-side `updateDoc(doc(db, 'profiles', uid), { verificationTier: 3, role: 'ADMIN' })`.
- **Verification**: In `firestore.rules` (`match /profiles/{userId}`), non-admin updates require:
  - `incoming().diff(existing()).affectedKeys().hasOnly(['displayName', 'updatedAt'])`
  - `incoming().verificationTier == existing().verificationTier`
  - `incoming().role == existing().role`
- **Outcome**: Denied at the Firestore Security Rules layer (`PERMISSION_DENIED`), enforced and asserted in `firestore.rules.test.ts`.

### 2. Penetration Scenario B — Cross-User IDOR Read on `verification_documents`
- **Vector**: User A attempts `getDoc(doc(db, 'verification_documents', docOwnedByUserB))` or calls `POST /api/verification/tier2/submit` / `POST /api/admin/verifications/:id/signed-url` for another user's request.
- **Verification**:
  - `firestore.rules` requires `existing().userId == request.auth.uid || isAdmin()` on `verification_documents`.
  - Server endpoints verify `existingReq.userId === caller.uid` on user routes and `caller.isAdmin === true` on admin routes.
- **Outcome**: Cross-user reads return `PERMISSION_DENIED` (Firestore) or HTTP `403` (Express API).

### 3. Penetration Scenario C — Unauthenticated & Forged Cron / Privacy Requests
- **Vector**: Direct HTTP calls without a valid Firebase ID token or with a forged `x-cron-secret` header to:
  - `GET /api/privacy/personal-data`
  - `POST /api/privacy/revoke-and-delete`
  - `POST /api/internal/cron/cleanup-orphaned-kyc`
  - `GET /api/admin/verifications`
- **Verification**: Verified against live Express routes on port 3000; all unauthenticated or unauthorized calls return HTTP `401` or `403`.

### 4. Penetration Scenario D — Direct Storage Read / Oversized Upload Bypass
- **Vector**: User attempts `getDownloadURL` on `kyc-private/{uid}/{reqId}/front.jpg`, or uploads a non-image or `>= 5MB` file without an active `activeKycRequestId` claim.
- **Verification**: `storage.rules` enforces `allow read, update, delete: if false;`, `request.auth.token.activeKycRequestId == requestId`, `request.resource.size < 5 * 1024 * 1024`, and `image/(jpeg|jpg|png|webp)`. Verified via `firestore.rules.test.ts`.
