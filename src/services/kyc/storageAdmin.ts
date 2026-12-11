import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, adminStorage } from '../../lib/firebase/admin.ts';
import { FirebaseVerificationServerError, hashIpAddress } from '../../lib/firebase/claims.ts';
import { FIRESTORE_COLLECTIONS, PATTERNS } from '../../types/verification.ts';

export interface SignedKycUrlResult {
  signedUrl: string;
  expiresAt: string;
  documentId: string;
  documentKind: string;
  storagePath: string;
  auditLogId: string;
}

export interface PurgeKycDocumentsResult {
  purgedCount: number;
  failedCount: number;
  documentIds: string[];
}

export async function createSignedKycUrlAndAudit(params: {
  adminUid: string;
  requestId: string;
  documentId: string;
  ipAddress?: string;
}): Promise<SignedKycUrlResult> {
  const docRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.VERIFICATION_DOCUMENTS)
    .doc(params.documentId);
  const docSnap = await docRef.get();

  if (!docSnap.exists) {
    throw new FirebaseVerificationServerError(
      'Không tìm thấy metadata tài liệu xác minh.',
      404,
      'DOCUMENT_NOT_FOUND',
    );
  }

  const docData = docSnap.data()!;
  const targetUserId = String(docData.userId);
  const requestId = String(docData.requestId);
  const storagePath = String(docData.storagePath);
  const documentKind = String(docData.documentKind);

  if (requestId !== params.requestId) {
    throw new FirebaseVerificationServerError(
      'Tài liệu không thuộc yêu cầu xác minh đang xem.',
      400,
      'DOCUMENT_REQUEST_MISMATCH',
    );
  }

  if (docData.purgeStatus === 'PURGED') {
    throw new FirebaseVerificationServerError(
      'Tệp ảnh gốc đã được tự động xóa khỏi Storage sau khi hoàn tất kiểm duyệt.',
      410,
      'DOCUMENT_PURGED',
    );
  }

  if (
    !PATTERNS.STORAGE_PRIVATE_PATH.test(storagePath) ||
    !storagePath.startsWith(`kyc-private/${targetUserId}/${requestId}/`)
  ) {
    throw new FirebaseVerificationServerError(
      'Đường dẫn tệp không hợp lệ.',
      400,
      'INVALID_STORAGE_PATH',
    );
  }

  const expiresMs = Date.now() + 5 * 60 * 1000;
  const expiresAt = new Date(expiresMs).toISOString();

  // Always log VIEW_SENSITIVE_DOCUMENT into audit_logs when Admin accesses sensitive KYC media
  const auditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
  await auditRef.set({
    logId: auditRef.id,
    actorId: params.adminUid,
    actorRole: 'ADMIN',
    actionType: 'VIEW_SENSITIVE_DOCUMENT',
    targetUserId,
    targetResourcePath: storagePath,
    summary: `Admin tạo Signed URL (5 phút) xem tài liệu ${documentKind} của hồ sơ ${requestId}.`,
    ipHash: hashIpAddress(params.ipAddress),
    createdAt: FieldValue.serverTimestamp(),
  });

  try {
    const file = adminStorage.bucket().file(storagePath);
    const [signedUrl] = await file.getSignedUrl({
      version: 'v4',
      action: 'read',
      expires: expiresMs,
    });

    return {
      signedUrl,
      expiresAt,
      documentId: params.documentId,
      documentKind,
      storagePath,
      auditLogId: auditRef.id,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('signBlob') || msg.includes('PERMISSION_DENIED') || msg.includes('iam')) {
      throw new FirebaseVerificationServerError(
        'Đã ghi Audit Log VIEW_SENSITIVE_DOCUMENT, nhưng service account chưa có quyền IAM iam.serviceAccounts.signBlob để ký Signed URL trên Storage.',
        403,
        'STORAGE_SIGNING_IAM_REQUIRED',
      );
    }
    throw new FirebaseVerificationServerError(
      `Không thể tạo Signed URL xem tài liệu: ${msg}`,
      502,
      'SIGNED_URL_FAILED',
    );
  }
}

