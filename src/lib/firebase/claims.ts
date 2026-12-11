import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { z } from 'zod';
import { adminAuth, adminDb } from './admin.ts';
import {
  FIRESTORE_COLLECTIONS,
  SafeIdSchema,
  UserCustomClaimsSchema,
  VerificationTierSchema,
  type UserCustomClaims,
  type VerificationTier,
} from '../../types/verification.ts';

const BOOTSTRAPPED_ADMIN_EMAIL = 'tuananhno031009@gmail.com';

export const SyncClaimsOptionsSchema = z
  .object({
    actorId: SafeIdSchema.default('SYSTEM'),
    actorRole: z.enum(['ADMIN', 'SYSTEM']).default('SYSTEM'),
    ipAddress: z.string().max(128).optional(),
    reason: z.string().max(300).optional(),
  })
  .strict();

export type SyncClaimsOptions = z.input<typeof SyncClaimsOptionsSchema>;

export interface SyncClaimsResult {
  uid: string;
  claims: UserCustomClaims;
  profileExists: boolean;
  auditLogId: string;
}

export class FirebaseVerificationServerError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message);
    this.name = 'FirebaseVerificationServerError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function hashIpAddress(ipAddress?: string): string | null {
  if (!ipAddress) return null;
  return createHash('sha256').update(ipAddress).digest('hex');
}

export function extractBearerToken(authorizationHeader?: string): string | null {
  if (!authorizationHeader) return null;
  const [scheme, token] = authorizationHeader.split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  return token.trim();
}

export async function verifyCallerIdToken(authorizationHeader?: string): Promise<DecodedIdToken> {
  const token = extractBearerToken(authorizationHeader);
  if (!token) {
    throw new FirebaseVerificationServerError(
      'Thiếu Bearer token xác thực Firebase Auth.',
      401,
      'MISSING_TOKEN',
    );
  }

  try {
    return await adminAuth.verifyIdToken(token);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Token không hợp lệ.';
    throw new FirebaseVerificationServerError(
      `Xác thực Firebase ID token thất bại: ${message}`,
      401,
      'INVALID_TOKEN',
    );
  }
}

function isIamPermissionError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('7 PERMISSION_DENIED') ||
    msg.includes('insufficient permissions') ||
    msg.includes('403')
  );
}

/**
 * Synchronizes Firebase Auth Custom Claims (`tier`, `isAdmin`, `admin`, `isSuspended`, `activeKycRequestId`)
 * directly from authoritative Firestore state using `firebase-admin`.
 */
export async function syncUserVerificationClaims(
  rawUid: string,
  rawOptions: SyncClaimsOptions = {},
): Promise<SyncClaimsResult> {
  const uid = SafeIdSchema.parse(rawUid);
  const options = SyncClaimsOptionsSchema.parse(rawOptions);

  try {
    const profileRef = adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(uid);
    const adminRef = adminDb.collection(FIRESTORE_COLLECTIONS.ADMINS).doc(uid);

    const [userRecord, profileSnap, adminSnap, activeRequestSnap] = await Promise.all([
      adminAuth.getUser(uid),
      profileRef.get(),
      adminRef.get(),
      adminDb
        .collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS)
        .where('userId', '==', uid)
        .where('status', 'in', ['NOT_STARTED', 'PENDING', 'ACTION_REQUIRED'])
        .limit(1)
        .get(),
    ]);

    const profileData = profileSnap.exists ? profileSnap.data() : undefined;
    const parsedTier = VerificationTierSchema.safeParse(profileData?.verificationTier ?? 0);
    const tier: VerificationTier = parsedTier.success ? parsedTier.data : 0;
    const isSuspended = Boolean(profileData?.isSuspended ?? false);
    const isAdmin = Boolean(
      adminSnap.exists ||
        profileData?.role === 'ADMIN' ||
        (userRecord.emailVerified && userRecord.email === BOOTSTRAPPED_ADMIN_EMAIL),
    );

    const activeKycRequestId =
      !isSuspended && !activeRequestSnap.empty ? activeRequestSnap.docs[0].id : null;

    const existingVersion =
      typeof userRecord.customClaims?.claimsVersion === 'number'
        ? userRecord.customClaims.claimsVersion
        : 0;

    const claims: UserCustomClaims = UserCustomClaimsSchema.parse({
      tier: isSuspended ? 0 : tier,
      isAdmin,
      admin: isAdmin,
      isSuspended,
      activeKycRequestId,
      claimsVersion: existingVersion + 1,
      syncedAt: new Date().toISOString(),
    });

    await adminAuth.setCustomUserClaims(uid, claims);

    const auditLogRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
    const batch = adminDb.batch();

    if (profileSnap.exists) {
      batch.update(profileRef, {
        claimsSyncedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    batch.set(auditLogRef, {
      logId: auditLogRef.id,
      actorId: options.actorId,
      actorRole: options.actorRole,
      actionType: 'SYNC_CUSTOM_CLAIMS',
      targetUserId: uid,
      targetResourcePath: `auth/users/${uid}`,
      summary:
        options.reason ||
        `Đồng bộ Custom Claims: tier=${claims.tier}, isAdmin=${claims.isAdmin}, isSuspended=${claims.isSuspended}`,
      ipHash: hashIpAddress(options.ipAddress),
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();

    return {
      uid,
      claims,
      profileExists: profileSnap.exists,
      auditLogId: auditLogRef.id,
    };
  } catch (error) {
    if (error instanceof FirebaseVerificationServerError) {
      throw error;
    }
    if (isIamPermissionError(error)) {
      throw new FirebaseVerificationServerError(
        'Service account của server chưa có quyền IAM trên dự án Firebase (cần dự án sở hữu có Billing và cấp roles/datastore.user + roles/firebaseauth.admin).',
        403,
        'ADMIN_IAM_REQUIRED',
      );
    }
    const msg = error instanceof Error ? error.message : String(error);
    throw new FirebaseVerificationServerError(
      `Không thể đồng bộ Custom Claims: ${msg}`,
      500,
      'SYNC_CLAIMS_FAILED',
    );
  }
}
