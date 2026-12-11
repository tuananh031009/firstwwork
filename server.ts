import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { z } from 'zod';
import { adminAuth, adminDb, serverFirebaseConfig } from './src/lib/firebase/admin.ts';
import {
  FirebaseVerificationServerError,
  hashIpAddress,
  syncUserVerificationClaims,
  verifyCallerIdToken,
} from './src/lib/firebase/claims.ts';
import { assertJobPostingPermission } from './src/services/jobs/guards.ts';
import {
  cleanupOrphanedKycDocuments,
  createSignedKycUrlAndAudit,
  purgeAllUserKycFiles,
  purgeVerificationRequestDocuments,
} from './src/services/kyc/storageAdmin.ts';
import { computeJobRiskScore } from './src/services/risk/riskEngine.ts';
import { getPublicEmployerBadge } from './src/services/verification/publicBadge.ts';
import {
  ALL_JOB_CATEGORIES,
  AdminUserRevokeBodySchema,
  AdminVerificationReviewBodySchema,
  AuditActionTypeSchema,
  CreateJobPostInputSchema,
  FIELD_LIMITS,
  FIRESTORE_COLLECTIONS,
  JobReportInputSchema,
  LOW_RISK_CATEGORIES,
  PrivacyDeleteRequestBodySchema,
  SafeIdSchema,
  SignedUrlRequestBodySchema,
  Tier1UpgradeInputSchema,
  Tier2SubmitBodySchema,
  Tier3SubmitBodySchema,
  UpdateJobPostInputSchema,
  type VerificationTier,
  type WorkplaceType,
} from './src/types/verification.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SyncClaimsRequestBodySchema = z
  .object({
    targetUserId: SafeIdSchema.optional(),
    reason: z.string().max(300).optional(),
  })
  .strict();

function isIamPermissionDenied(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('7 PERMISSION_DENIED') ||
    msg.includes('insufficient permissions') ||
    msg.includes('403')
  );
}

function maskPhone(phoneNumber?: string | null): string | null {
  if (!phoneNumber) return null;
  const digits = phoneNumber.replace(/\D/g, '');
  if (digits.length < 4) return null;
  return `***${digits.slice(-4)}`;
}

function serializeDocDates(data: Record<string, unknown> | undefined): Record<string, unknown> | null {
  if (!data) return null;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (
      value &&
      typeof value === 'object' &&
      'toDate' in value &&
      typeof (value as { toDate: () => Date }).toDate === 'function'
    ) {
      result[key] = (value as { toDate: () => Date }).toDate().toISOString();
    } else {
      result[key] = value;
    }
  }
  return result;
}

function handleServerRouteError(res: express.Response, error: unknown, fallbackMessage: string) {
  if (error instanceof z.ZodError) {
    res.status(400).json({
      error: error.issues[0]?.message || 'Dữ liệu đầu vào không hợp lệ.',
      code: 'VALIDATION_ERROR',
      issues: error.issues,
    });
    return;
  }
  if (error instanceof FirebaseVerificationServerError) {
    res.status(error.statusCode).json({ error: error.message, code: error.code });
    return;
  }
  if (isIamPermissionDenied(error)) {
    res.status(403).json({
      error:
        'Service account của server chưa được cấp quyền IAM Firestore/Auth trên dự án Firebase (cần roles/datastore.user và roles/firebaseauth.admin).',
      code: 'ADMIN_IAM_REQUIRED',
    });
    return;
  }
  const message = error instanceof Error ? error.message : fallbackMessage;
  res.status(500).json({ error: message || fallbackMessage, code: 'INTERNAL_ERROR' });
}

async function assertTier2Approved(uid: string): Promise<{
  profileData: FirebaseFirestore.DocumentData;
  representativeVerificationId: string;
}> {
  const [profileSnap, identitySnap] = await Promise.all([
    adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(uid).get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.IDENTITY_VERIFICATIONS)
      .where('userId', '==', uid)
      .where('verificationStatus', '==', 'APPROVED')
      .limit(1)
      .get(),
  ]);

  if (!profileSnap.exists) {
    throw new FirebaseVerificationServerError(
      'Bạn cần hoàn thành xác minh Cấp 1 và Cấp 2 trước khi đăng ký xác minh Doanh nghiệp / Cửa hàng.',
      403,
      'TIER2_REQUIRED',
    );
  }

  const profileData = profileSnap.data()!;
  if (profileData.isSuspended) {
    throw new FirebaseVerificationServerError(
      'Tài khoản đang bị tạm giới hạn, không thể gửi yêu cầu xác minh.',
      403,
      'ACCOUNT_SUSPENDED',
    );
  }

  if ((profileData.verificationTier ?? 0) < 2 || identitySnap.empty) {
    throw new FirebaseVerificationServerError(
      'Người đại diện bắt buộc phải hoàn thành và được duyệt Cấp 2 (Cá nhân đã xác minh) trước khi xác minh Cấp 3.',
      403,
      'TIER2_REQUIRED',
    );
  }

  return {
    profileData,
    representativeVerificationId: identitySnap.docs[0].id,
  };
}