export async function purgeVerificationRequestDocuments(params: {
  adminUid: string;
  userId: string;
  requestId: string;
  ipAddress?: string;
}): Promise<PurgeKycDocumentsResult> {
  const docsSnap = await adminDb
    .collection(FIRESTORE_COLLECTIONS.VERIFICATION_DOCUMENTS)
    .where('requestId', '==', params.requestId)
    .where('userId', '==', params.userId)
    .limit(20)
    .get();

  let purgedCount = 0;
  let failedCount = 0;
  const documentIds: string[] = [];

  for (const docSnap of docsSnap.docs) {
    const data = docSnap.data();
    if (data.purgeStatus === 'PURGED') {
      continue;
    }

    const storagePath = String(data.storagePath);
    let deletedOk = false;
    try {
      await adminStorage.bucket().file(storagePath).delete({ ignoreNotFound: true });
      deletedOk = true;
    } catch {
      deletedOk = false;
    }

    const batch = adminDb.batch();
    batch.update(docSnap.ref, {
      purgeStatus: deletedOk ? 'PURGED' : 'PURGE_FAILED',
      purgedAt: deletedOk ? FieldValue.serverTimestamp() : null,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const auditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
    batch.set(auditRef, {
      logId: auditRef.id,
      actorId: params.adminUid,
      actorRole: 'ADMIN',
      actionType: 'PURGE_KYC_DOCUMENT',
      targetUserId: params.userId,
      targetResourcePath: storagePath,
      summary: deletedOk
        ? `Xóa tự động tệp KYC gốc ${data.documentKind} sau kiểm duyệt hồ sơ ${params.requestId}.`
        : `Không thể xóa tệp KYC ${storagePath} khỏi Storage (đánh dấu PURGE_FAILED để retry).`,
      ipHash: hashIpAddress(params.ipAddress),
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();
    documentIds.push(docSnap.id);
    if (deletedOk) {
      purgedCount += 1;
    } else {
      failedCount += 1;
    }
  }

  return { purgedCount, failedCount, documentIds };
}

/**
 * Purges all KYC/KYB files stored under `kyc-private/{userId}/` during user-initiated
 * Decree 13 data erasure or account verification revocation.
 */
export async function purgeAllUserKycFiles(userId: string): Promise<{
  deletedFilesCount: number;
  storageErrorsCount: number;
}> {
  let deletedFilesCount = 0;
  let storageErrorsCount = 0;

  try {
    const [files] = await adminStorage
      .bucket()
      .getFiles({ prefix: `kyc-private/${userId}/`, maxResults: 200 });

    for (const file of files) {
      try {
        await file.delete({ ignoreNotFound: true });
        deletedFilesCount += 1;
      } catch {
        storageErrorsCount += 1;
      }
    }
  } catch {
    storageErrorsCount += 1;
  }

  return { deletedFilesCount, storageErrorsCount };
}

export interface OrphanKycCleanupResult {
  maxAgeDays: number;
  cutoffIso: string;
  scannedFilesCount: number;
  deletedOrphanFilesCount: number;
  purgedDocumentRecordsCount: number;
  auditLogId: string;
  storageScanNote: string | null;
}

/**
 * Scheduled / Cron cleanup for orphaned files in `kyc-private/` older than 7 days
 * whose verification request was never submitted (`NOT_STARTED`, `ACTION_REQUIRED`, `REVERIFY_REQUIRED`)
 * or has no matching active `PENDING` request.
 */
export async function cleanupOrphanedKycDocuments(params: {
  actorId: string;
  maxAgeDays?: number;
  ipAddress?: string;
}): Promise<OrphanKycCleanupResult> {
  const maxAgeDays = Math.max(1, Math.min(90, params.maxAgeDays ?? 7));
  const cutoffMs = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  const cutoffIso = new Date(cutoffMs).toISOString();

  // 1. Collect all currently active PENDING requestIds so we never delete files awaiting review
  const pendingReqSnap = await adminDb
    .collection(FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS)
    .where('status', '==', 'PENDING')
    .limit(500)
    .get();
  const activePendingRequestIds = new Set(pendingReqSnap.docs.map((d) => d.id));

  let scannedFilesCount = 0;
  let deletedOrphanFilesCount = 0;
  let purgedDocumentRecordsCount = 0;
  let storageScanNote: string | null = null;

  // 2. Clean up stale verification_documents records not belonging to PENDING requests & older than cutoff
  const activeDocRecordsSnap = await adminDb
    .collection(FIRESTORE_COLLECTIONS.VERIFICATION_DOCUMENTS)
    .where('purgeStatus', '==', 'ACTIVE')
    .limit(300)
    .get();

  for (const docSnap of activeDocRecordsSnap.docs) {
    const data = docSnap.data();
    const requestId = String(data.requestId ?? '');
    if (activePendingRequestIds.has(requestId)) {
      continue;
    }
    const createdAtMs =
      data.createdAt && typeof data.createdAt === 'object' && 'toDate' in data.createdAt
        ? (data.createdAt as { toDate: () => Date }).toDate().getTime()
        : 0;
    if (!createdAtMs || createdAtMs > cutoffMs) {
      continue;
    }

    const storagePath = String(data.storagePath ?? '');
    if (storagePath && PATTERNS.STORAGE_PRIVATE_PATH.test(storagePath)) {
      try {
        await adminStorage.bucket().file(storagePath).delete({ ignoreNotFound: true });
        deletedOrphanFilesCount += 1;
      } catch {
        // Record still transitions or notes failure cleanly
      }
    }

    await docSnap.ref.update({
      purgeStatus: 'PURGED',
      purgedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    purgedDocumentRecordsCount += 1;
  }

  // 3. Scan Storage `kyc-private/` directly for unsubmitted uploads without Firestore metadata
  try {
    const [files] = await adminStorage
      .bucket()
      .getFiles({ prefix: 'kyc-private/', maxResults: 500 });

    scannedFilesCount = files.length;
    for (const file of files) {
      const segments = file.name.split('/');
      if (segments.length < 4 || segments[0] !== 'kyc-private') continue;
      const requestId = segments[2];
      if (activePendingRequestIds.has(requestId)) continue;

      const timeCreated = file.metadata?.timeCreated ? Date.parse(String(file.metadata.timeCreated)) : NaN;
      if (Number.isNaN(timeCreated) || timeCreated > cutoffMs) continue;

      try {
        await file.delete({ ignoreNotFound: true });
        deletedOrphanFilesCount += 1;
      } catch {
        // Continue sweeping remaining orphaned objects
      }
    }
  } catch (error) {
    storageScanNote =
      error instanceof Error
        ? `Quét trực tiếp Storage bỏ qua do thiếu quyền IAM: ${error.message}`
        : 'Không thể quét trực tiếp Storage.';
  }

  const auditRef = adminDb.collection(FIRESTORE_COLLECTIONS.AUDIT_LOGS).doc();
  await auditRef.set({
    logId: auditRef.id,
    actorId: params.actorId,
    actorRole: params.actorId === 'SYSTEM_CRON' ? 'SYSTEM' : 'ADMIN',
    actionType: 'ORPHAN_KYC_CLEANUP',
    targetUserId: 'SYSTEM',
    targetResourcePath: 'kyc-private/*',
    summary: `Dọn dẹp tệp KYC mồ côi > ${maxAgeDays} ngày: quét ${scannedFilesCount} tệp, xóa ${deletedOrphanFilesCount} tệp, cập nhật ${purgedDocumentRecordsCount} bản ghi.`,
    ipHash: hashIpAddress(params.ipAddress),
    createdAt: FieldValue.serverTimestamp(),
  });

  return {
    maxAgeDays,
    cutoffIso,
    scannedFilesCount,
    deletedOrphanFilesCount,
    purgedDocumentRecordsCount,
    auditLogId: auditRef.id,
    storageScanNote,
  };
}

