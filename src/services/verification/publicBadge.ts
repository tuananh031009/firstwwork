import { adminDb } from '../../lib/firebase/admin.ts';
import {
  FIRESTORE_COLLECTIONS,
  PublicEmployerBadgeSchema,
  SafeIdSchema,
  type PublicEmployerBadge,
  type VerificationTier,
} from '../../types/verification.ts';

function toIsoDate(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

/**
 * Server-side public badge resolver.
 * Strictly strips all private PII (CCCD, tax code, registration number, internal exact address, phone, email).
 */
export async function getPublicEmployerBadge(rawUserId: string): Promise<PublicEmployerBadge | null> {
  const userId = SafeIdSchema.parse(rawUserId);

  const [profileSnap, businessSnap, locationSnap] = await Promise.all([
    adminDb.collection(FIRESTORE_COLLECTIONS.PROFILES).doc(userId).get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.BUSINESS_VERIFICATIONS)
      .where('userId', '==', userId)
      .where('verificationStatus', '==', 'APPROVED')
      .limit(1)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.BUSINESS_LOCATIONS)
      .where('userId', '==', userId)
      .where('verificationStatus', '==', 'APPROVED')
      .limit(1)
      .get(),
  ]);

  if (!profileSnap.exists) {
    return null;
  }

  const profile = profileSnap.data()!;
  const tier = (typeof profile.verificationTier === 'number' ? profile.verificationTier : 0) as VerificationTier;
  const isSuspended = Boolean(profile.isSuspended);

  if (isSuspended || tier < 3 || businessSnap.empty) {
    return PublicEmployerBadgeSchema.parse({
      userId,
      verificationTier: isSuspended ? 0 : tier,
      isVerifiedBusiness: false,
      badgeLabel:
        isSuspended
          ? 'Tài khoản tạm giới hạn'
          : tier === 2
            ? 'Cá nhân đã xác minh'
            : 'Chưa xác minh danh tính',
      businessName: null,
      entityType: null,
      industryCategory: null,
      allowedJobCategories: [],
      publicDistrict: null,
      verifiedAt: null,
    });
  }

  const business = businessSnap.docs[0].data();
  const location = locationSnap.empty ? null : locationSnap.docs[0].data();

  return PublicEmployerBadgeSchema.parse({
    userId,
    verificationTier: 3,
    isVerifiedBusiness: true,
    badgeLabel: 'Doanh nghiệp / Cửa hàng đã xác minh (Cấp 3)',
    businessName: String(business.businessName),
    entityType: business.entityType,
    industryCategory: String(business.industryCategory),
    allowedJobCategories: Array.isArray(business.allowedJobCategories)
      ? business.allowedJobCategories.map(String).slice(0, 10)
      : [],
    publicDistrict: location ? String(location.publicAddress) : null,
    verifiedAt: toIsoDate(business.verifiedAt),
  });
}