export async function createAppServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '128kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      projectId: serverFirebaseConfig.projectId,
      firestoreDatabaseId: serverFirebaseConfig.firestoreDatabaseId,
      storageBucket: serverFirebaseConfig.storageBucket,
    });
  });

  app.get('/api/verification/claims', async (req, res) => {
    try {
      const decoded = await verifyCallerIdToken(req.headers.authorization);
      res.json({
        uid: decoded.uid,
        email: decoded.email ?? null,
        emailVerified: Boolean(decoded.email_verified),
        claims: {
          tier: typeof decoded.tier === 'number' ? decoded.tier : 0,
          isAdmin: Boolean(decoded.isAdmin || decoded.admin),
          admin: Boolean(decoded.admin),
          isSuspended: Boolean(decoded.isSuspended),
          activeKycRequestId:
            typeof decoded.activeKycRequestId === 'string' ? decoded.activeKycRequestId : null,
          claimsVersion: typeof decoded.claimsVersion === 'number' ? decoded.claimsVersion : 0,
          syncedAt: typeof decoded.syncedAt === 'string' ? decoded.syncedAt : null,
        },
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Lỗi kiểm tra claims.');
    }
  });

  app.get('/api/verification/public-badge/:userId', async (req, res) => {
    try {
      const badge = await getPublicEmployerBadge(req.params.userId);
      if (!badge) {
        res.status(404).json({ error: 'Không tìm thấy hồ sơ nhà tuyển dụng.', code: 'NOT_FOUND' });
        return;
      }
      res.json(badge);
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể tải huy hiệu công khai.');
    }
  });

  app.get('/api/verification/me', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const [userRecord, profileSnap, requestsSnap, identitySnap, businessSnap, locationSnap, docsSnap] =
        await Promise.all([
          adminAuth.getUser(caller.uid),
          adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(caller.uid).get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS)
            .where('userId', '==', caller.uid)
            .limit(15)
            .get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.IDENTITY_VERIFICATIONS)
            .where('userId', '==', caller.uid)
            .limit(5)
            .get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.BUSINESS_VERIFICATIONS)
            .where('userId', '==', caller.uid)
            .limit(5)
            .get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.BUSINESS_LOCATIONS)
            .where('userId', '==', caller.uid)
            .limit(5)
            .get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.VERIFICATION_DOCUMENTS)
            .where('userId', '==', caller.uid)
            .limit(20)
            .get(),
        ]);

      const requests = requestsSnap.docs
        .map((d) => serializeDocDates(d.data()))
        .filter((d): d is Record<string, unknown> => d !== null);

      const identities = identitySnap.docs
        .map((d) => serializeDocDates(d.data()))
        .filter((d): d is Record<string, unknown> => d !== null);

      const businesses = businessSnap.docs
        .map((d) => serializeDocDates(d.data()))
        .filter((d): d is Record<string, unknown> => d !== null);

      const locations = locationSnap.docs
        .map((d) => serializeDocDates(d.data()))
        .filter((d): d is Record<string, unknown> => d !== null);

      const documents = docsSnap.docs
        .map((d) => serializeDocDates(d.data()))
        .filter((d): d is Record<string, unknown> => d !== null);

      const tier2Request =
        requests.find((r) => r.targetTier === 2 && r.status !== 'REJECTED') ??
        requests.find((r) => r.targetTier === 2) ??
        null;

      const tier3Request =
        requests.find((r) => r.targetTier === 3 && r.status !== 'REJECTED') ??
        requests.find((r) => r.targetTier === 3) ??
        null;

      const tier3Documents = tier3Request
        ? documents.filter((d) => d.requestId === tier3Request.requestId)
        : [];

      res.json({
        auth: {
          uid: userRecord.uid,
          email: userRecord.email ?? null,
          emailVerified: userRecord.emailVerified,
          phoneVerified: Boolean(userRecord.phoneNumber),
          phoneMasked: maskPhone(userRecord.phoneNumber),
          displayName: userRecord.displayName ?? null,
        },
        profile: profileSnap.exists ? serializeDocDates(profileSnap.data()) : null,
        tier2Request,
        tier3Request,
        identityVerification: identities[0] ?? null,
        businessVerification: businesses[0] ?? null,
        businessLocation: locations[0] ?? null,
        tier3Documents,
        requests,
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể tải trạng thái xác minh từ máy chủ.');
    }
  });

  app.post('/api/verification/sync-claims', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const body = SyncClaimsRequestBodySchema.parse(req.body ?? {});
      const targetUid = body.targetUserId ?? caller.uid;
      const callerIsAdmin = caller.isAdmin === true;

      if (targetUid !== caller.uid && !callerIsAdmin) {
        res.status(403).json({
          error: 'Chỉ Admin mới được đồng bộ Custom Claims cho tài khoản khác.',
          code: 'FORBIDDEN',
        });
        return;
      }

      const result = await syncUserVerificationClaims(targetUid, {
        actorId: caller.uid,
        actorRole: callerIsAdmin ? 'ADMIN' : 'SYSTEM',
        ipAddress: req.ip,
        reason: body.reason,
      });

      res.json(result);
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể đồng bộ claims.');
    }
  });

  app.post('/api/verification/bootstrap-profile', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const profileRef = adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(caller.uid);
      const snap = await profileRef.get();

      if (!snap.exists) {
        const fallbackName =
          typeof caller.name === 'string' && caller.name.trim().length >= 2
            ? caller.name.trim().slice(0, 80)
            : 'Người dùng FirstWork';

        await profileRef.set({
          userId: caller.uid,
          displayName: fallbackName,
          email: caller.email ?? `${caller.uid}@firstwork.local`,
          emailVerified: Boolean(caller.email_verified),
          phoneVerified: Boolean(caller.phone_number),
          phoneMasked: maskPhone(caller.phone_number),
          verificationTier: 0,
          overallStatus: 'UNVERIFIED',
          isSuspended: false,
          suspensionReason: null,
          role: 'USER',
          monthlyLowRiskPostsCount: 0,
          monthlyPostsResetAt: null,
          claimsSyncedAt: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const syncResult = await syncUserVerificationClaims(caller.uid, {
        actorId: caller.uid,
        actorRole: 'SYSTEM',
        ipAddress: req.ip,
        reason: 'Khởi tạo hồ sơ và đồng bộ Custom Claims ban đầu',
      });

      res.json({ initialized: !snap.exists, ...syncResult });
    } catch (error) {
      handleServerRouteError(res, error, 'Lỗi khởi tạo hồ sơ xác minh.');
    }
  });

  app.post('/api/verification/tier1/upgrade', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const body = Tier1UpgradeInputSchema.parse(req.body ?? {});

      const userRecord = await adminAuth.getUser(caller.uid);
      const missingRequirements: string[] = [];

      if (!userRecord.emailVerified) {
        missingRequirements.push('Email chưa được xác thực.');
      }
      if (!userRecord.phoneNumber) {
        missingRequirements.push('Số điện thoại chưa được xác thực qua OTP.');
      }
      if (body.displayName.trim().length < 2) {
        missingRequirements.push('Tên hiển thị cần tối thiểu 2 ký tự.');
      }

      if (missingRequirements.length > 0) {
        res.status(400).json({
          error: missingRequirements.join(' '),
          code: 'TIER1_PREREQUISITES_NOT_MET',
          missingRequirements,
        });
        return;
      }

      const profileRef = adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(caller.uid);
      const profileSnap = await profileRef.get();
      const existingData = profileSnap.exists ? profileSnap.data() : undefined;

      if (existingData?.isSuspended) {
        res.status(403).json({
          error: 'Tài khoản đang bị tạm khóa, không thể nâng cấp.',
          code: 'ACCOUNT_SUSPENDED',
        });
        return;
      }

      const currentTier =
        typeof existingData?.verificationTier === 'number' ? existingData.verificationTier : 0;
      const nextTier = Math.max(currentTier, 1);
      const nextOverallStatus =
        currentTier >= 2 && existingData?.overallStatus
          ? existingData.overallStatus
          : 'BASIC';

      const phoneMasked = maskPhone(userRecord.phoneNumber);
      const batch = adminDb.batch();

      if (!profileSnap.exists) {
        batch.set(profileRef, {
          userId: caller.uid,
          displayName: body.displayName,
          email: userRecord.email ?? `${caller.uid}@firstwork.local`,
          emailVerified: true,
          phoneVerified: true,
          phoneMasked,
          verificationTier: 1,
          overallStatus: 'BASIC',
          isSuspended: false,
          suspensionReason: null,
          role: 'USER',
          monthlyLowRiskPostsCount: 0,
          monthlyPostsResetAt: null,
          claimsSyncedAt: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        batch.update(profileRef, {
          displayName: body.displayName,
          emailVerified: true,
          phoneVerified: true,
          phoneMasked,
          verificationTier: nextTier,
          overallStatus: nextOverallStatus,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const reqRef = adminDb.collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS).doc();
      batch.set(reqRef, {
        requestId: reqRef.id,
        userId: caller.uid,
        targetTier: 1,
        verificationType: 'BASIC_CONTACT',
        status: 'APPROVED',
        providerName: 'MANUAL_CONTROLLED',
        providerTransactionId: `TIER1-${reqRef.id}`,
        submittedAt: FieldValue.serverTimestamp(),
        reviewedAt: FieldValue.serverTimestamp(),
        reviewedBy: 'SYSTEM',
        rejectionReason: null,
        actionRequiredFields: [],
        expiresAt: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      const modRef = adminDb.collection(FIRESTORE_COLLECTIONS.MODERATION_LOGS).doc();
      batch.set(modRef, {
        logId: modRef.id,
        targetType: 'VERIFICATION_REQUEST',
        targetId: reqRef.id,
        subjectUserId: caller.uid,
        actorId: 'SYSTEM',
        action: 'APPROVE',
        previousStatus: currentTier === 0 ? 'UNVERIFIED' : 'BASIC',
        newStatus: 'BASIC',
        reason: 'Hoàn tất xác minh Email + Phone OTP + displayName',
        notes: null,
        createdAt: FieldValue.serverTimestamp(),
      });

      const auditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
      batch.set(auditRef, {
        logId: auditRef.id,
        actorId: caller.uid,
        actorRole: 'SYSTEM',
        actionType: 'APPROVE_TIER',
        targetUserId: caller.uid,
        targetResourcePath: `profiles/${caller.uid}`,
        summary: 'Nâng cấp tài khoản lên Cấp 1 (Basic Account) sau khi xác minh Email & SĐT OTP.',
        ipHash: hashIpAddress(req.ip),
        createdAt: FieldValue.serverTimestamp(),
      });

      await batch.commit();

      if (userRecord.displayName !== body.displayName) {
        await adminAuth.updateUser(caller.uid, { displayName: body.displayName });
      }

      const syncResult = await syncUserVerificationClaims(caller.uid, {
        actorId: caller.uid,
        actorRole: 'SYSTEM',
        ipAddress: req.ip,
        reason: 'Nâng cấp Cấp 1 thành công',
      });

      res.json({
        upgraded: true,
        tier: nextTier,
        overallStatus: nextOverallStatus,
        phoneMasked,
        ...syncResult,
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể nâng cấp lên Cấp 1.');
    }
  });

  app.post('/api/verification/tier2/prepare', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const profileRef = adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(caller.uid);
      const profileSnap = await profileRef.get();

      if (!profileSnap.exists || (profileSnap.data()?.verificationTier ?? 0) < 1) {
        res.status(400).json({
          error: 'Bạn cần hoàn thành Cấp 1 (Email + SĐT OTP + Tên hiển thị) trước khi xác minh danh tính Cấp 2.',
          code: 'TIER1_REQUIRED',
        });
        return;
      }

      const profile = profileSnap.data()!;
      if (profile.isSuspended) {
        res.status(403).json({ error: 'Tài khoản đang bị tạm khóa.', code: 'ACCOUNT_SUSPENDED' });
        return;
      }
      if ((profile.verificationTier ?? 0) >= 2) {
        res.status(400).json({
          error: 'Tài khoản của bạn đã đạt Cấp 2 (hoặc cao hơn).',
          code: 'ALREADY_VERIFIED',
        });
        return;
      }

      const existingReqs = await adminDb
        .collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS)
        .where('userId', '==', caller.uid)
        .where('targetTier', '==', 2)
        .limit(5)
        .get();

      const pendingDoc = existingReqs.docs.find((d) => d.data().status === 'PENDING');
      if (pendingDoc) {
        res.status(409).json({
          error: 'Bạn đang có hồ sơ Cấp 2 chờ kiểm duyệt thủ công.',
          code: 'ALREADY_PENDING',
          requestId: pendingDoc.id,
        });
        return;
      }

      const reusableDoc = existingReqs.docs.find((d) =>
        ['NOT_STARTED', 'ACTION_REQUIRED', 'REVERIFY_REQUIRED'].includes(String(d.data().status)),
      );

      let requestId: string;
      if (reusableDoc) {
        requestId = reusableDoc.id;
      } else {
        const newReqRef = adminDb.collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS).doc();
        requestId = newReqRef.id;
        await newReqRef.set({
          requestId,
          userId: caller.uid,
          targetTier: 2,
          verificationType: 'INDIVIDUAL_KYC',
          status: 'NOT_STARTED',
          providerName: 'MANUAL_CONTROLLED',
          providerTransactionId: null,
          submittedAt: null,
          reviewedAt: null,
          reviewedBy: null,
          rejectionReason: null,
          actionRequiredFields: [],
          expiresAt: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const syncResult = await syncUserVerificationClaims(caller.uid, {
        actorId: caller.uid,
        actorRole: 'SYSTEM',
        ipAddress: req.ip,
        reason: `Cấp phiên tải lên KYC riêng tư cho request ${requestId}`,
      });

      res.json({ requestId, claims: syncResult.claims });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể khởi tạo phiên xác minh Cấp 2.');
    }
  });

  app.post('/api/verification/tier2/submit', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const body = Tier2SubmitBodySchema.parse(req.body ?? {});

      for (const docItem of body.documents) {
        const expectedPrefix = `kyc-private/${caller.uid}/${body.requestId}/`;
        if (!docItem.storagePath.startsWith(expectedPrefix)) {
          res.status(403).json({
            error: 'Đường dẫn tệp không thuộc sở hữu của tài khoản hiện tại.',
            code: 'INVALID_STORAGE_PATH',
          });
          return;
        }
      }

      const profileRef = adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(caller.uid);
      const reqRef = adminDb
        .collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS)
        .doc(body.requestId);

      const [profileSnap, reqSnap] = await Promise.all([profileRef.get(), reqRef.get()]);

      if (!profileSnap.exists || (profileSnap.data()?.verificationTier ?? 0) < 1) {
        res.status(400).json({
          error: 'Yêu cầu đạt Cấp 1 trước khi nộp hồ sơ Cấp 2.',
          code: 'TIER1_REQUIRED',
        });
        return;
      }

      if (profileSnap.data()?.isSuspended) {
        res.status(403).json({
          error: 'Tài khoản đang bị tạm khóa, không thể nộp hồ sơ xác minh.',
          code: 'ACCOUNT_SUSPENDED',
        });
        return;
      }

      if (!reqSnap.exists || reqSnap.data()?.userId !== caller.uid || reqSnap.data()?.targetTier !== 2) {
        res.status(404).json({
          error: 'Không tìm thấy yêu cầu xác minh Cấp 2 hợp lệ.',
          code: 'REQUEST_NOT_FOUND',
        });
        return;
      }

      const currentStatus = String(reqSnap.data()?.status ?? '');
      if (!['NOT_STARTED', 'ACTION_REQUIRED', 'REVERIFY_REQUIRED'].includes(currentStatus)) {
        res.status(409).json({
          error: `Yêu cầu đang ở trạng thái ${currentStatus}, không thể nộp lại.`,
          code: 'INVALID_STATE_TRANSITION',
        });
        return;
      }

      const providerTransactionId = `MANUAL-${body.requestId}`;
      const identityRef = adminDb
        .collection(FIRESTORE_COLLECTIONS.IDENTITY_VERIFICATIONS)
        .doc(`idv_${body.requestId}`);
      const auditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();

      const batch = adminDb.batch();

      batch.set(
        identityRef,
        {
          verificationId: identityRef.id,
          userId: caller.uid,
          requestId: body.requestId,
          fullName: body.fullName,
          dateOfBirthMasked: body.dateOfBirthMasked,
          documentType: body.documentType,
          maskedIdNumber: body.maskedIdNumber,
          nationality: body.nationality,
          verificationStatus: 'PENDING',
          providerName: 'MANUAL_CONTROLLED',
          providerTransactionId,
          livenessPassed: null,
          faceMatchScoreMasked: 'MANUAL_REVIEW',
          verifiedAt: null,
          expiresAt: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      for (const item of body.documents) {
        const docRef = adminDb
          .collection(FIRESTORE_COLLECTIONS.VERIFICATION_DOCUMENTS)
          .doc(`${body.requestId}_${item.documentKind.toLowerCase()}`);
        batch.set(docRef, {
          documentId: docRef.id,
          userId: caller.uid,
          requestId: body.requestId,
          documentKind: item.documentKind,
          storagePath: item.storagePath,
          mimeType: item.mimeType,
          fileSizeBytes: item.fileSizeBytes,
          sha256Checksum: item.sha256Checksum,
          purgeStatus: 'ACTIVE',
          purgedAt: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      batch.update(reqRef, {
        status: 'PENDING',
        providerName: 'MANUAL_CONTROLLED',
        providerTransactionId,
        actionRequiredFields: [],
        rejectionReason: null,
        submittedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      batch.update(profileRef, {
        overallStatus: 'PENDING_KYC',
        updatedAt: FieldValue.serverTimestamp(),
      });

      batch.set(auditRef, {
        logId: auditRef.id,
        actorId: caller.uid,
        actorRole: 'SYSTEM',
        actionType: 'SYNC_CUSTOM_CLAIMS',
        targetUserId: caller.uid,
        targetResourcePath: `verification_requests/${body.requestId}`,
        summary: `Tiếp nhận hồ sơ Cấp 2 (kiểm duyệt thủ công) với 3 tệp riêng tư, mã ${providerTransactionId}.`,
        ipHash: hashIpAddress(req.ip),
        createdAt: FieldValue.serverTimestamp(),
      });

      await batch.commit();

      await syncUserVerificationClaims(caller.uid, {
        actorId: caller.uid,
        actorRole: 'SYSTEM',
        ipAddress: req.ip,
        reason: `Khóa phiên tải lên sau khi nộp hồ sơ ${body.requestId}`,
      });

      res.json({
        requestId: body.requestId,
        providerTransactionId,
        status: 'PENDING',
        reviewMode: 'MANUAL_CONTROLLED',
        notice: 'Đang kiểm duyệt thủ công',
        estimatedReviewHours: 24,
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể lưu hồ sơ xác minh Cấp 2.');
    }
  });

  app.get('/api/verification/tier2/status', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const tx = typeof req.query.tx === 'string' ? req.query.tx : '';
      const snap = await adminDb
        .collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS)
        .where('userId', '==', caller.uid)
        .where('targetTier', '==', 2)
        .limit(5)
        .get();

      const matched =
        snap.docs.find((d) => tx && d.data().providerTransactionId === tx) ?? snap.docs[0];
      if (!matched) {
        res.status(404).json({ error: 'Không tìm thấy giao dịch xác minh.', code: 'NOT_FOUND' });
        return;
      }
      const data = serializeDocDates(matched.data())!;
      res.json({
        providerName: data.providerName,
        providerTransactionId: data.providerTransactionId ?? `MANUAL-${matched.id}`,
        requestId: matched.id,
        status: data.status,
        reviewMode: 'MANUAL_CONTROLLED',
        livenessPassed: null,
        faceMatchScoreMasked: 'MANUAL_REVIEW',
        notice:
          data.status === 'PENDING'
            ? 'Đang kiểm duyệt thủ công'
            : data.status === 'APPROVED'
              ? 'Đã xác minh danh tính cá nhân'
              : data.status === 'ACTION_REQUIRED'
                ? 'Cần bổ sung hoặc chụp lại ảnh rõ nét hơn'
                : 'Đã cập nhật trạng thái',
        estimatedReviewHours: 24,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể kiểm tra trạng thái hồ sơ.');
    }
  });

  /**
   * PHASE 3: TIER 3 PREPARE (Verified Business / Store)
   * Strictly enforces Tier 2 APPROVED prerequisite on Server.
   */
  app.post('/api/verification/tier3/prepare', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const { profileData } = await assertTier2Approved(caller.uid);

      if ((profileData.verificationTier ?? 0) >= 3) {
        res.status(400).json({
          error: 'Tài khoản của bạn đã đạt Cấp 3 (Doanh nghiệp / Cửa hàng đã xác minh).',
          code: 'ALREADY_VERIFIED',
        });
        return;
      }

      const existingReqs = await adminDb
        .collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS)
        .where('userId', '==', caller.uid)
        .where('targetTier', '==', 3)
        .limit(5)
        .get();

      const pendingDoc = existingReqs.docs.find((d) => d.data().status === 'PENDING');
      if (pendingDoc) {
        res.status(409).json({
          error: 'Hồ sơ Cấp 3 của bạn đang chờ kiểm duyệt.',
          code: 'ALREADY_PENDING',
          requestId: pendingDoc.id,
        });
        return;
      }

      const reusableDoc = existingReqs.docs.find((d) =>
        ['NOT_STARTED', 'ACTION_REQUIRED', 'REVERIFY_REQUIRED'].includes(String(d.data().status)),
      );

      let requestId: string;
      if (reusableDoc) {
        requestId = reusableDoc.id;
      } else {
        const newReqRef = adminDb.collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS).doc();
        requestId = newReqRef.id;
        await newReqRef.set({
          requestId,
          userId: caller.uid,
          targetTier: 3,
          verificationType: 'BUSINESS_KYB',
          status: 'NOT_STARTED',
          providerName: 'MANUAL_CONTROLLED',
          providerTransactionId: null,
          submittedAt: null,
          reviewedAt: null,
          reviewedBy: null,
          rejectionReason: null,
          actionRequiredFields: [],
          expiresAt: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const syncResult = await syncUserVerificationClaims(caller.uid, {
        actorId: caller.uid,
        actorRole: 'SYSTEM',
        ipAddress: req.ip,
        reason: `Cấp phiên tải lên KYB Cấp 3 cho request ${requestId}`,
      });

      res.json({ requestId, claims: syncResult.claims });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể khởi tạo phiên xác minh Cấp 3.');
    }
  });

  /**
   * PHASE 3: TIER 3 SUBMIT
   * Supports initial submission AND partial ACTION_REQUIRED resubmission without forcing re-entry of unchanged fields.
   */
  app.post('/api/verification/tier3/submit', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const { representativeVerificationId } = await assertTier2Approved(caller.uid);
      const body = Tier3SubmitBodySchema.parse(req.body ?? {});

      for (const docItem of body.documents) {
        const expectedPrefix = `kyc-private/${caller.uid}/${body.requestId}/`;
        if (!docItem.storagePath.startsWith(expectedPrefix)) {
          res.status(403).json({
            error: 'Đường dẫn tệp không thuộc sở hữu của tài khoản hiện tại.',
            code: 'INVALID_STORAGE_PATH',
          });
          return;
        }
      }

      const profileRef = adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(caller.uid);
      const reqRef = adminDb
        .collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS)
        .doc(body.requestId);
      const businessRef = adminDb
        .collection(FIRESTORE_COLLECTIONS.BUSINESS_VERIFICATIONS)
        .doc(`biz_${body.requestId}`);
      const locationRef = adminDb
        .collection(FIRESTORE_COLLECTIONS.BUSINESS_LOCATIONS)
        .doc(`loc_${body.requestId}`);

      const [reqSnap, existingBizSnap, existingLocSnap, existingDocsSnap] = await Promise.all([
        reqRef.get(),
        businessRef.get(),
        locationRef.get(),
        adminDb
          .collection(FIRESTORE_COLLECTIONS.VERIFICATION_DOCUMENTS)
          .where('requestId', '==', body.requestId)
          .where('userId', '==', caller.uid)
          .get(),
      ]);

      if (!reqSnap.exists || reqSnap.data()?.userId !== caller.uid || reqSnap.data()?.targetTier !== 3) {
        res.status(404).json({
          error: 'Không tìm thấy yêu cầu xác minh Cấp 3 hợp lệ.',
          code: 'REQUEST_NOT_FOUND',
        });
        return;
      }

      const reqData = reqSnap.data()!;
      const currentStatus = String(reqData.status ?? '');
      if (!['NOT_STARTED', 'ACTION_REQUIRED', 'REVERIFY_REQUIRED'].includes(currentStatus)) {
        res.status(409).json({
          error: `Yêu cầu Cấp 3 đang ở trạng thái ${currentStatus}, không thể nộp lại.`,
          code: 'INVALID_STATE_TRANSITION',
        });
        return;
      }

      const isActionResubmit = currentStatus === 'ACTION_REQUIRED';
      const actionFields = Array.isArray(reqData.actionRequiredFields)
        ? reqData.actionRequiredFields.map(String)
        : [];
      const existingBiz = existingBizSnap.exists ? existingBizSnap.data()! : {};
      const existingLoc = existingLocSnap.exists ? existingLocSnap.data()! : {};

      const mergedBusinessName =
        !isActionResubmit || actionFields.includes('businessName')
          ? (body.businessName ?? existingBiz.businessName)
          : existingBiz.businessName;
      const mergedContactPhoneMasked =
        !isActionResubmit || actionFields.includes('contactPhoneMasked')
          ? (body.contactPhoneMasked ?? existingBiz.contactPhoneMasked)
          : existingBiz.contactPhoneMasked;
      const mergedIndustryCategory =
        !isActionResubmit || actionFields.includes('industryCategory')
          ? (body.industryCategory ?? existingBiz.industryCategory)
          : existingBiz.industryCategory;
      const mergedAllowedJobCategories =
        !isActionResubmit || actionFields.includes('allowedJobCategories') || actionFields.includes('industryCategory')
          ? (body.allowedJobCategories ?? existingBiz.allowedJobCategories)
          : existingBiz.allowedJobCategories;
      const mergedHasLicense =
        !isActionResubmit || actionFields.includes('hasBusinessLicense') || actionFields.includes('BUSINESS_LICENSE')
          ? (body.hasBusinessLicense ?? existingBiz.hasBusinessLicense ?? body.entityType === 'ENTERPRISE')
          : Boolean(existingBiz.hasBusinessLicense);
      const mergedRegMasked =
        !isActionResubmit || actionFields.includes('registrationNumberMasked')
          ? (body.registrationNumberMasked !== undefined
              ? body.registrationNumberMasked
              : existingBiz.registrationNumberMasked ?? null)
          : (existingBiz.registrationNumberMasked ?? null);
      const mergedTaxMasked =
        !isActionResubmit || actionFields.includes('taxCodeMasked')
          ? (body.taxCodeMasked !== undefined ? body.taxCodeMasked : existingBiz.taxCodeMasked ?? null)
          : (existingBiz.taxCodeMasked ?? null);

      const mergedPublicAddress =
        !isActionResubmit || actionFields.includes('publicAddress')
          ? (body.publicAddress ?? existingLoc.publicAddress)
          : existingLoc.publicAddress;
      const mergedInternalAddress =
        !isActionResubmit || actionFields.includes('internalFullAddress')
          ? (body.internalFullAddress ?? existingLoc.internalFullAddress)
          : existingLoc.internalFullAddress;

      if (
        !mergedBusinessName ||
        !mergedContactPhoneMasked ||
        !mergedIndustryCategory ||
        !Array.isArray(mergedAllowedJobCategories) ||
        mergedAllowedJobCategories.length === 0 ||
        !mergedPublicAddress ||
        !mergedInternalAddress
      ) {
        res.status(400).json({
          error: 'Vui lòng điền đầy đủ Tên cơ sở, Ngành nghề, Địa chỉ hoạt động và SĐT liên hệ.',
          code: 'MISSING_BUSINESS_FIELDS',
        });
        return;
      }

      if (body.entityType === 'ENTERPRISE' && !mergedRegMasked && !mergedTaxMasked) {
        res.status(400).json({
          error: 'Doanh nghiệp (ENTERPRISE) bắt buộc cung cấp Mã số doanh nghiệp hoặc Mã số thuế.',
          code: 'ENTERPRISE_REGISTRATION_REQUIRED',
        });
        return;
      }

      const presentKinds = new Set<string>(
        existingDocsSnap.docs.map((d) => String(d.data().documentKind)),
      );
      for (const docItem of body.documents) {
        if (isActionResubmit && actionFields.length > 0 && !actionFields.includes(docItem.documentKind)) {
          continue;
        }
        presentKinds.add(docItem.documentKind);
      }

      if (!presentKinds.has('STOREFRONT_PHOTO') || !presentKinds.has('INTERIOR_PHOTO')) {
        res.status(400).json({
          error: 'Bắt buộc có Ảnh mặt tiền thấy rõ bảng hiệu và Ảnh không gian làm việc bên trong.',
          code: 'REQUIRED_BUSINESS_PHOTOS_MISSING',
        });
        return;
      }
      if (body.entityType === 'ENTERPRISE' && !presentKinds.has('BUSINESS_LICENSE')) {
        res.status(400).json({
          error: 'Loại hình Doanh nghiệp (ENTERPRISE) bắt buộc tải lên Giấy phép ĐKKD.',
          code: 'BUSINESS_LICENSE_REQUIRED',
        });
        return;
      }
      if (
        body.submitterRole === 'AUTHORIZED_REPRESENTATIVE' &&
        !presentKinds.has('AUTHORIZATION_LETTER')
      ) {
        res.status(400).json({
          error: 'Người được ủy quyền bắt buộc tải lên Giấy ủy quyền hợp lệ.',
          code: 'AUTHORIZATION_LETTER_REQUIRED',
        });
        return;
      }

      const providerTransactionId = `KYB-${body.requestId}`;
      const auditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
      const batch = adminDb.batch();

      batch.set(
        businessRef,
        {
          businessId: businessRef.id,
          userId: caller.uid,
          requestId: body.requestId,
          representativeVerificationId,
          entityType: body.entityType,
          submitterRole: body.submitterRole,
          businessName: mergedBusinessName,
          contactPhoneMasked: mergedContactPhoneMasked,
          taxCodeMasked: mergedTaxMasked,
          registrationNumberMasked: mergedRegMasked,
          industryCategory: mergedIndustryCategory,
          allowedJobCategories: mergedAllowedJobCategories,
          hasBusinessLicense: Boolean(mergedHasLicense || presentKinds.has('BUSINESS_LICENSE')),
          verificationStatus: 'PENDING',
          verifiedAt: null,
          createdAt: existingBizSnap.exists
            ? existingBiz.createdAt
            : FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      batch.set(
        locationRef,
        {
          locationId: locationRef.id,
          businessId: businessRef.id,
          userId: caller.uid,
          publicAddress: mergedPublicAddress,
          internalFullAddress: mergedInternalAddress,
          latitude: body.latitude ?? existingLoc.latitude ?? 10.7769,
          longitude: body.longitude ?? existingLoc.longitude ?? 106.7009,
          isPrimary: true,
          verificationStatus: 'PENDING',
          createdAt: existingLocSnap.exists
            ? existingLoc.createdAt
            : FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      for (const item of body.documents) {
        if (isActionResubmit && actionFields.length > 0 && !actionFields.includes(item.documentKind)) {
          continue;
        }
        const docRef = adminDb
          .collection(FIRESTORE_COLLECTIONS.VERIFICATION_DOCUMENTS)
          .doc(`${body.requestId}_${item.documentKind.toLowerCase()}`);
        batch.set(docRef, {
          documentId: docRef.id,
          userId: caller.uid,
          requestId: body.requestId,
          documentKind: item.documentKind,
          storagePath: item.storagePath,
          mimeType: item.mimeType,
          fileSizeBytes: item.fileSizeBytes,
          sha256Checksum: item.sha256Checksum,
          purgeStatus: 'ACTIVE',
          purgedAt: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      batch.update(reqRef, {
        status: 'PENDING',
        providerName: 'MANUAL_CONTROLLED',
        providerTransactionId,
        actionRequiredFields: [],
        rejectionReason: null,
        submittedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      batch.update(profileRef, {
        overallStatus: 'PENDING_KYC',
        updatedAt: FieldValue.serverTimestamp(),
      });

      batch.set(auditRef, {
        logId: auditRef.id,
        actorId: caller.uid,
        actorRole: 'SYSTEM',
        actionType: 'SYNC_CUSTOM_CLAIMS',
        targetUserId: caller.uid,
        targetResourcePath: `verification_requests/${body.requestId}`,
        summary: isActionResubmit
          ? `Nộp bổ sung hồ sơ Cấp 3 (${body.documents.length} tệp cập nhật), mã ${providerTransactionId}.`
          : `Tiếp nhận hồ sơ xác minh Doanh nghiệp/Cửa hàng Cấp 3, mã ${providerTransactionId}.`,
        ipHash: hashIpAddress(req.ip),
        createdAt: FieldValue.serverTimestamp(),
      });

      await batch.commit();

      await syncUserVerificationClaims(caller.uid, {
        actorId: caller.uid,
        actorRole: 'SYSTEM',
        ipAddress: req.ip,
        reason: `Khóa phiên tải lên sau khi nộp hồ sơ Cấp 3 ${body.requestId}`,
      });

      res.json({
        requestId: body.requestId,
        providerTransactionId,
        status: 'PENDING',
        notice: 'Đang kiểm duyệt thủ công hồ sơ Doanh nghiệp / Cửa hàng',
        estimatedReviewHours: 24,
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể lưu hồ sơ xác minh Cấp 3.');
    }
  });

  /**
   * PHASE 4: JOB POSTING GUARDS, RISK ENGINE, COMMUNITY REPORTS & ADMIN QUEUE
   */
  const AdminModerateJobBodySchema = z
    .object({
      action: z.enum(['APPROVE', 'REJECT']),
      reason: z.string().trim().min(5).max(500).optional(),
    })
    .strict();

  async function loadAuthorGuardContext(uid: string) {
    const [profileSnap, businessSnap] = await Promise.all([
      adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(uid).get(),
      adminDb
        .collection(FIRESTORE_COLLECTIONS.BUSINESS_VERIFICATIONS)
        .where('userId', '==', uid)
        .where('verificationStatus', '==', 'APPROVED')
        .limit(1)
        .get(),
    ]);

    const profileData = profileSnap.exists ? profileSnap.data()! : null;
    const approvedBusiness = !businessSnap.empty ? businessSnap.docs[0].data() : null;
    return { profileSnap, profileData, approvedBusiness };
  }

  async function countActiveAuthorReports(authorUid: string): Promise<number> {
    const reportsSnap = await adminDb
      .collection(FIRESTORE_COLLECTIONS.USER_REPORTS)
      .where('reportedUserId', '==', authorUid)
      .limit(25)
      .get();

    return reportsSnap.docs.filter((d) => String(d.data().status) !== 'DISMISSED').length;
  }

  async function requireAdminMiddleware(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      if (caller.isAdmin !== true) {
        res.status(403).json({
          error: 'Truy cập bị từ chối: Yêu cầu Custom Claim isAdmin === true.',
          code: 'ADMIN_CLAIM_REQUIRED',
        });
        return;
      }
      (req as express.Request & { adminCaller?: DecodedIdToken }).adminCaller = caller;
      next();
    } catch (error) {
      handleServerRouteError(res, error, 'Xác thực quyền Admin thất bại.');
    }
  }

  // Enforce isAdmin === true on /admin HTTP API probes while letting browser HTML load the SPA /admin guard
  app.use('/admin', async (req, res, next) => {
    const accept = String(req.headers.accept ?? '');
    const wantsJsonOrProbe =
      Boolean(req.headers.authorization) || (accept.includes('application/json') && !accept.includes('text/html'));
    if (!wantsJsonOrProbe) {
      next();
      return;
    }
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      if (caller.isAdmin !== true) {
        res.status(403).json({
          error: 'Truy cập bị từ chối: Yêu cầu Custom Claim isAdmin === true.',
          code: 'ADMIN_CLAIM_REQUIRED',
        });
        return;
      }
      next();
    } catch (error) {
      handleServerRouteError(res, error, 'Truy cập tuyến đường /admin bị từ chối.');
    }
  });

  app.use('/api/admin', requireAdminMiddleware);

  app.get('/api/jobs/public', async (_req, res) => {
    try {
      const jobsSnap = await adminDb
        .collection(FIRESTORE_COLLECTIONS.JOB_POSTS)
        .where('status', '==', 'PUBLISHED')
        .limit(30)
        .get();

      const rawJobs = jobsSnap.docs
        .map((d) => serializeDocDates(d.data()))
        .filter((d): d is Record<string, unknown> => d !== null);

      const authorIds = Array.from(
        new Set(rawJobs.map((j) => String(j.authorUserId)).filter(Boolean)),
      );
      const badgeEntries = await Promise.all(
        authorIds.map(async (uid) => [uid, await getPublicEmployerBadge(uid).catch(() => null)] as const),
      );
      const badgeMap = new Map(badgeEntries);

      const jobs = rawJobs
        .map(
          (job): Record<string, unknown> => ({
            ...job,
            employerBadge: badgeMap.get(String(job.authorUserId)) ?? null,
          }),
        )
        .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));

      res.json({ jobs });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể tải danh sách tin tuyển dụng công khai.');
    }
  });

  app.get('/api/jobs/mine', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const [{ profileData, approvedBusiness }, jobsSnap, assessmentsSnap] = await Promise.all([
        loadAuthorGuardContext(caller.uid),
        adminDb
          .collection(FIRESTORE_COLLECTIONS.JOB_POSTS)
          .where('authorUserId', '==', caller.uid)
          .limit(40)
          .get(),
        adminDb
          .collection(FIRESTORE_COLLECTIONS.JOB_RISK_ASSESSMENTS)
          .where('authorUserId', '==', caller.uid)
          .limit(60)
          .get(),
      ]);

      const assessmentMap = new Map<string, Record<string, unknown>>();
      for (const docSnap of assessmentsSnap.docs) {
        const serialized = serializeDocDates(docSnap.data());
        if (serialized) {
          assessmentMap.set(docSnap.id, serialized);
        }
      }

      const jobs = jobsSnap.docs
        .map((d): Record<string, unknown> | null => {
          const serialized = serializeDocDates(d.data());
          if (!serialized) return null;
          const assessmentId =
            typeof serialized.lastAssessmentId === 'string' ? serialized.lastAssessmentId : null;
          return {
            ...serialized,
            riskAssessment: assessmentId ? (assessmentMap.get(assessmentId) ?? null) : null,
          };
        })
        .filter((d): d is Record<string, unknown> => d !== null)
        .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));

      const guardPreview = assertJobPostingPermission({
        profile: profileData
          ? {
              verificationTier:
                typeof profileData.verificationTier === 'number' ? profileData.verificationTier : 0,
              isSuspended: false,
              monthlyLowRiskPostsCount:
                typeof profileData.monthlyLowRiskPostsCount === 'number'
                  ? profileData.monthlyLowRiskPostsCount
                  : 0,
              monthlyPostsResetAt: profileData.monthlyPostsResetAt,
            }
          : null,
        businessVerification: approvedBusiness
          ? {
              verificationStatus: String(approvedBusiness.verificationStatus),
              allowedJobCategories: Array.isArray(approvedBusiness.allowedJobCategories)
                ? approvedBusiness.allowedJobCategories.map(String)
                : [],
            }
          : null,
        intent: 'SAVE_DRAFT',
        jobCategory: LOW_RISK_CATEGORIES[0],
      });

      res.json({
        permissions: {
          tier: guardPreview.tier,
          isSuspended: Boolean(profileData?.isSuspended),
          monthlyLowRiskPostsCount: guardPreview.effectiveMonthlyCount,
          monthlyLowRiskPostsLimit: FIELD_LIMITS.TIER_2_MONTHLY_LOW_RISK_LIMIT,
          lowRiskCategories: LOW_RISK_CATEGORIES,
          approvedBusinessCategories: Array.isArray(approvedBusiness?.allowedJobCategories)
            ? approvedBusiness.allowedJobCategories
            : [],
          hasApprovedBusiness: Boolean(approvedBusiness),
        },
        jobs,
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể tải danh sách bài đăng của bạn.');
    }
  });

  app.get('/api/jobs/:jobId', async (req, res) => {
    try {
      const jobId = SafeIdSchema.parse(req.params.jobId);
      const jobSnap = await adminDb.collection(FIRESTORE_COLLECTIONS.JOB_POSTS).doc(jobId).get();
      if (!jobSnap.exists) {
        res.status(404).json({ error: 'Không tìm thấy tin tuyển dụng này.', code: 'JOB_NOT_FOUND' });
        return;
      }

      const rawJob = serializeDocDates(jobSnap.data());
      if (!rawJob) {
        res.status(404).json({ error: 'Không tìm thấy tin tuyển dụng này.', code: 'JOB_NOT_FOUND' });
        return;
      }

      const status = String(rawJob.status ?? '');
      const authorUserId = String(rawJob.authorUserId ?? '');
      let callerUid: string | null = null;
      let callerIsAdmin = false;

      if (req.headers.authorization?.startsWith('Bearer ')) {
        try {
          const caller = await verifyCallerIdToken(req.headers.authorization);
          callerUid = caller.uid;
          callerIsAdmin = caller.isAdmin === true;
        } catch {
          // Public read falls back to unauthenticated if status is PUBLISHED
        }
      }

      const canViewPrivate = Boolean(callerIsAdmin || (callerUid && callerUid === authorUserId));
      if (status !== 'PUBLISHED' && !canViewPrivate) {
        res.status(403).json({
          error: 'Tin tuyển dụng này chưa được công khai hoặc đang tạm ẩn để kiểm duyệt.',
          code: 'JOB_NOT_PUBLIC',
        });
        return;
      }

      const [employerBadge, assessmentSnap] = await Promise.all([
        getPublicEmployerBadge(authorUserId).catch(() => null),
        canViewPrivate && typeof rawJob.lastAssessmentId === 'string'
          ? adminDb
              .collection(FIRESTORE_COLLECTIONS.JOB_RISK_ASSESSMENTS)
              .doc(rawJob.lastAssessmentId)
              .get()
          : Promise.resolve(null),
      ]);

      const riskAssessment =
        assessmentSnap && assessmentSnap.exists ? serializeDocDates(assessmentSnap.data()) : null;

      res.json({
        job: {
          ...rawJob,
          employerBadge,
          riskAssessment,
        },
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể tải chi tiết tin tuyển dụng.');
    }
  });

  app.post('/api/jobs', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const body = CreateJobPostInputSchema.parse(req.body ?? {});

      if (!ALL_JOB_CATEGORIES.includes(body.jobCategory)) {
        res.status(400).json({
          error: 'Danh mục công việc không nằm trong danh sách ngành nghề chuẩn của FirstWork.',
          code: 'INVALID_JOB_CATEGORY',
        });
        return;
      }

      const { profileSnap, profileData, approvedBusiness } = await loadAuthorGuardContext(
        caller.uid,
      );

      const perm = assertJobPostingPermission({
        profile: profileData
          ? {
              verificationTier:
                typeof profileData.verificationTier === 'number' ? profileData.verificationTier : 0,
              isSuspended: Boolean(profileData.isSuspended),
              monthlyLowRiskPostsCount:
                typeof profileData.monthlyLowRiskPostsCount === 'number'
                  ? profileData.monthlyLowRiskPostsCount
                  : 0,
              monthlyPostsResetAt: profileData.monthlyPostsResetAt,
            }
          : null,
        businessVerification: approvedBusiness
          ? {
              verificationStatus: String(approvedBusiness.verificationStatus),
              allowedJobCategories: Array.isArray(approvedBusiness.allowedJobCategories)
                ? approvedBusiness.allowedJobCategories.map(String)
                : [],
            }
          : null,
        intent: body.intent,
        jobCategory: body.jobCategory,
      });

      const jobRef = adminDb.collection(FIRESTORE_COLLECTIONS.JOB_POSTS).doc();
      const batch = adminDb.batch();

      if (body.intent === 'SAVE_DRAFT') {
        const draftDoc = {
          jobId: jobRef.id,
          authorUserId: caller.uid,
          authorTierAtSubmission: perm.tier,
          title: body.title,
          description: body.description,
          taskDetails: body.taskDetails,
          jobCategory: body.jobCategory,
          workplaceType: body.workplaceType,
          workplaceAddress: body.workplaceAddress,
          isRemote: body.isRemote,
          hourlyWageVnd: body.hourlyWageVnd,
          status: 'DRAFT',
          editCountLast24h: 0,
          lastEditedAt: null,
          editWindowResetAt: null,
          distinctReporterCount: 0,
          riskScore: null,
          lastAssessmentId: null,
          moderationNote: null,
          publishedAt: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };

        batch.set(jobRef, draftDoc);
        await batch.commit();

        const created = await jobRef.get();
        res.status(201).json({
          job: serializeDocDates(created.data()),
          assessment: null,
        });
        return;
      }

      const activeReportCount = await countActiveAuthorReports(caller.uid);
      const riskResult = computeJobRiskScore({
        title: body.title,
        description: body.description,
        taskDetails: body.taskDetails,
        jobCategory: body.jobCategory,
        workplaceType: body.workplaceType,
        workplaceAddress: body.workplaceAddress,
        isRemote: body.isRemote,
        hourlyWageVnd: body.hourlyWageVnd,
        editCountLast24h: 0,
        activeReportCount,
        authorTier: perm.tier,
        authorIsTrustedTier3: perm.isTrustedTier3 && activeReportCount === 0,
      });

      const assessmentRef = adminDb.collection(FIRESTORE_COLLECTIONS.JOB_RISK_ASSESSMENTS).doc();

      batch.set(jobRef, {
        jobId: jobRef.id,
        authorUserId: caller.uid,
        authorTierAtSubmission: perm.tier,
        title: body.title,
        description: body.description,
        taskDetails: body.taskDetails,
        jobCategory: body.jobCategory,
        workplaceType: body.workplaceType,
        workplaceAddress: body.workplaceAddress,
        isRemote: body.isRemote,
        hourlyWageVnd: body.hourlyWageVnd,
        status: riskResult.targetStatus,
        editCountLast24h: 0,
        lastEditedAt: null,
        editWindowResetAt: null,
        distinctReporterCount: 0,
        riskScore: riskResult.riskScore,
        lastAssessmentId: assessmentRef.id,
        moderationNote: riskResult.moderationNote,
        publishedAt: riskResult.targetStatus === 'PUBLISHED' ? FieldValue.serverTimestamp() : null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      batch.set(assessmentRef, {
        assessmentId: assessmentRef.id,
        jobId: jobRef.id,
        authorUserId: caller.uid,
        authorTierAtSubmission: perm.tier,
        jobRiskCategory: riskResult.jobRiskCategory,
        riskScore: riskResult.riskScore,
        violationFlags: riskResult.violationFlags,
        triggeredRules: riskResult.triggeredRules,
        hasPersonalSafetyThreat: riskResult.hasPersonalSafetyThreat,
        systemDecision: riskResult.systemDecision,
        assessedBy: 'RISK_ENGINE_V1',
        reviewedBy: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (perm.tier === 2 && profileSnap.exists) {
        const nextMonthlyCount = perm.effectiveMonthlyCount + 1;
        batch.update(profileSnap.ref, {
          monthlyLowRiskPostsCount: nextMonthlyCount,
          monthlyPostsResetAt: perm.needsMonthlyReset
            ? FieldValue.serverTimestamp()
            : profileData?.monthlyPostsResetAt ?? FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (riskResult.accountWarningRequired) {
        const alertRef = adminDb.collection(FIRESTORE_COLLECTIONS.ADMIN_ALERTS).doc();
        batch.set(alertRef, {
          alertId: alertRef.id,
          alertType: riskResult.hasPersonalSafetyThreat
            ? 'PERSONAL_SAFETY_THREAT'
            : 'HIGH_RISK_JOB_REJECTED',
          severity: riskResult.hasPersonalSafetyThreat ? 'CRITICAL' : 'HIGH',
          targetType: 'JOB_POST',
          targetId: jobRef.id,
          targetUserId: caller.uid,
          distinctReportCount: activeReportCount,
          summary: riskResult.moderationNote ?? 'Bài đăng bị Risk Engine chặn tự động.',
          status: 'OPEN',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        const modRef = adminDb.collection(FIRESTORE_COLLECTIONS.MODERATION_LOGS).doc();
        batch.set(modRef, {
          logId: modRef.id,
          targetType: 'JOB_POST',
          targetId: jobRef.id,
          subjectUserId: caller.uid,
          actorId: 'RISK_ENGINE_V1',
          action: 'REJECT',
          previousStatus: 'NOT_STARTED',
          newStatus: 'REJECTED',
          reason: riskResult.moderationNote,
          notes: `triggeredRules=${riskResult.triggeredRules.map((r) => r.ruleCode).join(',')}`,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      const auditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
      batch.set(auditRef, {
        logId: auditRef.id,
        actorId: caller.uid,
        actorRole: 'SYSTEM',
        actionType: 'SYNC_CUSTOM_CLAIMS',
        targetUserId: caller.uid,
        targetResourcePath: `job_posts/${jobRef.id}`,
        summary: `Risk Engine chấm điểm ${riskResult.riskScore}/100 -> ${riskResult.targetStatus} (${riskResult.systemDecision}).`,
        ipHash: hashIpAddress(req.ip),
        createdAt: FieldValue.serverTimestamp(),
      });

      await batch.commit();

      const [createdJobSnap, createdAssessmentSnap] = await Promise.all([
        jobRef.get(),
        assessmentRef.get(),
      ]);

      res.status(201).json({
        job: serializeDocDates(createdJobSnap.data()),
        assessment: serializeDocDates(createdAssessmentSnap.data()),
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể tạo bài đăng tuyển dụng.');
    }
  });

  app.patch('/api/jobs/:jobId', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const jobId = SafeIdSchema.parse(req.params.jobId);
      const body = UpdateJobPostInputSchema.parse(req.body ?? {});

      const jobRef = adminDb.collection(FIRESTORE_COLLECTIONS.JOB_POSTS).doc(jobId);
      const jobSnap = await jobRef.get();

      if (!jobSnap.exists || jobSnap.data()?.authorUserId !== caller.uid) {
        res.status(404).json({
          error: 'Không tìm thấy bài tuyển dụng thuộc sở hữu của bạn.',
          code: 'JOB_NOT_FOUND',
        });
        return;
      }

      const existingJob = jobSnap.data()!;
      const existingStatus = String(existingJob.status);
      if (existingStatus === 'REJECTED' || existingStatus === 'HIDDEN_UNDER_REVIEW') {
        res.status(409).json({
          error: `Bài đăng đang ở trạng thái ${existingStatus}, không thể tự chỉnh sửa. Vui lòng liên hệ kiểm duyệt viên.`,
          code: 'JOB_LOCKED_FOR_REVIEW',
        });
        return;
      }

      const mergedTitle = body.title ?? String(existingJob.title);
      const mergedDescription = body.description ?? String(existingJob.description);
      const mergedTaskDetails = body.taskDetails ?? String(existingJob.taskDetails);
      const mergedCategory = body.jobCategory ?? String(existingJob.jobCategory);
      const mergedWorkplaceType = (body.workplaceType ?? existingJob.workplaceType) as WorkplaceType;
      const mergedWorkplaceAddress = body.workplaceAddress ?? String(existingJob.workplaceAddress);
      const mergedIsRemote = body.isRemote ?? Boolean(existingJob.isRemote);
      const mergedHourlyWageVnd =
        body.hourlyWageVnd ?? Number(existingJob.hourlyWageVnd ?? 0);

      if (!ALL_JOB_CATEGORIES.includes(mergedCategory)) {
        res.status(400).json({
          error: 'Danh mục công việc không hợp lệ.',
          code: 'INVALID_JOB_CATEGORY',
        });
        return;
      }

      const nextIntent =
        body.intent ?? (existingStatus === 'DRAFT' ? 'SAVE_DRAFT' : 'SUBMIT_FOR_APPROVAL');

      if (existingStatus !== 'DRAFT' && nextIntent === 'SAVE_DRAFT') {
        res.status(400).json({
          error: 'Bài đăng đã gửi duyệt hoặc đã công khai không thể đưa ngược về DRAFT.',
          code: 'INVALID_STATE_TRANSITION',
        });
        return;
      }

      const { profileSnap, profileData, approvedBusiness } = await loadAuthorGuardContext(
        caller.uid,
      );

      const perm = assertJobPostingPermission({
        profile: profileData
          ? {
              verificationTier:
                typeof profileData.verificationTier === 'number' ? profileData.verificationTier : 0,
              isSuspended: Boolean(profileData.isSuspended),
              monthlyLowRiskPostsCount:
                typeof profileData.monthlyLowRiskPostsCount === 'number'
                  ? profileData.monthlyLowRiskPostsCount
                  : 0,
              monthlyPostsResetAt: profileData.monthlyPostsResetAt,
            }
          : null,
        businessVerification: approvedBusiness
          ? {
              verificationStatus: String(approvedBusiness.verificationStatus),
              allowedJobCategories: Array.isArray(approvedBusiness.allowedJobCategories)
                ? approvedBusiness.allowedJobCategories.map(String)
                : [],
            }
          : null,
        intent: nextIntent,
        jobCategory: mergedCategory,
        isUpdatingExistingNonDraft: existingStatus !== 'DRAFT',
      });

      const contentChanged =
        mergedTitle !== existingJob.title ||
        mergedDescription !== existingJob.description ||
        mergedTaskDetails !== existingJob.taskDetails ||
        mergedCategory !== existingJob.jobCategory ||
        mergedWorkplaceType !== existingJob.workplaceType ||
        mergedWorkplaceAddress !== existingJob.workplaceAddress ||
        mergedIsRemote !== existingJob.isRemote ||
        mergedHourlyWageVnd !== existingJob.hourlyWageVnd;

      const now = new Date();
      const existingResetTs =
        existingJob.editWindowResetAt &&
        typeof existingJob.editWindowResetAt === 'object' &&
        'toDate' in existingJob.editWindowResetAt
          ? (existingJob.editWindowResetAt as { toDate: () => Date }).toDate()
          : null;

      let nextEditCount = Number(existingJob.editCountLast24h ?? 0);
      let nextEditResetAt: Date =
        existingResetTs && existingResetTs.getTime() > now.getTime()
          ? existingResetTs
          : new Date(now.getTime() + 24 * 60 * 60 * 1000);

      if (contentChanged) {
        if (!existingResetTs || existingResetTs.getTime() <= now.getTime()) {
          nextEditCount = 1;
          nextEditResetAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        } else {
          nextEditCount += 1;
        }
      }

      const batch = adminDb.batch();

      if (nextIntent === 'SAVE_DRAFT') {
        batch.update(jobRef, {
          title: mergedTitle,
          description: mergedDescription,
          taskDetails: mergedTaskDetails,
          jobCategory: mergedCategory,
          workplaceType: mergedWorkplaceType,
          workplaceAddress: mergedWorkplaceAddress,
          isRemote: mergedIsRemote,
          hourlyWageVnd: mergedHourlyWageVnd,
          editCountLast24h: nextEditCount,
          lastEditedAt: contentChanged ? FieldValue.serverTimestamp() : existingJob.lastEditedAt ?? null,
          editWindowResetAt: Timestamp.fromDate(nextEditResetAt),
          updatedAt: FieldValue.serverTimestamp(),
        });
        await batch.commit();
        const updated = await jobRef.get();
        res.json({ job: serializeDocDates(updated.data()), assessment: null });
        return;
      }

      const activeReportCount = await countActiveAuthorReports(caller.uid);
      const riskResult = computeJobRiskScore({
        title: mergedTitle,
        description: mergedDescription,
        taskDetails: mergedTaskDetails,
        jobCategory: mergedCategory,
        workplaceType: mergedWorkplaceType,
        workplaceAddress: mergedWorkplaceAddress,
        isRemote: mergedIsRemote,
        hourlyWageVnd: mergedHourlyWageVnd,
        editCountLast24h: nextEditCount,
        activeReportCount,
        authorTier: perm.tier,
        authorIsTrustedTier3: perm.isTrustedTier3 && activeReportCount === 0,
      });

      const assessmentRef = adminDb.collection(FIRESTORE_COLLECTIONS.JOB_RISK_ASSESSMENTS).doc();

      batch.update(jobRef, {
        authorTierAtSubmission: perm.tier,
        title: mergedTitle,
        description: mergedDescription,
        taskDetails: mergedTaskDetails,
        jobCategory: mergedCategory,
        workplaceType: mergedWorkplaceType,
        workplaceAddress: mergedWorkplaceAddress,
        isRemote: mergedIsRemote,
        hourlyWageVnd: mergedHourlyWageVnd,
        status: riskResult.targetStatus,
        editCountLast24h: nextEditCount,
        lastEditedAt: contentChanged ? FieldValue.serverTimestamp() : existingJob.lastEditedAt ?? null,
        editWindowResetAt: Timestamp.fromDate(nextEditResetAt),
        riskScore: riskResult.riskScore,
        lastAssessmentId: assessmentRef.id,
        moderationNote: riskResult.moderationNote,
        publishedAt:
          riskResult.targetStatus === 'PUBLISHED'
            ? (existingJob.publishedAt ?? FieldValue.serverTimestamp())
            : null,
        updatedAt: FieldValue.serverTimestamp(),
      });

      batch.set(assessmentRef, {
        assessmentId: assessmentRef.id,
        jobId,
        authorUserId: caller.uid,
        authorTierAtSubmission: perm.tier,
        jobRiskCategory: riskResult.jobRiskCategory,
        riskScore: riskResult.riskScore,
        violationFlags: riskResult.violationFlags,
        triggeredRules: riskResult.triggeredRules,
        hasPersonalSafetyThreat: riskResult.hasPersonalSafetyThreat,
        systemDecision: riskResult.systemDecision,
        assessedBy: 'RISK_ENGINE_V1',
        reviewedBy: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (existingStatus === 'DRAFT' && perm.tier === 2 && profileSnap.exists) {
        batch.update(profileSnap.ref, {
          monthlyLowRiskPostsCount: perm.effectiveMonthlyCount + 1,
          monthlyPostsResetAt: perm.needsMonthlyReset
            ? FieldValue.serverTimestamp()
            : profileData?.monthlyPostsResetAt ?? FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (riskResult.accountWarningRequired) {
        const alertRef = adminDb.collection(FIRESTORE_COLLECTIONS.ADMIN_ALERTS).doc();
        batch.set(alertRef, {
          alertId: alertRef.id,
          alertType: riskResult.hasPersonalSafetyThreat
            ? 'PERSONAL_SAFETY_THREAT'
            : 'HIGH_RISK_JOB_REJECTED',
          severity: riskResult.hasPersonalSafetyThreat ? 'CRITICAL' : 'HIGH',
          targetType: 'JOB_POST',
          targetId: jobId,
          targetUserId: caller.uid,
          distinctReportCount: activeReportCount,
          summary:
            riskResult.moderationNote ??
            'Bài đăng sau chỉnh sửa vượt ngưỡng rủi ro và đã bị chặn tự động.',
          status: 'OPEN',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      await batch.commit();

      const [updatedJobSnap, createdAssessmentSnap] = await Promise.all([
        jobRef.get(),
        assessmentRef.get(),
      ]);

      res.json({
        job: serializeDocDates(updatedJobSnap.data()),
        assessment: serializeDocDates(createdAssessmentSnap.data()),
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể cập nhật bài tuyển dụng.');
    }
  });

  app.post('/api/jobs/:jobId/report', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      if (!caller.email_verified) {
        res.status(403).json({
          error: 'Vui lòng xác thực Email trước khi gửi báo cáo vi phạm.',
          code: 'EMAIL_VERIFICATION_REQUIRED',
        });
        return;
      }

      const jobId = SafeIdSchema.parse(req.params.jobId);
      const body = JobReportInputSchema.parse(req.body ?? {});

      const callerProfileSnap = await adminDb
        .collection(FIRESTORE_COLLECTIONS.PROFILES)
        .doc(caller.uid)
        .get();
      if (callerProfileSnap.exists && callerProfileSnap.data()?.isSuspended) {
        res.status(403).json({
          error: 'Tài khoản đang bị tạm giới hạn, không thể gửi báo cáo.',
          code: 'ACCOUNT_SUSPENDED',
        });
        return;
      }

      const jobRef = adminDb.collection(FIRESTORE_COLLECTIONS.JOB_POSTS).doc(jobId);
      const reportId = `rpt_job_${jobId}_${caller.uid}`.slice(0, 128);
      const reportRef = adminDb.collection(FIRESTORE_COLLECTIONS.USER_REPORTS).doc(reportId);

      const txResult = await adminDb.runTransaction(async (tx) => {
        const [jobSnap, existingReportSnap] = await Promise.all([
          tx.get(jobRef),
          tx.get(reportRef),
        ]);

        if (!jobSnap.exists) {
          throw new FirebaseVerificationServerError(
            'Không tìm thấy tin tuyển dụng cần báo cáo.',
            404,
            'JOB_NOT_FOUND',
          );
        }

        const jobData = jobSnap.data()!;
        const authorUserId = String(jobData.authorUserId);
        if (authorUserId === caller.uid) {
          throw new FirebaseVerificationServerError(
            'Bạn không thể tự báo cáo bài tuyển dụng của chính mình.',
            400,
            'CANNOT_REPORT_OWN_JOB',
          );
        }

        if (existingReportSnap.exists) {
          throw new FirebaseVerificationServerError(
            'Bạn đã gửi báo cáo cho tin tuyển dụng này trước đó.',
            409,
            'ALREADY_REPORTED',
          );
        }

        const previousStatus = String(jobData.status);
        const currentCount = Number(jobData.distinctReporterCount ?? 0);
        const nextDistinctCount = currentCount + 1;
        const shouldAutoHide =
          nextDistinctCount >= FIELD_LIMITS.REPORT_AUTO_HIDE_THRESHOLD &&
          previousStatus !== 'HIDDEN_UNDER_REVIEW' &&
          previousStatus !== 'REJECTED';

        const nextStatus = shouldAutoHide ? 'HIDDEN_UNDER_REVIEW' : previousStatus;

        tx.set(reportRef, {
          reportId,
          reporterUserId: caller.uid,
          reportedUserId: authorUserId,
          targetType: 'JOB_POST',
          targetId: jobId,
          reasonCategory: body.reasonCategory,
          description: body.description,
          status: 'OPEN',
          resolvedBy: null,
          resolutionNote: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.update(jobRef, {
          distinctReporterCount: nextDistinctCount,
          status: nextStatus,
          moderationNote: shouldAutoHide
            ? `Tạm ẩn tự động do nhận ${nextDistinctCount} báo cáo từ các tài khoản khác nhau.`
            : jobData.moderationNote ?? null,
          updatedAt: FieldValue.serverTimestamp(),
        });

        if (shouldAutoHide) {
          const alertRef = adminDb.collection(FIRESTORE_COLLECTIONS.ADMIN_ALERTS).doc();
          tx.set(alertRef, {
            alertId: alertRef.id,
            alertType: 'JOB_AUTO_HIDDEN_REPORTS',
            severity: 'HIGH',
            targetType: 'JOB_POST',
            targetId: jobId,
            targetUserId: authorUserId,
            distinctReportCount: nextDistinctCount,
            summary: `Tin "${String(jobData.title).slice(0, 80)}" nhận ${nextDistinctCount} báo cáo từ các tài khoản khác nhau và đã tự động chuyển sang HIDDEN_UNDER_REVIEW.`,
            status: 'OPEN',
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });

          const modRef = adminDb.collection(FIRESTORE_COLLECTIONS.MODERATION_LOGS).doc();
          tx.set(modRef, {
            logId: modRef.id,
            targetType: 'JOB_POST',
            targetId: jobId,
            subjectUserId: authorUserId,
            actorId: 'SYSTEM',
            action: 'HOLD',
            previousStatus,
            newStatus: 'HIDDEN_UNDER_REVIEW',
            reason: `Đạt ngưỡng >= ${FIELD_LIMITS.REPORT_AUTO_HIDE_THRESHOLD} báo cáo từ nhiều tài khoản`,
            notes: null,
            createdAt: FieldValue.serverTimestamp(),
          });
        }

        const auditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
        tx.set(auditRef, {
          logId: auditRef.id,
          actorId: caller.uid,
          actorRole: 'SYSTEM',
          actionType: 'RESOLVE_REPORT',
          targetUserId: authorUserId,
          targetResourcePath: `job_posts/${jobId}`,
          summary: `Nhận báo cáo (${body.reasonCategory}) cho job ${jobId}. Tổng báo cáo riêng biệt: ${nextDistinctCount}.`,
          ipHash: hashIpAddress(req.ip),
          createdAt: FieldValue.serverTimestamp(),
        });

        return {
          reportId,
          distinctReporterCount: nextDistinctCount,
          autoHidden: shouldAutoHide,
          jobStatus: nextStatus,
        };
      });

      res.status(201).json(txResult);
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể gửi báo cáo tin tuyển dụng.');
    }
  });

  app.get('/api/admin/access-check', async (req, res) => {
    const caller = (req as express.Request & { adminCaller?: DecodedIdToken }).adminCaller;
    if (!caller || caller.isAdmin !== true) {
      res.status(403).json({ error: 'Yêu cầu Custom Claim isAdmin === true.', code: 'ADMIN_CLAIM_REQUIRED' });
      return;
    }
    res.json({
      ok: true,
      uid: caller.uid,
      email: caller.email ?? null,
      isAdmin: true,
    });
  });

  app.get('/api/admin/verifications', async (req, res) => {
    try {
      const caller = (req as express.Request & { adminCaller?: DecodedIdToken }).adminCaller;
      if (!caller || caller.isAdmin !== true) {
        res.status(403).json({ error: 'Yêu cầu Custom Claim isAdmin === true.', code: 'ADMIN_CLAIM_REQUIRED' });
        return;
      }

      const statusParam = typeof req.query.status === 'string' ? req.query.status : 'ACTIVE_QUEUE';
      const tierParam = typeof req.query.tier === 'string' ? Number(req.query.tier) : null;

      const reqSnap = await adminDb
        .collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS)
        .where('status', 'in', ['PENDING', 'ACTION_REQUIRED'])
        .limit(60)
        .get();

      const matchingReqDocs = reqSnap.docs.filter((d) => {
        const data = d.data();
        const t = Number(data.targetTier);
        if (t !== 2 && t !== 3) return false;
        if (tierParam && t !== tierParam) return false;
        if (statusParam === 'PENDING' || statusParam === 'ACTION_REQUIRED') {
          return String(data.status) === statusParam;
        }
        return true;
      });

      const uniqueUids = Array.from(
        new Set(matchingReqDocs.map((d) => String(d.data().userId)).filter(Boolean)),
      );

      const profilePairs = await Promise.all(
        uniqueUids.map(async (uid) => {
          const snap = await adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(uid).get();
          return [uid, snap.exists ? serializeDocDates(snap.data()) : null] as const;
        }),
      );
      const profileMap = new Map(profilePairs);

      const items = await Promise.all(
        matchingReqDocs.map(async (reqDoc) => {
          const reqData = serializeDocDates(reqDoc.data())!;
          const requestId = reqDoc.id;
          const userId = String(reqData.userId);
          const targetTier = Number(reqData.targetTier);

          const [identitySnap, businessSnap, locationSnap, docsSnap] = await Promise.all([
            targetTier === 2
              ? adminDb
                  .collection(FIRESTORE_COLLECTIONS.IDENTITY_VERIFICATIONS)
                  .doc(`idv_${requestId}`)
                  .get()
              : Promise.resolve(null),
            targetTier === 3
              ? adminDb
                  .collection(FIRESTORE_COLLECTIONS.BUSINESS_VERIFICATIONS)
                  .doc(`biz_${requestId}`)
                  .get()
              : Promise.resolve(null),
            targetTier === 3
              ? adminDb
                  .collection(FIRESTORE_COLLECTIONS.BUSINESS_LOCATIONS)
                  .doc(`loc_${requestId}`)
                  .get()
              : Promise.resolve(null),
            adminDb
              .collection(FIRESTORE_COLLECTIONS.VERIFICATION_DOCUMENTS)
              .where('requestId', '==', requestId)
              .limit(10)
              .get(),
          ]);

          const documents = docsSnap.docs
            .map((d) => serializeDocDates(d.data()))
            .filter((d): d is Record<string, unknown> => d !== null);

          return {
            request: reqData,
            profile: profileMap.get(userId) ?? null,
            identityVerification:
              identitySnap && identitySnap.exists ? serializeDocDates(identitySnap.data()) : null,
            businessVerification:
              businessSnap && businessSnap.exists ? serializeDocDates(businessSnap.data()) : null,
            businessLocation:
              locationSnap && locationSnap.exists ? serializeDocDates(locationSnap.data()) : null,
            documents,
          };
        }),
      );

      items.sort((a, b) =>
        String(b.request.submittedAt ?? b.request.updatedAt ?? '').localeCompare(
          String(a.request.submittedAt ?? a.request.updatedAt ?? ''),
        ),
      );

      res.json({ requests: items });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể tải hàng đợi xác minh Cấp 2 & Cấp 3.');
    }
  });

  app.post('/api/admin/verifications/:requestId/signed-url', async (req, res) => {
    try {
      const caller = (req as express.Request & { adminCaller?: DecodedIdToken }).adminCaller;
      if (!caller || caller.isAdmin !== true) {
        res.status(403).json({ error: 'Yêu cầu Custom Claim isAdmin === true.', code: 'ADMIN_CLAIM_REQUIRED' });
        return;
      }

      const requestId = SafeIdSchema.parse(req.params.requestId);
      const body = SignedUrlRequestBodySchema.parse(req.body ?? {});

      const result = await createSignedKycUrlAndAudit({
        adminUid: caller.uid,
        requestId,
        documentId: body.documentId,
        ipAddress: req.ip,
      });

      res.json(result);
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể tạo Signed URL xem tài liệu xác minh.');
    }
  });

  app.post('/api/admin/verifications/:requestId/review', async (req, res) => {
    try {
      const caller = (req as express.Request & { adminCaller?: DecodedIdToken }).adminCaller;
      if (!caller || caller.isAdmin !== true) {
        res.status(403).json({ error: 'Yêu cầu Custom Claim isAdmin === true.', code: 'ADMIN_CLAIM_REQUIRED' });
        return;
      }

      const requestId = SafeIdSchema.parse(req.params.requestId);
      const body = AdminVerificationReviewBodySchema.parse(req.body ?? {});

      const reqRef = adminDb.collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS).doc(requestId);
      const reqSnap = await reqRef.get();
      if (!reqSnap.exists) {
        res.status(404).json({ error: 'Không tìm thấy yêu cầu xác minh.', code: 'REQUEST_NOT_FOUND' });
        return;
      }

      const reqData = reqSnap.data()!;
      const userId = String(reqData.userId);
      const targetTier = Number(reqData.targetTier);
      const previousStatus = String(reqData.status);

      if (targetTier !== 2 && targetTier !== 3) {
        res.status(400).json({
          error: 'Chỉ hỗ trợ kiểm duyệt thủ công hồ sơ Cấp 2 và Cấp 3.',
          code: 'INVALID_TARGET_TIER',
        });
        return;
      }

      if (!['PENDING', 'ACTION_REQUIRED', 'REVERIFY_REQUIRED'].includes(previousStatus)) {
        res.status(409).json({
          error: `Hồ sơ đang ở trạng thái ${previousStatus}, không thể kiểm duyệt lại.`,
          code: 'INVALID_STATE_TRANSITION',
        });
        return;
      }

      const newStatus =
        body.action === 'APPROVE'
          ? 'APPROVED'
          : body.action === 'REQUEST_INFO'
            ? 'ACTION_REQUIRED'
            : 'REJECTED';

      const profileRef = adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(userId);
      const identityRef = adminDb
        .collection(FIRESTORE_COLLECTIONS.IDENTITY_VERIFICATIONS)
        .doc(`idv_${requestId}`);
      const businessRef = adminDb
        .collection(FIRESTORE_COLLECTIONS.BUSINESS_VERIFICATIONS)
        .doc(`biz_${requestId}`);
      const locationRef = adminDb
        .collection(FIRESTORE_COLLECTIONS.BUSINESS_LOCATIONS)
        .doc(`loc_${requestId}`);

      const [profileSnap, identitySnap, businessSnap, locationSnap] = await Promise.all([
        profileRef.get(),
        targetTier === 2 ? identityRef.get() : Promise.resolve(null),
        targetTier === 3 ? businessRef.get() : Promise.resolve(null),
        targetTier === 3 ? locationRef.get() : Promise.resolve(null),
      ]);

      const existingTier = profileSnap.exists ? Number(profileSnap.data()?.verificationTier ?? 0) : 0;
      const batch = adminDb.batch();

      batch.update(reqRef, {
        status: newStatus,
        reviewedAt: FieldValue.serverTimestamp(),
        reviewedBy: caller.uid,
        rejectionReason: body.action === 'APPROVE' ? null : (body.reason ?? null),
        actionRequiredFields: body.action === 'REQUEST_INFO' ? body.actionRequiredFields : [],
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (profileSnap.exists) {
        let nextTier = existingTier;
        let nextOverallStatus = String(profileSnap.data()?.overallStatus ?? 'BASIC');

        if (body.action === 'APPROVE') {
          nextTier = Math.max(existingTier, targetTier);
          nextOverallStatus = targetTier >= 3 ? 'TIER3_VERIFIED' : 'TIER2_VERIFIED';
        } else if (body.action === 'REQUEST_INFO') {
          if (existingTier < targetTier) {
            nextOverallStatus = 'ACTION_REQUIRED';
          }
        } else {
          nextOverallStatus =
            existingTier >= 3
              ? 'TIER3_VERIFIED'
              : existingTier === 2
                ? 'TIER2_VERIFIED'
                : existingTier === 1
                  ? 'BASIC'
                  : 'UNVERIFIED';
        }

        batch.update(profileRef, {
          verificationTier: nextTier,
          overallStatus: nextOverallStatus,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (targetTier === 2 && identitySnap && identitySnap.exists) {
        batch.update(identityRef, {
          verificationStatus: newStatus,
          verifiedAt: body.action === 'APPROVE' ? FieldValue.serverTimestamp() : null,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (targetTier === 3 && businessSnap && businessSnap.exists) {
        batch.update(businessRef, {
          verificationStatus: newStatus,
          verifiedAt: body.action === 'APPROVE' ? FieldValue.serverTimestamp() : null,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (targetTier === 3 && locationSnap && locationSnap.exists) {
        batch.update(locationRef, {
          verificationStatus: newStatus,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const modRef = adminDb.collection(FIRESTORE_COLLECTIONS.MODERATION_LOGS).doc();
      batch.set(modRef, {
        logId: modRef.id,
        targetType: 'VERIFICATION_REQUEST',
        targetId: requestId,
        subjectUserId: userId,
        actorId: caller.uid,
        action:
          body.action === 'APPROVE'
            ? 'APPROVE'
            : body.action === 'REQUEST_INFO'
              ? 'REQUEST_ACTION'
              : 'REJECT',
        previousStatus,
        newStatus,
        reason: body.reason ?? null,
        notes: body.notes ?? null,
        createdAt: FieldValue.serverTimestamp(),
      });

      const auditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
      batch.set(auditRef, {
        logId: auditRef.id,
        actorId: caller.uid,
        actorRole: 'ADMIN',
        actionType:
          body.action === 'APPROVE'
            ? 'APPROVE_TIER'
            : body.action === 'REQUEST_INFO'
              ? 'REQUEST_ACTION_TIER'
              : 'REJECT_TIER',
        targetUserId: userId,
        targetResourcePath: `verification_requests/${requestId}`,
        summary: `Admin ${body.action} hồ sơ Cấp ${targetTier} (${previousStatus} -> ${newStatus})${body.reason ? `: ${body.reason}` : '.'}`,
        ipHash: hashIpAddress(req.ip),
        createdAt: FieldValue.serverTimestamp(),
      });

      await batch.commit();

      const syncResult = await syncUserVerificationClaims(userId, {
        actorId: caller.uid,
        actorRole: 'ADMIN',
        ipAddress: req.ip,
        reason: `Cập nhật Custom Claims sau khi Admin ${body.action} hồ sơ Cấp ${targetTier}`,
      });

      let purgeResult = { purgedCount: 0, failedCount: 0, documentIds: [] as string[] };
      if (body.action === 'APPROVE' || body.action === 'REJECT') {
        purgeResult = await purgeVerificationRequestDocuments({
          adminUid: caller.uid,
          userId,
          requestId,
          ipAddress: req.ip,
        });
      }

      res.json({
        requestId,
        userId,
        targetTier,
        status: newStatus,
        claims: syncResult.claims,
        purgeResult,
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể xử lý kiểm duyệt hồ sơ xác minh.');
    }
  });

  app.get('/api/admin/risk-queue', async (req, res) => {
    try {
      const caller = (req as express.Request & { adminCaller?: DecodedIdToken }).adminCaller;
      if (!caller || caller.isAdmin !== true) {
        res.status(403).json({ error: 'Chỉ Admin mới có quyền truy cập hàng đợi rủi ro.', code: 'FORBIDDEN' });
        return;
      }

      const [alertsSnap, queuedJobsSnap, hiddenJobsSnap, highScoreJobsSnap, reportedJobsSnap, assessmentsSnap] =
        await Promise.all([
          adminDb.collection(FIRESTORE_COLLECTIONS.ADMIN_ALERTS).limit(40).get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.JOB_POSTS)
            .where('status', 'in', ['PENDING_APPROVAL', 'PENDING_MODERATION'])
            .limit(40)
            .get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.JOB_POSTS)
            .where('status', '==', 'HIDDEN_UNDER_REVIEW')
            .limit(40)
            .get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.JOB_POSTS)
            .where('riskScore', '>', 25)
            .limit(40)
            .get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.JOB_POSTS)
            .where('distinctReporterCount', '>', 0)
            .limit(40)
            .get(),
          adminDb.collection(FIRESTORE_COLLECTIONS.JOB_RISK_ASSESSMENTS).limit(100).get(),
        ]);

      const assessmentMap = new Map<string, Record<string, unknown>>();
      for (const docSnap of assessmentsSnap.docs) {
        const s = serializeDocDates(docSnap.data());
        if (s) assessmentMap.set(docSnap.id, s);
      }

      const alerts = alertsSnap.docs
        .map((d) => serializeDocDates(d.data()))
        .filter((d): d is Record<string, unknown> => d !== null)
        .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));

      const uniqueJobDocs = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
      for (const docSnap of [
        ...queuedJobsSnap.docs,
        ...hiddenJobsSnap.docs,
        ...highScoreJobsSnap.docs,
        ...reportedJobsSnap.docs,
      ]) {
        if (!uniqueJobDocs.has(docSnap.id)) {
          uniqueJobDocs.set(docSnap.id, docSnap);
        }
      }

      const jobs = Array.from(uniqueJobDocs.values())
        .map((d): Record<string, unknown> | null => {
          const s = serializeDocDates(d.data());
          if (!s) return null;
          const aid = typeof s.lastAssessmentId === 'string' ? s.lastAssessmentId : null;
          return { ...s, riskAssessment: aid ? (assessmentMap.get(aid) ?? null) : null };
        })
        .filter((d): d is Record<string, unknown> => d !== null)
        .sort((a, b) => {
          const scoreDiff = Number(b.riskScore ?? 0) - Number(a.riskScore ?? 0);
          if (scoreDiff !== 0) return scoreDiff;
          return Number(b.distinctReporterCount ?? 0) - Number(a.distinctReporterCount ?? 0);
        });

      res.json({ alerts, jobs });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể tải hàng đợi kiểm duyệt rủi ro.');
    }
  });

  app.post('/api/admin/jobs/:jobId/moderate', async (req, res) => {
    try {
      const caller = (req as express.Request & { adminCaller?: DecodedIdToken }).adminCaller;
      if (!caller || caller.isAdmin !== true) {
        res.status(403).json({ error: 'Chỉ Admin mới được phép duyệt tin.', code: 'FORBIDDEN' });
        return;
      }

      const jobId = SafeIdSchema.parse(req.params.jobId);
      const body = AdminModerateJobBodySchema.parse(req.body ?? {});
      const jobRef = adminDb.collection(FIRESTORE_COLLECTIONS.JOB_POSTS).doc(jobId);
      const jobSnap = await jobRef.get();
      if (!jobSnap.exists) {
        res.status(404).json({ error: 'Không tìm thấy bài đăng.', code: 'JOB_NOT_FOUND' });
        return;
      }

      const jobData = jobSnap.data()!;
      const previousStatus = String(jobData.status);
      const newStatus = body.action === 'APPROVE' ? 'PUBLISHED' : 'REJECTED';

      const batch = adminDb.batch();
      batch.update(jobRef, {
        status: newStatus,
        moderationNote:
          body.reason ??
          (body.action === 'APPROVE' ? 'Admin đã duyệt hiển thị.' : 'Admin từ chối bài đăng.'),
        publishedAt: newStatus === 'PUBLISHED' ? FieldValue.serverTimestamp() : null,
        updatedAt: FieldValue.serverTimestamp(),
      });

      const modRef = adminDb.collection(FIRESTORE_COLLECTIONS.MODERATION_LOGS).doc();
      batch.set(modRef, {
        logId: modRef.id,
        targetType: 'JOB_POST',
        targetId: jobId,
        subjectUserId: String(jobData.authorUserId),
        actorId: caller.uid,
        action: body.action,
        previousStatus,
        newStatus,
        reason: body.reason ?? null,
        notes: null,
        createdAt: FieldValue.serverTimestamp(),
      });

      const auditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
      batch.set(auditRef, {
        logId: auditRef.id,
        actorId: caller.uid,
        actorRole: 'ADMIN',
        actionType: body.action === 'APPROVE' ? 'APPROVE_TIER' : 'REJECT_TIER',
        targetUserId: String(jobData.authorUserId),
        targetResourcePath: `job_posts/${jobId}`,
        summary: `Admin ${body.action} tin ${jobId} (${previousStatus} -> ${newStatus}).`,
        ipHash: hashIpAddress(req.ip),
        createdAt: FieldValue.serverTimestamp(),
      });

      const openAlertsSnap = await adminDb
        .collection(FIRESTORE_COLLECTIONS.ADMIN_ALERTS)
        .where('targetId', '==', jobId)
        .where('status', '==', 'OPEN')
        .limit(10)
        .get();
      for (const alertDoc of openAlertsSnap.docs) {
        batch.update(alertDoc.ref, {
          status: 'RESOLVED',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      await batch.commit();
      res.json({ jobId, status: newStatus });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể xử lý kiểm duyệt bài đăng.');
    }
  });

  app.get('/api/admin/users', async (req, res) => {
    try {
      const caller = (req as express.Request & { adminCaller?: DecodedIdToken }).adminCaller;
      if (!caller || caller.isAdmin !== true) {
        res.status(403).json({ error: 'Yêu cầu Custom Claim isAdmin === true.', code: 'ADMIN_CLAIM_REQUIRED' });
        return;
      }

      const [profilesSnap, publishedJobsSnap] = await Promise.all([
        adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).limit(80).get(),
        adminDb
          .collection(FIRESTORE_COLLECTIONS.JOB_POSTS)
          .where('status', '==', 'PUBLISHED')
          .limit(300)
          .get(),
      ]);

      const publishedCountMap = new Map<string, number>();
      for (const jobDoc of publishedJobsSnap.docs) {
        const authorUid = String(jobDoc.data().authorUserId);
        publishedCountMap.set(authorUid, (publishedCountMap.get(authorUid) ?? 0) + 1);
      }

      const users = profilesSnap.docs
        .map((docSnap): Record<string, unknown> | null => {
          const s = serializeDocDates(docSnap.data());
          if (!s) return null;
          return {
            ...s,
            publishedJobCount: publishedCountMap.get(String(s.userId)) ?? 0,
          };
        })
        .filter((d): d is Record<string, unknown> => d !== null)
        .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));

      res.json({ users });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể tải danh sách tài khoản.');
    }
  });

  app.post('/api/admin/users/:userId/revoke', async (req, res) => {
    try {
      const caller = (req as express.Request & { adminCaller?: DecodedIdToken }).adminCaller;
      if (!caller || caller.isAdmin !== true) {
        res.status(403).json({ error: 'Yêu cầu Custom Claim isAdmin === true.', code: 'ADMIN_CLAIM_REQUIRED' });
        return;
      }

      const targetUserId = SafeIdSchema.parse(req.params.userId);
      const body = AdminUserRevokeBodySchema.parse(req.body ?? {});

      if (targetUserId === caller.uid && body.action !== 'UNSUSPEND') {
        res.status(400).json({
          error: 'Không thể tự khóa hoặc tự thu hồi quyền xác minh của chính tài khoản Admin đang thao tác.',
          code: 'CANNOT_REVOKE_SELF',
        });
        return;
      }

      const profileRef = adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(targetUserId);
      const profileSnap = await profileRef.get();
      if (!profileSnap.exists) {
        res.status(404).json({ error: 'Không tìm thấy hồ sơ tài khoản.', code: 'USER_NOT_FOUND' });
        return;
      }

      const profileData = profileSnap.data()!;
      const previousStatus = String(profileData.overallStatus ?? 'UNVERIFIED');
      const currentTier = Number(profileData.verificationTier ?? 0);

      let cascadedSuspendedJobsCount = 0;

      if (body.action === 'SUSPEND' || body.action === 'REVERIFY_REQUIRED') {
        const [publishedJobsSnap, approvedReqsSnap] = await Promise.all([
          adminDb
            .collection(FIRESTORE_COLLECTIONS.JOB_POSTS)
            .where('authorUserId', '==', targetUserId)
            .where('status', '==', 'PUBLISHED')
            .limit(200)
            .get(),
          body.action === 'REVERIFY_REQUIRED'
            ? adminDb
                .collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS)
                .where('userId', '==', targetUserId)
                .where('status', '==', 'APPROVED')
                .limit(10)
                .get()
            : Promise.resolve(null),
        ]);

        const nextTier = body.action === 'REVERIFY_REQUIRED' ? Math.min(currentTier, 1) : currentTier;
        const nextOverallStatus =
          body.action === 'SUSPEND' ? 'SUSPENDED' : 'REVERIFY_REQUIRED';

        const batch = adminDb.batch();

        batch.update(profileRef, {
          verificationTier: nextTier,
          overallStatus: nextOverallStatus,
          isSuspended: body.action === 'SUSPEND',
          suspensionReason: body.reason,
          updatedAt: FieldValue.serverTimestamp(),
        });

        if (approvedReqsSnap) {
          for (const rDoc of approvedReqsSnap.docs) {
            if (Number(rDoc.data().targetTier) >= 2) {
              batch.update(rDoc.ref, {
                status: 'REVERIFY_REQUIRED',
                rejectionReason: body.reason,
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
          }
        }

        for (const jobDoc of publishedJobsSnap.docs) {
          cascadedSuspendedJobsCount += 1;
          batch.update(jobDoc.ref, {
            status: 'SUSPENDED',
            publishedAt: null,
            moderationNote:
              body.action === 'SUSPEND'
                ? `Tạm đình chỉ hiển thị (Cascade Revocation) do tài khoản bị tạm khóa: ${body.reason}`
                : `Tạm đình chỉ hiển thị (Cascade Revocation) do tài khoản bị yêu cầu xác minh lại: ${body.reason}`,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        const modRef = adminDb.collection(FIRESTORE_COLLECTIONS.MODERATION_LOGS).doc();
        batch.set(modRef, {
          logId: modRef.id,
          targetType: 'USER',
          targetId: targetUserId,
          subjectUserId: targetUserId,
          actorId: caller.uid,
          action: body.action === 'SUSPEND' ? 'SUSPEND' : 'REVERIFY',
          previousStatus,
          newStatus: nextOverallStatus,
          reason: body.reason,
          notes: `Cascade suspended ${cascadedSuspendedJobsCount} PUBLISHED jobs`,
          createdAt: FieldValue.serverTimestamp(),
        });

        const auditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
        batch.set(auditRef, {
          logId: auditRef.id,
          actorId: caller.uid,
          actorRole: 'ADMIN',
          actionType: body.action === 'SUSPEND' ? 'SUSPEND_USER' : 'REQUEST_REVERIFY',
          targetUserId,
          targetResourcePath: `profiles/${targetUserId}`,
          summary:
            body.action === 'SUSPEND'
              ? `Admin tạm khóa tài khoản ${targetUserId}: ${body.reason}`
              : `Admin yêu cầu xác minh lại & thu hồi quyền cấp ${currentTier} -> ${nextTier}: ${body.reason}`,
          ipHash: hashIpAddress(req.ip),
          createdAt: FieldValue.serverTimestamp(),
        });

        if (cascadedSuspendedJobsCount > 0) {
          const cascadeAuditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
          batch.set(cascadeAuditRef, {
            logId: cascadeAuditRef.id,
            actorId: caller.uid,
            actorRole: 'ADMIN',
            actionType: 'CASCADE_REVOKE_JOBS',
            targetUserId,
            targetResourcePath: `job_posts?authorUserId=${targetUserId}`,
            summary: `Cascade Revocation: Đã chuyển ${cascadedSuspendedJobsCount} tin PUBLISHED của ${targetUserId} sang SUSPENDED.`,
            ipHash: hashIpAddress(req.ip),
            createdAt: FieldValue.serverTimestamp(),
          });
        }

        await batch.commit();
      } else {
        const restoredStatus =
          currentTier >= 3
            ? 'TIER3_VERIFIED'
            : currentTier === 2
              ? 'TIER2_VERIFIED'
              : currentTier === 1
                ? 'BASIC'
                : 'UNVERIFIED';

        const batch = adminDb.batch();
        batch.update(profileRef, {
          overallStatus: restoredStatus,
          isSuspended: false,
          suspensionReason: null,
          updatedAt: FieldValue.serverTimestamp(),
        });

        const modRef = adminDb.collection(FIRESTORE_COLLECTIONS.MODERATION_LOGS).doc();
        batch.set(modRef, {
          logId: modRef.id,
          targetType: 'USER',
          targetId: targetUserId,
          subjectUserId: targetUserId,
          actorId: caller.uid,
          action: 'UNSUSPEND',
          previousStatus,
          newStatus: restoredStatus,
          reason: body.reason,
          notes: null,
          createdAt: FieldValue.serverTimestamp(),
        });

        const auditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
        batch.set(auditRef, {
          logId: auditRef.id,
          actorId: caller.uid,
          actorRole: 'ADMIN',
          actionType: 'UNSUSPEND_USER',
          targetUserId,
          targetResourcePath: `profiles/${targetUserId}`,
          summary: `Admin mở khóa tài khoản ${targetUserId}: ${body.reason}`,
          ipHash: hashIpAddress(req.ip),
          createdAt: FieldValue.serverTimestamp(),
        });

        await batch.commit();
      }

      const syncResult = await syncUserVerificationClaims(targetUserId, {
        actorId: caller.uid,
        actorRole: 'ADMIN',
        ipAddress: req.ip,
        reason: `Đồng bộ Custom Claims sau thao tác ${body.action}`,
      });

      res.json({
        userId: targetUserId,
        action: body.action,
        cascadedSuspendedJobsCount,
        claims: syncResult.claims,
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể cập nhật trạng thái tài khoản.');
    }
  });

  app.get('/api/admin/audit-logs', async (req, res) => {
    try {
      const caller = (req as express.Request & { adminCaller?: DecodedIdToken }).adminCaller;
      if (!caller || caller.isAdmin !== true) {
        res.status(403).json({ error: 'Yêu cầu Custom Claim isAdmin === true.', code: 'ADMIN_CLAIM_REQUIRED' });
        return;
      }

      const actorIdFilter = typeof req.query.actorId === 'string' ? req.query.actorId.trim() : '';
      const targetUserIdFilter =
        typeof req.query.targetUserId === 'string' ? req.query.targetUserId.trim() : '';
      const rawActionType =
        typeof req.query.actionType === 'string' ? req.query.actionType.trim() : '';
      const actionTypeFilter =
        rawActionType && AuditActionTypeSchema.safeParse(rawActionType).success
          ? rawActionType
          : '';
      const fromFilter = typeof req.query.from === 'string' ? req.query.from.trim() : '';
      const toFilter = typeof req.query.to === 'string' ? req.query.to.trim() : '';
      const limitParam = Math.min(200, Math.max(10, Number(req.query.limit ?? 100) || 100));

      const snap = await adminDb
        .collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS)
        .orderBy('createdAt', 'desc')
        .limit(300)
        .get();

      const fromMs = fromFilter ? Date.parse(`${fromFilter}T00:00:00.000Z`) : null;
      const toMs = toFilter ? Date.parse(`${toFilter}T23:59:59.999Z`) : null;

      const logs = snap.docs
        .map((d) => serializeDocDates(d.data()))
        .filter((d): d is Record<string, unknown> => d !== null)
        .filter((entry) => {
          if (actorIdFilter && !String(entry.actorId ?? '').includes(actorIdFilter)) {
            return false;
          }
          if (targetUserIdFilter && !String(entry.targetUserId ?? '').includes(targetUserIdFilter)) {
            return false;
          }
          if (actionTypeFilter && String(entry.actionType ?? '') !== actionTypeFilter) {
            return false;
          }
          if (fromMs || toMs) {
            const createdMs = entry.createdAt ? Date.parse(String(entry.createdAt)) : NaN;
            if (Number.isNaN(createdMs)) return false;
            if (fromMs && !Number.isNaN(fromMs) && createdMs < fromMs) return false;
            if (toMs && !Number.isNaN(toMs) && createdMs > toMs) return false;
          }
          return true;
        })
        .slice(0, limitParam);

      res.json({ logs, totalMatched: logs.length });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể tải nhật ký kiểm toán (Audit Logs).');
    }
  });

  /**
   * PHASE 6: DECREE 13/2023/ND-CP PERSONAL DATA PRIVACY CONTROLS & ORPHANED KYC CLEANUP CRON
   */
  app.get('/api/privacy/personal-data', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const [profileSnap, identitySnap, businessSnap, locationSnap, docsSnap, publishedJobsSnap] =
        await Promise.all([
          adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(caller.uid).get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.IDENTITY_VERIFICATIONS)
            .where('userId', '==', caller.uid)
            .limit(5)
            .get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.BUSINESS_VERIFICATIONS)
            .where('userId', '==', caller.uid)
            .limit(5)
            .get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.BUSINESS_LOCATIONS)
            .where('userId', '==', caller.uid)
            .limit(5)
            .get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.VERIFICATION_DOCUMENTS)
            .where('userId', '==', caller.uid)
            .limit(25)
            .get(),
          adminDb
            .collection(FIRESTORE_COLLECTIONS.JOB_POSTS)
            .where('authorUserId', '==', caller.uid)
            .where('status', '==', 'PUBLISHED')
            .limit(100)
            .get(),
        ]);

      const profileData = profileSnap.exists ? serializeDocDates(profileSnap.data()) : null;
      const latestIdentity =
        identitySnap.docs.length > 0 ? serializeDocDates(identitySnap.docs[0].data()) : null;
      const latestBusiness =
        businessSnap.docs.length > 0 ? serializeDocDates(businessSnap.docs[0].data()) : null;
      const latestLocation =
        locationSnap.docs.length > 0 ? serializeDocDates(locationSnap.docs[0].data()) : null;
      const documents = docsSnap.docs
        .map((d) => serializeDocDates(d.data()))
        .filter((d): d is Record<string, unknown> => d !== null)
        .map((docItem) => ({
          documentId: docItem.documentId,
          documentKind: docItem.documentKind,
          purgeStatus: docItem.purgeStatus,
          mimeType: docItem.mimeType,
          fileSizeBytes: docItem.fileSizeBytes,
          createdAt: docItem.createdAt ?? null,
          purgedAt: docItem.purgedAt ?? null,
        }));

      res.json({
        userId: caller.uid,
        verificationTier: profileData ? Number(profileData.verificationTier ?? 0) : 0,
        overallStatus: profileData ? String(profileData.overallStatus ?? 'UNVERIFIED') : 'UNVERIFIED',
        activePublishedJobsCount: publishedJobsSnap.size,
        identitySummary: latestIdentity
          ? {
              fullName: latestIdentity.fullName,
              documentType: latestIdentity.documentType,
              maskedIdNumber: latestIdentity.maskedIdNumber,
              dateOfBirthMasked: latestIdentity.dateOfBirthMasked,
              nationality: latestIdentity.nationality,
              verificationStatus: latestIdentity.verificationStatus,
            }
          : null,
        businessSummary: latestBusiness
          ? {
              businessName: latestBusiness.businessName,
              entityType: latestBusiness.entityType,
              industryCategory: latestBusiness.industryCategory,
              contactPhoneMasked: latestBusiness.contactPhoneMasked,
              registrationNumberMasked: latestBusiness.registrationNumberMasked ?? null,
              publicAddress: latestLocation?.publicAddress ?? null,
              internalFullAddress: latestLocation?.internalFullAddress ?? null,
              verificationStatus: latestBusiness.verificationStatus,
            }
          : null,
        documents,
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể tải tóm tắt dữ liệu cá nhân.');
    }
  });

  app.post('/api/privacy/revoke-and-delete', async (req, res) => {
    try {
      const caller = await verifyCallerIdToken(req.headers.authorization);
      const body = PrivacyDeleteRequestBodySchema.parse(req.body ?? {});

      const [
        profileSnap,
        requestsSnap,
        identitySnap,
        businessSnap,
        locationSnap,
        docsSnap,
        publishedJobsSnap,
      ] = await Promise.all([
        adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(caller.uid).get(),
        adminDb
          .collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS)
          .where('userId', '==', caller.uid)
          .limit(20)
          .get(),
        adminDb
          .collection(FIRESTORE_COLLECTIONS.IDENTITY_VERIFICATIONS)
          .where('userId', '==', caller.uid)
          .limit(10)
          .get(),
        adminDb
          .collection(FIRESTORE_COLLECTIONS.BUSINESS_VERIFICATIONS)
          .where('userId', '==', caller.uid)
          .limit(10)
          .get(),
        adminDb
          .collection(FIRESTORE_COLLECTIONS.BUSINESS_LOCATIONS)
          .where('userId', '==', caller.uid)
          .limit(10)
          .get(),
        adminDb
          .collection(FIRESTORE_COLLECTIONS.VERIFICATION_DOCUMENTS)
          .where('userId', '==', caller.uid)
          .limit(30)
          .get(),
        adminDb
          .collection(FIRESTORE_COLLECTIONS.JOB_POSTS)
          .where('authorUserId', '==', caller.uid)
          .where('status', '==', 'PUBLISHED')
          .limit(200)
          .get(),
      ]);

      // 1. Delete any remaining private files in Storage under kyc-private/{uid}/
      const storagePurge = await purgeAllUserKycFiles(caller.uid);

      const currentTier = profileSnap.exists ? Number(profileSnap.data()?.verificationTier ?? 0) : 0;
      const downgradedTier: VerificationTier = currentTier >= 1 ? 1 : 0;
      const downgradedStatus = currentTier >= 1 ? 'BASIC' : 'UNVERIFIED';

      const batch = adminDb.batch();
      let redactedRecordsCount = 0;

      if (profileSnap.exists) {
        batch.update(profileSnap.ref, {
          verificationTier: downgradedTier,
          overallStatus: downgradedStatus,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      for (const reqDoc of requestsSnap.docs) {
        if (Number(reqDoc.data().targetTier) >= 2 && reqDoc.data().status !== 'REJECTED') {
          redactedRecordsCount += 1;
          batch.update(reqDoc.ref, {
            status: 'REJECTED',
            rejectionReason: 'Người dùng đã thực hiện quyền xóa dữ liệu định danh & thu hồi xác minh.',
            actionRequiredFields: [],
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }

      for (const idDoc of identitySnap.docs) {
        redactedRecordsCount += 1;
        batch.update(idDoc.ref, {
          fullName: 'Đã xóa theo yêu cầu chủ thể dữ liệu',
          dateOfBirthMasked: '**/01/1900',
          maskedIdNumber: '***000',
          verificationStatus: 'REJECTED',
          verifiedAt: null,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      for (const bizDoc of businessSnap.docs) {
        redactedRecordsCount += 1;
        batch.update(bizDoc.ref, {
          businessName: 'Đã xóa theo yêu cầu chủ thể dữ liệu',
          contactPhoneMasked: '***0000',
          taxCodeMasked: null,
          registrationNumberMasked: null,
          verificationStatus: 'REJECTED',
          verifiedAt: null,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      for (const locDoc of locationSnap.docs) {
        redactedRecordsCount += 1;
        batch.update(locDoc.ref, {
          publicAddress: 'Đã xóa',
          internalFullAddress: 'Đã xóa theo yêu cầu chủ thể dữ liệu',
          verificationStatus: 'REJECTED',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      for (const docSnap of docsSnap.docs) {
        if (docSnap.data().purgeStatus !== 'PURGED') {
          batch.update(docSnap.ref, {
            purgeStatus: 'PURGED',
            purgedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }

      let suspendedJobsCount = 0;
      for (const jobDoc of publishedJobsSnap.docs) {
        suspendedJobsCount += 1;
        batch.update(jobDoc.ref, {
          status: 'SUSPENDED',
          publishedAt: null,
          moderationNote:
            'Tạm dừng hiển thị do chủ tài khoản đã yêu cầu thu hồi xác minh và xóa dữ liệu cá nhân.',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const erasureAuditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
      batch.set(erasureAuditRef, {
        logId: erasureAuditRef.id,
        actorId: caller.uid,
        actorRole: 'SYSTEM',
        actionType: 'USER_DATA_ERASURE',
        targetUserId: caller.uid,
        targetResourcePath: `profiles/${caller.uid}`,
        summary: `Chủ thể dữ liệu yêu cầu xóa hồ sơ định danh & thu hồi xác minh Cấp ${currentTier} -> ${downgradedTier}${body.reason ? ` (${body.reason})` : ''}.`,
        ipHash: hashIpAddress(req.ip),
        createdAt: FieldValue.serverTimestamp(),
      });

      if (suspendedJobsCount > 0) {
        const cascadeAuditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
        batch.set(cascadeAuditRef, {
          logId: cascadeAuditRef.id,
          actorId: caller.uid,
          actorRole: 'SYSTEM',
          actionType: 'CASCADE_REVOKE_JOBS',
          targetUserId: caller.uid,
          targetResourcePath: `job_posts?authorUserId=${caller.uid}`,
          summary: `Thu hồi hiển thị ${suspendedJobsCount} tin PUBLISHED do người dùng xóa dữ liệu xác minh.`,
          ipHash: hashIpAddress(req.ip),
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      await batch.commit();

      const syncResult = await syncUserVerificationClaims(caller.uid, {
        actorId: caller.uid,
        actorRole: 'SYSTEM',
        ipAddress: req.ip,
        reason: 'Hạ cấp Custom Claims sau khi người dùng xóa dữ liệu định danh (NĐ 13)',
      });

      res.json({
        erased: true,
        previousTier: currentTier,
        newTier: downgradedTier,
        deletedFilesCount: storagePurge.deletedFilesCount,
        redactedRecordsCount,
        suspendedJobsCount,
        claims: syncResult.claims,
      });
    } catch (error) {
      handleServerRouteError(res, error, 'Không thể xử lý yêu cầu xóa dữ liệu cá nhân.');
    }
  });

  app.post('/api/internal/cron/cleanup-orphaned-kyc', async (req, res) => {
    try {
      const configuredCronSecret = process.env.CRON_SECRET?.trim() ?? '';
      const providedCronSecret = String(req.headers['x-cron-secret'] ?? '');

      let actorId: string | null = null;
      if (configuredCronSecret.length >= 16 && providedCronSecret.length > 0) {
        const a = Buffer.from(configuredCronSecret);
        const b = Buffer.from(providedCronSecret);
        if (a.length === b.length && timingSafeEqual(a, b)) {
          actorId = 'SYSTEM_CRON';
        }
      }

      if (!actorId) {
        const caller = await verifyCallerIdToken(req.headers.authorization);
        if (caller.isAdmin !== true) {
          res.status(403).json({
            error: 'Chỉ Cloud Scheduler (x-cron-secret) hoặc Admin (isAdmin === true) mới được chạy dọn dẹp KYC mồ côi.',
            code: 'CRON_FORBIDDEN',
          });
          return;
        }
        actorId = caller.uid;
      }

      const maxAgeDays =
        typeof req.body?.maxAgeDays === 'number' && Number.isFinite(req.body.maxAgeDays)
          ? req.body.maxAgeDays
          : 7;

      const result = await cleanupOrphanedKycDocuments({
        actorId,
        maxAgeDays,
        ipAddress: req.ip,
      });

      res.json(result);
    } catch (error) {
      handleServerRouteError(res, error, 'Lỗi chạy tiến trình dọn dẹp tệp KYC mồ côi.');
    }
  });

  // Never let unmatched /api/* requests or Express body-parser errors fall through to HTML SPA pages
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'API endpoint không tồn tại.',
      code: 'API_NOT_FOUND',
    });
  });

  app.use(
    '/api',
    (err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      const isSyntaxError =
        err instanceof SyntaxError &&
        typeof err === 'object' &&
        err !== null &&
        'body' in err;
      const safeStatus = isSyntaxError ? 400 : status >= 400 && status < 600 ? status : 500;
      const message = isSyntaxError
        ? 'Dữ liệu JSON gửi lên không hợp lệ.'
        : err instanceof Error && err.message
          ? err.message
          : 'Lỗi xử lý yêu cầu API.';
      res.status(safeStatus).json({
        error: message,
        code: isSyntaxError ? 'INVALID_JSON_BODY' : 'API_MIDDLEWARE_ERROR',
      });
    },
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

const port = Number(process.env.PORT ?? 3000);
createAppServer().then((app) => {
  app.listen(port, '0.0.0.0', () => {
    console.log(`FirstWork Verification Server listening on port ${port}`);
  });
});
