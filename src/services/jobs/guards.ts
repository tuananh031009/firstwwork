import { FirebaseVerificationServerError } from '../../lib/firebase/claims.ts';
import {
  FIELD_LIMITS,
  LOW_RISK_CATEGORIES,
  type JobPostMutationIntent,
  type VerificationTier,
} from '../../types/verification.ts';

export interface ProfileGuardRecord {
  verificationTier?: number;
  isSuspended?: boolean;
  monthlyLowRiskPostsCount?: number;
  monthlyPostsResetAt?: unknown;
}

export interface BusinessGuardRecord {
  verificationStatus?: string;
  allowedJobCategories?: string[];
}

export interface JobPermissionCheckInput {
  profile: ProfileGuardRecord | null;
  businessVerification: BusinessGuardRecord | null;
  intent: JobPostMutationIntent;
  jobCategory: string;
  isUpdatingExistingNonDraft?: boolean;
  now?: Date;
}

export interface JobPermissionCheckResult {
  tier: VerificationTier;
  effectiveMonthlyCount: number;
  needsMonthlyReset: boolean;
  isTrustedTier3: boolean;
}

function toJsDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate();
  }
  return null;
}

export function isSameCalendarMonth(a: Date, b: Date): boolean {
  return a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth();
}

export function assertJobPostingPermission(
  input: JobPermissionCheckInput,
): JobPermissionCheckResult {
  const now = input.now ?? new Date();
  const profile = input.profile;

  if (profile?.isSuspended) {
    throw new FirebaseVerificationServerError(
      'Tài khoản đang bị tạm giới hạn do vi phạm hoặc cảnh báo an toàn, không thể tạo hoặc chỉnh sửa tin tuyển dụng.',
      403,
      'ACCOUNT_SUSPENDED',
    );
  }

  const rawTier = typeof profile?.verificationTier === 'number' ? profile.verificationTier : 0;
  const tier: VerificationTier =
    rawTier === 3 || rawTier === 2 || rawTier === 1 ? rawTier : 0;

  const resetAt = toJsDate(profile?.monthlyPostsResetAt);
  const needsMonthlyReset = !resetAt || !isSameCalendarMonth(resetAt, now);
  const effectiveMonthlyCount = needsMonthlyReset
    ? 0
    : typeof profile?.monthlyLowRiskPostsCount === 'number'
      ? profile.monthlyLowRiskPostsCount
      : 0;

  if (input.intent === 'SAVE_DRAFT') {
    return {
      tier,
      effectiveMonthlyCount,
      needsMonthlyReset,
      isTrustedTier3: false,
    };
  }

  // Tier 0 & Tier 1: Strictly forbidden from submitting/publishing
  if (tier < 2) {
    throw new FirebaseVerificationServerError(
      `Tài khoản Cấp ${tier} chỉ được phép lưu bản nháp (DRAFT). Vui lòng hoàn tất xác minh danh tính Cấp 2 để gửi duyệt hoặc đăng tin tuyển dụng.`,
      403,
      'TIER_INSUFFICIENT_FOR_PUBLISH',
    );
  }

  // Tier 2: Only LOW_RISK_CATEGORIES and max 3 posts/month
  if (tier === 2) {
    if (!(LOW_RISK_CATEGORIES as readonly string[]).includes(input.jobCategory)) {
      throw new FirebaseVerificationServerError(
        `Tài khoản Cấp 2 chỉ được đăng công việc thuộc nhóm rủi ro thấp (LOW_RISK_CATEGORIES). Danh mục "${input.jobCategory}" yêu cầu nâng cấp xác minh Doanh nghiệp / Cửa hàng Cấp 3.`,
        403,
        'TIER3_REQUIRED_FOR_CATEGORY',
      );
    }

    if (
      !input.isUpdatingExistingNonDraft &&
      effectiveMonthlyCount >= FIELD_LIMITS.TIER_2_MONTHLY_LOW_RISK_LIMIT
    ) {
      throw new FirebaseVerificationServerError(
        `Bạn đã đạt giới hạn ${FIELD_LIMITS.TIER_2_MONTHLY_LOW_RISK_LIMIT} tin/tháng của tài khoản Cấp 2. Vui lòng nâng cấp lên Cấp 3 để đăng tin không giới hạn.`,
        403,
        'MONTHLY_LIMIT_EXCEEDED',
      );
    }

    return {
      tier,
      effectiveMonthlyCount,
      needsMonthlyReset,
      isTrustedTier3: false,
    };
  }

  // Tier 3: Must have APPROVED BusinessVerification & category inside approved scope
  if (
    !input.businessVerification ||
    input.businessVerification.verificationStatus !== 'APPROVED'
  ) {
    throw new FirebaseVerificationServerError(
      'Hồ sơ Doanh nghiệp / Cửa hàng Cấp 3 chưa được duyệt APPROVED. Vui lòng hoàn tất kiểm duyệt doanh nghiệp trước khi đăng tin theo phạm vi Cấp 3.',
      403,
      'TIER3_BUSINESS_NOT_APPROVED',
    );
  }

  const allowedCategories = Array.isArray(input.businessVerification.allowedJobCategories)
    ? input.businessVerification.allowedJobCategories
    : [];

  if (!allowedCategories.includes(input.jobCategory)) {
    throw new FirebaseVerificationServerError(
      `Danh mục "${input.jobCategory}" nằm ngoài phạm vi ngành nghề đã được duyệt của doanh nghiệp (${allowedCategories.join(', ') || 'chưa có'}).`,
      403,
      'JOB_CATEGORY_OUT_OF_BUSINESS_SCOPE',
    );
  }

  return {
    tier,
    effectiveMonthlyCount,
    needsMonthlyReset,
    isTrustedTier3: true,
  };
}
