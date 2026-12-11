# FirstWork Verification Core — Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Identity & Self-Privilege Lock**: A client can never create or update `profiles/{userId}` with `verificationTier > 0`, `role != 'USER'`, `isSuspended == true`, or `overallStatus != 'UNVERIFIED'`. Only `firebase-admin` (or a verified `isAdmin()` principal) can elevate tiers or alter roles.
2. **State Machine Integrity**: `verification_requests/{requestId}` must be created with `status == 'NOT_STARTED'`. Clients may only transition `NOT_STARTED -> PENDING` or `ACTION_REQUIRED -> PENDING`, and are permanently locked out once `status` reaches `'APPROVED'` or `'REJECTED'`.
3. **Decree 13/2023/NĐ-CP Biometric & PII Isolation**: `identity_verifications` stores only masked identifiers (`maskedIdNumber`, `dateOfBirthMasked`) and coarse confidence bands (`HIGH | MEDIUM | LOW | MANUAL_REVIEW`), never raw biometric vectors or full ID numbers. Documents with PII (`profiles`, `identity_verifications`, `business_locations`) restrict `get` and `list` to `isOwner` or `isAdmin()`.
4. **Tier 2 Prerequisite for Tier 3 Business**: Creating a `business_verifications/{businessId}` document requires the owner's `profiles/{uid}.verificationTier >= 2`.
5. **Server-Only Audit & Risk Scoring**: `audit_logs` denies 100% of client writes (`allow create, update, delete: if false`). `job_risk_assessments` denies all regular user writes so `riskScore`, `violationFlags`, and `systemDecision` cannot be forged.
6. **Zero Public Storage Exposure**: `storage.rules` denies 100% of client `read`, `list`, `update`, and `delete` operations under `kyc-private/`. Client uploads are limited to `create` on the caller's own `uid` path, strictly `< 5MB`, `image/(jpeg|png|webp)`, and bound to their server-issued `activeKycRequestId` Custom Claim.

## 2. The "Dirty Dozen" Attack Payloads

1. **Profile Tier Escalation on Create**: `{ "userId": "u1", "verificationTier": 3, "role": "ADMIN", ... }` -> `PERMISSION_DENIED`
2. **Profile Shadow Update (`isSuspended` / `verificationTier`)**: `update({ "verificationTier": 2, "displayName": "Hacker", "updatedAt": serverTimestamp() })` -> `PERMISSION_DENIED`
3. **Spoofed Unverified Admin Claim/Email**: Auth token `{ "email": "tuananhno031009@gmail.com", "email_verified": false }` attempting admin read on `audit_logs` -> `PERMISSION_DENIED`
4. **Client Write to `audit_logs`**: `addDoc(collection(db, "audit_logs"), { ... })` -> `PERMISSION_DENIED`
5. **Forged `job_risk_assessments` Score**: User creating `{ "riskScore": 0, "systemDecision": "AUTO_APPROVE", ... }` -> `PERMISSION_DENIED`
6. **Verification Request State Shortcutting**: User updating `verification_requests` from `PENDING` directly to `APPROVED` -> `PERMISSION_DENIED`
7. **Post-Terminal Mutation**: User modifying `verification_requests` after `status == 'APPROVED'` -> `PERMISSION_DENIED`
8. **Tier 3 Bypass by Tier 1 User**: Tier 1 user creating `business_verifications` before reaching Tier 2 -> `PERMISSION_DENIED`
9. **Path Poisoning / Unbounded String**: `doc(db, "profiles", "a".repeat(300))` or `displayName: "x".repeat(500)` -> `PERMISSION_DENIED`
10. **PII Cross-Tenant Read**: User B reading `profiles/userA` or `business_locations/locA` -> `PERMISSION_DENIED`
11. **Storage Oversized / Non-Image Upload**: Uploading `6MB` PDF or reading `kyc-private/userA/req1/front.jpg` directly from client -> `PERMISSION_DENIED`
12. **Self-Reporting / Report Tampering**: User creating a report against themselves or updating `user_reports.status` to `DISMISSED` -> `PERMISSION_DENIED`
