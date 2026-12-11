import { z } from 'zod';

/**
 * Shared boundary constants & regex patterns.
 * Synchronized 1:1 with firebase-blueprint.json and firestore.rules.
 */
export const FIELD_LIMITS = {
  ID_MIN: 1,
  ID_MAX: 128,
  DISPLAY_NAME_MIN: 2,
  DISPLAY_NAME_MAX: 80,
  EMAIL_MAX: 254,
  FULL_NAME_MIN: 2,
  FULL_NAME_MAX: 120,
  BUSINESS_NAME_MIN: 2,
  BUSINESS_NAME_MAX: 160,
  INDUSTRY_MAX: 80,
  PUBLIC_ADDRESS_MIN: 4,
  PUBLIC_ADDRESS_MAX: 160,
  INTERNAL_ADDRESS_MIN: 8,
  INTERNAL_ADDRESS_MAX: 300,
  REASON_MAX: 500,
  NOTES_MAX: 1000,
  DESCRIPTION_MIN: 10,
  DESCRIPTION_MAX: 1000,
  STORAGE_PATH_MAX: 512,
  SHA256_LENGTH: 64,
  PROVIDER_TX_MAX: 128,
  MASKED_VALUE_MAX: 32,
  NATIONALITY_MAX: 64,
  JOB_CATEGORY_ITEM_MAX: 48,
  ALLOWED_JOB_CATEGORIES_MAX: 10,
  VIOLATION_FLAGS_MAX: 20,
  ACTION_REQUIRED_FIELDS_MAX: 10,
  MAX_KYC_FILE_BYTES: 5 * 1024 * 1024, // 5 MB
  TIER_2_MONTHLY_LOW_RISK_LIMIT: 3,
  JOB_TITLE_MIN: 5,
  JOB_TITLE_MAX: 160,
  JOB_DESCRIPTION_MIN: 20,
  JOB_DESCRIPTION_MAX: 4000,
  JOB_TASK_DETAILS_MIN: 10,
  JOB_TASK_DETAILS_MAX: 1000,
  WORKPLACE_ADDRESS_MIN: 4,
  WORKPLACE_ADDRESS_MAX: 300,
  MAX_HOURLY_WAGE_VND: 50_000_000,
  REPORT_AUTO_HIDE_THRESHOLD: 3,
} as const;

export const PATTERNS = {
  ID: /^[a-zA-Z0-9_-]+$/,
  ID_RULE: '^[a-zA-Z0-9_\\-]+$',
  MASKED_ID: /^\*{3,}[0-9A-Za-z]{2,4}$/,
  MASKED_ID_RULE: '^\\*{3,}[0-9A-Za-z]{2,4}$',
  MASKED_DOB: /^\*\*\/(0[1-9]|1[0-2])\/(19|20)[0-9]{2}$/,
  MASKED_DOB_RULE: '^\\*\\*/(0[1-9]|1[0-2])/(19|20)[0-9]{2}$',
  MASKED_PHONE: /^\*{3,}[0-9]{3,4}$/,
  MASKED_PHONE_RULE: '^\\*{3,}[0-9]{3,4}$',
  STORAGE_PRIVATE_PATH: /^kyc-private\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/,
  STORAGE_PRIVATE_PATH_RULE: '^kyc-private/[a-zA-Z0-9_\\-]+/[a-zA-Z0-9_\\-]+/[a-zA-Z0-9._\\-]+$',
  SHA256: /^[a-f0-9]{64}$/,
  SHA256_RULE: '^[a-f0-9]{64}$',
} as const;

export const FIRESTORE_COLLECTIONS = {
  PROFILES: 'profiles',
  VERIFICATION_REQUESTS: 'verification_requests',
  IDENTITY_VERIFICATIONS: 'identity_verifications',
  BUSINESS_VERIFICATIONS: 'business_verifications',
  BUSINESS_LOCATIONS: 'business_locations',
  VERIFICATION_DOCUMENTS: 'verification_documents',
  JOB_POSTS: 'job_posts',
  JOB_RISK_ASSESSMENTS: 'job_risk_assessments',
  MODERATION_LOGS: 'moderation_logs',
  AUDIT_LOGS: 'audit_logs',
  USER_REPORTS: 'user_reports',
  ADMIN_ALERTS: 'admin_alerts',
  ADMINS: 'admins',
} as const;

/**
 * Enums & Union Literals
 */
export const VerificationTierSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);
export type VerificationTier = z.infer<typeof VerificationTierSchema>;

export const ProfileOverallStatusSchema = z.enum([
  'UNVERIFIED',
  'BASIC',
  'PENDING_KYC',
  'VERIFIED_INDIVIDUAL',
  'VERIFIED_BUSINESS',
  'ACTION_REQUIRED',
  'SUSPENDED',
]);
export type ProfileOverallStatus = z.infer<typeof ProfileOverallStatusSchema>;

export const UserRoleSchema = z.enum(['USER', 'MODERATOR', 'ADMIN']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const VerificationRequestStatusSchema = z.enum([
  'NOT_STARTED',
  'PENDING',
  'ACTION_REQUIRED',
  'APPROVED',
  'REJECTED',
  'REVERIFY_REQUIRED',
]);
export type VerificationRequestStatus = z.infer<typeof VerificationRequestStatusSchema>;

export const VerificationTypeSchema = z.enum([
  'BASIC_CONTACT',
  'INDIVIDUAL_KYC',
  'BUSINESS_KYB',
]);
export type VerificationType = z.infer<typeof VerificationTypeSchema>;

export const KycProviderNameSchema = z.enum([
  'MANUAL_CONTROLLED',
  'VNPT_EKYC',
  'FPT_EKYC',
  'ZALO_EKYC',
]);
export type KycProviderName = z.infer<typeof KycProviderNameSchema>;

export const IdentityDocumentTypeSchema = z.enum(['CCCD', 'PASSPORT', 'CMND']);
export type IdentityDocumentType = z.infer<typeof IdentityDocumentTypeSchema>;

export const FaceMatchConfidenceBandSchema = z.enum([
  'HIGH',
  'MEDIUM',
  'LOW',
  'MANUAL_REVIEW',
]);
export type FaceMatchConfidenceBand = z.infer<typeof FaceMatchConfidenceBandSchema>;

export const BusinessEntityTypeSchema = z.enum([
  'SOLO_SHOP',
  'HOUSEHOLD_BUSINESS',
  'ENTERPRISE',
]);
export type BusinessEntityType = z.infer<typeof BusinessEntityTypeSchema>;

export const SubmitterRoleSchema = z.enum(['OWNER', 'AUTHORIZED_REPRESENTATIVE']);
export type SubmitterRole = z.infer<typeof SubmitterRoleSchema>;

export const STANDARD_INDUSTRY_CATEGORIES = [
  {
    industry: 'F&B - Nhà hàng, Quán cà phê',
    jobCategories: ['Phục vụ bàn', 'Pha chế (Barista/Bartender)', 'Phụ bếp', 'Thu ngân F&B', 'Giao đồ ăn nội bộ'],
  },
  {
    industry: 'Bán lẻ & Cửa hàng tiện lợi',
    jobCategories: ['Nhân viên bán hàng', 'Thu ngân cửa hàng', 'Kiểm kho & Sắp xếp kệ', 'Tư vấn khách hàng'],
  },
  {
    industry: 'Sự kiện, Hội chợ & Activation',
    jobCategories: ['PG / PB sự kiện', 'Hỗ trợ kỹ thuật sân khấu', 'Điều phối khách mời', 'Phát mẫu dùng thử'],
  },
  {
    industry: 'Kho vận & Giao nhận',
    jobCategories: ['Đóng gói hàng hóa', 'Phân loại bưu kiện', 'Giao hàng nội thành', 'Kiểm kê kho'],
  },
  {
    industry: 'Văn phòng, Hành chính & CSKH',
    jobCategories: ['Trực tổng đài CSKH', 'Nhập liệu văn phòng', 'Trợ lý hành chính', 'Tuyển dụng cộng tác viên'],
  },
  {
    industry: 'Giáo dục, Trung tâm & Gia sư',
    jobCategories: ['Trợ giảng lớp học', 'Gia sư môn học', 'Tư vấn tuyển sinh', 'Giám thị'],
  },
] as const;

export const LOW_RISK_CATEGORIES = [
  'Phục vụ bàn',
  'Pha chế (Barista/Bartender)',
  'Nhân viên bán hàng',
  'Thu ngân cửa hàng',
  'Kiểm kho & Sắp xếp kệ',
  'Đóng gói hàng hóa',
  'Phát mẫu dùng thử',
  'Nhập liệu văn phòng',
  'Trợ giảng lớp học',
] as const;

export const ALL_JOB_CATEGORIES: readonly string[] = STANDARD_INDUSTRY_CATEGORIES.flatMap(
  (group) => [...group.jobCategories],
);

export const DEFAULT_WAGE_BENCHMARK = { minHourlyVnd: 20_000, maxHourlyVnd: 160_000 } as const;

export const CATEGORY_WAGE_BENCHMARKS: Record<
  string,
  { minHourlyVnd: number; maxHourlyVnd: number }
> = {
  'Phục vụ bàn': { minHourlyVnd: 20_000, maxHourlyVnd: 80_000 },
  'Pha chế (Barista/Bartender)': { minHourlyVnd: 22_000, maxHourlyVnd: 110_000 },
  'Phụ bếp': { minHourlyVnd: 22_000, maxHourlyVnd: 95_000 },
  'Thu ngân F&B': { minHourlyVnd: 22_000, maxHourlyVnd: 85_000 },
  'Giao đồ ăn nội bộ': { minHourlyVnd: 24_000, maxHourlyVnd: 120_000 },
  'Nhân viên bán hàng': { minHourlyVnd: 20_000, maxHourlyVnd: 90_000 },
  'Thu ngân cửa hàng': { minHourlyVnd: 22_000, maxHourlyVnd: 90_000 },
  'Kiểm kho & Sắp xếp kệ': { minHourlyVnd: 22_000, maxHourlyVnd: 95_000 },
  'Tư vấn khách hàng': { minHourlyVnd: 22_000, maxHourlyVnd: 130_000 },
  'PG / PB sự kiện': { minHourlyVnd: 35_000, maxHourlyVnd: 250_000 },
  'Hỗ trợ kỹ thuật sân khấu': { minHourlyVnd: 35_000, maxHourlyVnd: 220_000 },
  'Điều phối khách mời': { minHourlyVnd: 30_000, maxHourlyVnd: 180_000 },
  'Phát mẫu dùng thử': { minHourlyVnd: 22_000, maxHourlyVnd: 120_000 },
  'Đóng gói hàng hóa': { minHourlyVnd: 20_000, maxHourlyVnd: 85_000 },
  'Phân loại bưu kiện': { minHourlyVnd: 22_000, maxHourlyVnd: 95_000 },
  'Giao hàng nội thành': { minHourlyVnd: 25_000, maxHourlyVnd: 140_000 },
  'Kiểm kê kho': { minHourlyVnd: 24_000, maxHourlyVnd: 110_000 },
  'Trực tổng đài CSKH': { minHourlyVnd: 24_000, maxHourlyVnd: 120_000 },
  'Nhập liệu văn phòng': { minHourlyVnd: 22_000, maxHourlyVnd: 120_000 },
  'Trợ lý hành chính': { minHourlyVnd: 25_000, maxHourlyVnd: 150_000 },
  'Tuyển dụng cộng tác viên': { minHourlyVnd: 25_000, maxHourlyVnd: 150_000 },
  'Trợ giảng lớp học': { minHourlyVnd: 35_000, maxHourlyVnd: 200_000 },
  'Gia sư môn học': { minHourlyVnd: 60_000, maxHourlyVnd: 350_000 },
  'Tư vấn tuyển sinh': { minHourlyVnd: 25_000, maxHourlyVnd: 150_000 },
  'Giám thị': { minHourlyVnd: 30_000, maxHourlyVnd: 160_000 },
};

export const VerificationDocumentKindSchema = z.enum([
  'CCCD_FRONT',
  'CCCD_BACK',
  'SELFIE_LIVENESS',
  'STOREFRONT_PHOTO',
  'INTERIOR_PHOTO',
  'BUSINESS_LICENSE',
  'AUTHORIZATION_LETTER',
]);
export type VerificationDocumentKind = z.infer<typeof VerificationDocumentKindSchema>;

export const DocumentPurgeStatusSchema = z.enum([
  'ACTIVE',
  'SCHEDULED',
  'PURGED',
  'PURGE_FAILED',
]);
export type DocumentPurgeStatus = z.infer<typeof DocumentPurgeStatusSchema>;

export const AllowedKycMimeTypeSchema = z.enum([
  'image/jpeg',
  'image/png',
  'image/webp',
]);
export type AllowedKycMimeType = z.infer<typeof AllowedKycMimeTypeSchema>;

export const JobRiskCategorySchema = z.enum([
  'LOW_RISK',
  'MEDIUM_RISK',
  'HIGH_RISK',
]);
export type JobRiskCategory = z.infer<typeof JobRiskCategorySchema>;

export const SystemDecisionSchema = z.enum([
  'AUTO_APPROVE',
  'MANUAL_REVIEW',
  'HOLD_FOR_KYC',
  'REJECT',
]);
export type SystemDecision = z.infer<typeof SystemDecisionSchema>;

export const ModerationTargetTypeSchema = z.enum([
  'VERIFICATION_REQUEST',
  'JOB_POST',
  'BUSINESS_PROFILE',
  'USER',
]);
export type ModerationTargetType = z.infer<typeof ModerationTargetTypeSchema>;

export const ModerationActionSchema = z.enum([
  'APPROVE',
  'REJECT',
  'REQUEST_ACTION',
  'SUSPEND',
  'UNSUSPEND',
  'REVERIFY',
  'HOLD',
]);
export type ModerationAction = z.infer<typeof ModerationActionSchema>;

export const AuditActionTypeSchema = z.enum([
  'VIEW_SENSITIVE_DOCUMENT',
  'VIEW_KYC_SIGNED_URL',
  'SYNC_CUSTOM_CLAIMS',
  'APPROVE_TIER',
  'REJECT_TIER',
  'REQUEST_ACTION_TIER',
  'REQUEST_REVERIFY',
  'PURGE_KYC_DOCUMENT',
  'ORPHAN_KYC_CLEANUP',
  'USER_DATA_ERASURE',
  'SUSPEND_USER',
  'UNSUSPEND_USER',
  'CASCADE_REVOKE_JOBS',
  'RESOLVE_REPORT',
]);
export type AuditActionType = z.infer<typeof AuditActionTypeSchema>;

export const ReportTargetTypeSchema = z.enum(['USER', 'JOB_POST', 'BUSINESS']);
export type ReportTargetType = z.infer<typeof ReportTargetTypeSchema>;

export const ReportReasonCategorySchema = z.enum([
  'FRAUD',
  'FAKE_IDENTITY',
  'OFF_PLATFORM_PAYMENT',
  'IMPERSONATION',
  'HARASSMENT',
  'OTHER',
]);
export type ReportReasonCategory = z.infer<typeof ReportReasonCategorySchema>;

export const ReportStatusSchema = z.enum([
  'OPEN',
  'INVESTIGATING',
  'RESOLVED_ACTION_TAKEN',
  'DISMISSED',
]);
export type ReportStatus = z.infer<typeof ReportStatusSchema>;

/**
 * Reusable Field Schemas
 */
export const SafeIdSchema = z
  .string()
  .min(FIELD_LIMITS.ID_MIN)
  .max(FIELD_LIMITS.ID_MAX)
  .regex(PATTERNS.ID, 'ID chỉ được chứa chữ cái, số, dấu gạch dưới hoặc gạch ngang.');

export const TimestampValueSchema = z.union([
  z.string().datetime(),
  z.object({
    seconds: z.number().int().nonnegative(),
    nanoseconds: z.number().int().nonnegative(),
  }),
]);
export type TimestampValue = z.infer<typeof TimestampValueSchema>;

/**
 * 1. Collection: `profiles/{userId}`
 */
export const ProfileSchema = z.object({
  userId: SafeIdSchema,
  displayName: z
    .string()
    .trim()
    .min(FIELD_LIMITS.DISPLAY_NAME_MIN)
    .max(FIELD_LIMITS.DISPLAY_NAME_MAX),
  email: z.string().email().max(FIELD_LIMITS.EMAIL_MAX),
  emailVerified: z.boolean(),
  phoneVerified: z.boolean(),
  phoneMasked: z
    .string()
    .max(FIELD_LIMITS.MASKED_VALUE_MAX)
    .regex(PATTERNS.MASKED_PHONE)
    .nullable(),
  verificationTier: VerificationTierSchema,
  overallStatus: ProfileOverallStatusSchema,
  isSuspended: z.boolean(),
  suspensionReason: z.string().max(FIELD_LIMITS.REASON_MAX).nullable(),
  role: UserRoleSchema,
  monthlyLowRiskPostsCount: z.number().int().min(0).max(10000),
  monthlyPostsResetAt: TimestampValueSchema.nullable(),
  claimsSyncedAt: TimestampValueSchema.nullable(),
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type Profile = z.infer<typeof ProfileSchema>;

export const UpdateOwnProfileInputSchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(FIELD_LIMITS.DISPLAY_NAME_MIN, 'Tên hiển thị tối thiểu 2 ký tự.')
      .max(FIELD_LIMITS.DISPLAY_NAME_MAX, 'Tên hiển thị tối đa 80 ký tự.'),
  })
  .strict();
export type UpdateOwnProfileInput = z.infer<typeof UpdateOwnProfileInputSchema>;

/**
 * 2. Collection: `verification_requests/{requestId}`
 */
export const VerificationRequestSchema = z.object({
  requestId: SafeIdSchema,
  userId: SafeIdSchema,
  targetTier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  verificationType: VerificationTypeSchema,
  status: VerificationRequestStatusSchema,
  providerName: KycProviderNameSchema,
  providerTransactionId: z.string().max(FIELD_LIMITS.PROVIDER_TX_MAX).nullable(),
  submittedAt: TimestampValueSchema.nullable(),
  reviewedAt: TimestampValueSchema.nullable(),
  reviewedBy: SafeIdSchema.nullable(),
  rejectionReason: z.string().max(FIELD_LIMITS.REASON_MAX).nullable(),
  actionRequiredFields: z
    .array(z.string().min(1).max(64))
    .max(FIELD_LIMITS.ACTION_REQUIRED_FIELDS_MAX),
  expiresAt: TimestampValueSchema.nullable(),
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type VerificationRequest = z.infer<typeof VerificationRequestSchema>;

export const CreateVerificationRequestInputSchema = z
  .object({
    targetTier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    verificationType: VerificationTypeSchema,
  })
  .strict()
  .refine(
    (data) =>
      (data.targetTier === 1 && data.verificationType === 'BASIC_CONTACT') ||
      (data.targetTier === 2 && data.verificationType === 'INDIVIDUAL_KYC') ||
      (data.targetTier === 3 && data.verificationType === 'BUSINESS_KYB'),
    { message: 'Loại xác minh không khớp với cấp độ mục tiêu.' },
  );
export type CreateVerificationRequestInput = z.infer<typeof CreateVerificationRequestInputSchema>;

/**
 * 3. Collection: `identity_verifications/{verificationId}`
 * Tuân thủ Nghị định 13/2023/NĐ-CP: KHÔNG lưu dữ liệu sinh trắc học thô hay số CCCD gốc.
 */
export const IdentityVerificationSchema = z.object({
  verificationId: SafeIdSchema,
  userId: SafeIdSchema,
  requestId: SafeIdSchema,
  fullName: z
    .string()
    .trim()
    .min(FIELD_LIMITS.FULL_NAME_MIN)
    .max(FIELD_LIMITS.FULL_NAME_MAX),
  dateOfBirthMasked: z
    .string()
    .max(FIELD_LIMITS.MASKED_VALUE_MAX)
    .regex(PATTERNS.MASKED_DOB, 'Ngày sinh phải được che theo định dạng **/MM/YYYY.'),
  documentType: IdentityDocumentTypeSchema,
  maskedIdNumber: z
    .string()
    .max(FIELD_LIMITS.MASKED_VALUE_MAX)
    .regex(PATTERNS.MASKED_ID, 'Số giấy tờ phải được mask, ví dụ ***892.'),
  nationality: z.string().trim().min(2).max(FIELD_LIMITS.NATIONALITY_MAX),
  verificationStatus: VerificationRequestStatusSchema,
  providerName: KycProviderNameSchema,
  providerTransactionId: z.string().max(FIELD_LIMITS.PROVIDER_TX_MAX).nullable(),
  livenessPassed: z.boolean().nullable(),
  faceMatchScoreMasked: FaceMatchConfidenceBandSchema.nullable(),
  verifiedAt: TimestampValueSchema.nullable(),
  expiresAt: TimestampValueSchema.nullable(),
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type IdentityVerification = z.infer<typeof IdentityVerificationSchema>;

export const IdentityVerificationInputSchema = z
  .object({
    requestId: SafeIdSchema,
    fullName: z
      .string()
      .trim()
      .min(FIELD_LIMITS.FULL_NAME_MIN)
      .max(FIELD_LIMITS.FULL_NAME_MAX),
    dateOfBirthMasked: z
      .string()
      .max(FIELD_LIMITS.MASKED_VALUE_MAX)
      .regex(PATTERNS.MASKED_DOB),
    documentType: IdentityDocumentTypeSchema,
    maskedIdNumber: z
      .string()
      .max(FIELD_LIMITS.MASKED_VALUE_MAX)
      .regex(PATTERNS.MASKED_ID),
    nationality: z.string().trim().min(2).max(FIELD_LIMITS.NATIONALITY_MAX),
  })
  .strict();
export type IdentityVerificationInput = z.infer<typeof IdentityVerificationInputSchema>;

/**
 * 4. Collection: `business_verifications/{businessId}`
 */
export const BusinessVerificationSchema = z.object({
  businessId: SafeIdSchema,
  userId: SafeIdSchema,
  requestId: SafeIdSchema,
  representativeVerificationId: SafeIdSchema,
  entityType: BusinessEntityTypeSchema,
  submitterRole: SubmitterRoleSchema,
  businessName: z
    .string()
    .trim()
    .min(FIELD_LIMITS.BUSINESS_NAME_MIN)
    .max(FIELD_LIMITS.BUSINESS_NAME_MAX),
  contactPhoneMasked: z
    .string()
    .max(FIELD_LIMITS.MASKED_VALUE_MAX)
    .regex(PATTERNS.MASKED_PHONE),
  taxCodeMasked: z
    .string()
    .max(FIELD_LIMITS.MASKED_VALUE_MAX)
    .regex(PATTERNS.MASKED_ID)
    .nullable(),
  registrationNumberMasked: z
    .string()
    .max(FIELD_LIMITS.MASKED_VALUE_MAX)
    .regex(PATTERNS.MASKED_ID)
    .nullable(),
  industryCategory: z.string().trim().min(2).max(FIELD_LIMITS.INDUSTRY_MAX),
  allowedJobCategories: z
    .array(z.string().trim().min(2).max(FIELD_LIMITS.JOB_CATEGORY_ITEM_MAX))
    .min(1)
    .max(FIELD_LIMITS.ALLOWED_JOB_CATEGORIES_MAX),
  hasBusinessLicense: z.boolean(),
  verificationStatus: VerificationRequestStatusSchema,
  verifiedAt: TimestampValueSchema.nullable(),
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type BusinessVerification = z.infer<typeof BusinessVerificationSchema>;

export const BusinessVerificationInputSchema = z
  .object({
    requestId: SafeIdSchema,
    representativeVerificationId: SafeIdSchema,
    entityType: BusinessEntityTypeSchema,
    submitterRole: SubmitterRoleSchema,
    businessName: z
      .string()
      .trim()
      .min(FIELD_LIMITS.BUSINESS_NAME_MIN)
      .max(FIELD_LIMITS.BUSINESS_NAME_MAX),
    contactPhoneMasked: z
      .string()
      .max(FIELD_LIMITS.MASKED_VALUE_MAX)
      .regex(PATTERNS.MASKED_PHONE),
    taxCodeMasked: z
      .string()
      .max(FIELD_LIMITS.MASKED_VALUE_MAX)
      .regex(PATTERNS.MASKED_ID)
      .nullable(),
    registrationNumberMasked: z
      .string()
      .max(FIELD_LIMITS.MASKED_VALUE_MAX)
      .regex(PATTERNS.MASKED_ID)
      .nullable(),
    industryCategory: z.string().trim().min(2).max(FIELD_LIMITS.INDUSTRY_MAX),
    allowedJobCategories: z
      .array(z.string().trim().min(2).max(FIELD_LIMITS.JOB_CATEGORY_ITEM_MAX))
      .min(1)
      .max(FIELD_LIMITS.ALLOWED_JOB_CATEGORIES_MAX),
    hasBusinessLicense: z.boolean(),
  })
  .strict();
export type BusinessVerificationInput = z.infer<typeof BusinessVerificationInputSchema>;

/**
 * 5. Collection: `business_locations/{locationId}`
 */
export const BusinessLocationSchema = z.object({
  locationId: SafeIdSchema,
  businessId: SafeIdSchema,
  userId: SafeIdSchema,
  publicAddress: z
    .string()
    .trim()
    .min(FIELD_LIMITS.PUBLIC_ADDRESS_MIN)
    .max(FIELD_LIMITS.PUBLIC_ADDRESS_MAX),
  internalFullAddress: z
    .string()
    .trim()
    .min(FIELD_LIMITS.INTERNAL_ADDRESS_MIN)
    .max(FIELD_LIMITS.INTERNAL_ADDRESS_MAX),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  isPrimary: z.boolean(),
  verificationStatus: VerificationRequestStatusSchema,
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type BusinessLocation = z.infer<typeof BusinessLocationSchema>;

export const BusinessLocationInputSchema = z
  .object({
    businessId: SafeIdSchema,
    publicAddress: z
      .string()
      .trim()
      .min(FIELD_LIMITS.PUBLIC_ADDRESS_MIN)
      .max(FIELD_LIMITS.PUBLIC_ADDRESS_MAX),
    internalFullAddress: z
      .string()
      .trim()
      .min(FIELD_LIMITS.INTERNAL_ADDRESS_MIN)
      .max(FIELD_LIMITS.INTERNAL_ADDRESS_MAX),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    isPrimary: z.boolean(),
  })
  .strict();
export type BusinessLocationInput = z.infer<typeof BusinessLocationInputSchema>;

/**
 * 6. Collection: `verification_documents/{documentId}`
 */
export const VerificationDocumentSchema = z.object({
  documentId: SafeIdSchema,
  userId: SafeIdSchema,
  requestId: SafeIdSchema,
  documentKind: VerificationDocumentKindSchema,
  storagePath: z
    .string()
    .max(FIELD_LIMITS.STORAGE_PATH_MAX)
    .regex(PATTERNS.STORAGE_PRIVATE_PATH, 'Đường dẫn file phải nằm trong kyc-private/{userId}/{requestId}/.'),
  mimeType: AllowedKycMimeTypeSchema,
  fileSizeBytes: z.number().int().positive().max(FIELD_LIMITS.MAX_KYC_FILE_BYTES),
  sha256Checksum: z.string().length(FIELD_LIMITS.SHA256_LENGTH).regex(PATTERNS.SHA256),
  purgeStatus: DocumentPurgeStatusSchema,
  purgedAt: TimestampValueSchema.nullable(),
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type VerificationDocument = z.infer<typeof VerificationDocumentSchema>;

/**
 * 7. Collection: `job_risk_assessments/{assessmentId}`
 */
export const TriggeredRiskRuleSchema = z
  .object({
    ruleCode: z.string().min(1).max(64),
    points: z.number().int().min(0).max(100),
    reason: z.string().min(1).max(300),
  })
  .strict();
export type TriggeredRiskRule = z.infer<typeof TriggeredRiskRuleSchema>;

export const JobRiskAssessmentSchema = z.object({
  assessmentId: SafeIdSchema,
  jobId: SafeIdSchema,
  authorUserId: SafeIdSchema,
  authorTierAtSubmission: VerificationTierSchema,
  jobRiskCategory: JobRiskCategorySchema,
  riskScore: z.number().int().min(0).max(100),
  violationFlags: z
    .array(z.string().min(1).max(64))
    .max(FIELD_LIMITS.VIOLATION_FLAGS_MAX),
  triggeredRules: z
    .array(TriggeredRiskRuleSchema)
    .max(FIELD_LIMITS.VIOLATION_FLAGS_MAX),
  hasPersonalSafetyThreat: z.boolean(),
  systemDecision: SystemDecisionSchema,
  assessedBy: z.enum(['RISK_ENGINE_V1', 'ADMIN']),
  reviewedBy: SafeIdSchema.nullable(),
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type JobRiskAssessment = z.infer<typeof JobRiskAssessmentSchema>;

/**
 * 8. Collection: `moderation_logs/{logId}`
 */
export const ModerationLogSchema = z.object({
  logId: SafeIdSchema,
  targetType: ModerationTargetTypeSchema,
  targetId: SafeIdSchema,
  subjectUserId: SafeIdSchema,
  actorId: SafeIdSchema,
  action: ModerationActionSchema,
  previousStatus: z.string().min(1).max(64),
  newStatus: z.string().min(1).max(64),
  reason: z.string().max(FIELD_LIMITS.REASON_MAX).nullable(),
  notes: z.string().max(FIELD_LIMITS.NOTES_MAX).nullable(),
  createdAt: TimestampValueSchema,
});
export type ModerationLog = z.infer<typeof ModerationLogSchema>;

/**
 * 9. Collection: `audit_logs/{logId}`
 */
export const AuditLogSchema = z.object({
  logId: SafeIdSchema,
  actorId: SafeIdSchema,
  actorRole: z.enum(['ADMIN', 'SYSTEM']),
  actionType: AuditActionTypeSchema,
  targetUserId: SafeIdSchema,
  targetResourcePath: z.string().min(1).max(FIELD_LIMITS.STORAGE_PATH_MAX),
  summary: z.string().min(1).max(FIELD_LIMITS.REASON_MAX),
  ipHash: z.string().max(128).nullable(),
  createdAt: TimestampValueSchema,
});
export type AuditLog = z.infer<typeof AuditLogSchema>;

/**
 * 10. Collection: `user_reports/{reportId}`
 */
export const UserReportSchema = z.object({
  reportId: SafeIdSchema,
  reporterUserId: SafeIdSchema,
  reportedUserId: SafeIdSchema,
  targetType: ReportTargetTypeSchema,
  targetId: SafeIdSchema,
  reasonCategory: ReportReasonCategorySchema,
  description: z
    .string()
    .trim()
    .min(FIELD_LIMITS.DESCRIPTION_MIN)
    .max(FIELD_LIMITS.DESCRIPTION_MAX),
  status: ReportStatusSchema,
  resolvedBy: SafeIdSchema.nullable(),
  resolutionNote: z.string().max(FIELD_LIMITS.REASON_MAX).nullable(),
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type UserReport = z.infer<typeof UserReportSchema>;

export const CreateUserReportInputSchema = z
  .object({
    reportedUserId: SafeIdSchema,
    targetType: ReportTargetTypeSchema,
    targetId: SafeIdSchema,
    reasonCategory: ReportReasonCategorySchema,
    description: z
      .string()
      .trim()
      .min(FIELD_LIMITS.DESCRIPTION_MIN, 'Mô tả vi phạm tối thiểu 10 ký tự.')
      .max(FIELD_LIMITS.DESCRIPTION_MAX, 'Mô tả vi phạm tối đa 1000 ký tự.'),
  })
  .strict();
export type CreateUserReportInput = z.infer<typeof CreateUserReportInputSchema>;

/**
 * Helper collection: `admins/{userId}`
 */
export const AdminRecordSchema = z.object({
  userId: SafeIdSchema,
  email: z.string().email().max(FIELD_LIMITS.EMAIL_MAX),
  grantedBy: SafeIdSchema,
  createdAt: TimestampValueSchema,
});
export type AdminRecord = z.infer<typeof AdminRecordSchema>;

/**
 * Server Custom Claims Schema synced to Firebase Auth ID Token
 */
export const UserCustomClaimsSchema = z.object({
  tier: VerificationTierSchema,
  isAdmin: z.boolean(),
  admin: z.boolean(),
  isSuspended: z.boolean(),
  activeKycRequestId: SafeIdSchema.nullable(),
  claimsVersion: z.number().int().positive(),
  syncedAt: z.string().datetime(),
});
export type UserCustomClaims = z.infer<typeof UserCustomClaimsSchema>;

/**
 * State Machine Transitions for `verification_requests.status`
 */
export const ALLOWED_REQUEST_TRANSITIONS: Record<
  VerificationRequestStatus,
  readonly VerificationRequestStatus[]
> = {
  NOT_STARTED: ['PENDING'],
  PENDING: ['ACTION_REQUIRED', 'APPROVED', 'REJECTED'],
  ACTION_REQUIRED: ['PENDING', 'REJECTED'],
  APPROVED: ['REVERIFY_REQUIRED'],
  REJECTED: ['PENDING'],
  REVERIFY_REQUIRED: ['PENDING'],
};

/**
 * Phase 2 API Input Schemas (Client & Server shared Zod validation)
 */
export const Tier1UpgradeInputSchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(FIELD_LIMITS.DISPLAY_NAME_MIN, 'Tên hiển thị tối thiểu 2 ký tự.')
      .max(FIELD_LIMITS.DISPLAY_NAME_MAX, 'Tên hiển thị tối đa 80 ký tự.'),
  })
  .strict();
export type Tier1UpgradeInput = z.infer<typeof Tier1UpgradeInputSchema>;

export const Tier2UploadedDocInputSchema = z
  .object({
    documentKind: z.enum(['CCCD_FRONT', 'CCCD_BACK', 'SELFIE_LIVENESS']),
    storagePath: z
      .string()
      .max(FIELD_LIMITS.STORAGE_PATH_MAX)
      .regex(PATTERNS.STORAGE_PRIVATE_PATH),
    mimeType: AllowedKycMimeTypeSchema,
    fileSizeBytes: z.number().int().positive().max(FIELD_LIMITS.MAX_KYC_FILE_BYTES),
    sha256Checksum: z.string().length(FIELD_LIMITS.SHA256_LENGTH).regex(PATTERNS.SHA256),
  })
  .strict();
export type Tier2UploadedDocInput = z.infer<typeof Tier2UploadedDocInputSchema>;

export const Tier2SubmitBodySchema = z
  .object({
    requestId: SafeIdSchema,
    fullName: z
      .string()
      .trim()
      .min(FIELD_LIMITS.FULL_NAME_MIN, 'Họ tên tối thiểu 2 ký tự.')
      .max(FIELD_LIMITS.FULL_NAME_MAX, 'Họ tên tối đa 120 ký tự.'),
    dateOfBirthMasked: z
      .string()
      .max(FIELD_LIMITS.MASKED_VALUE_MAX)
      .regex(PATTERNS.MASKED_DOB, 'Ngày sinh phải được mask theo định dạng **/MM/YYYY.'),
    documentType: IdentityDocumentTypeSchema,
    maskedIdNumber: z
      .string()
      .max(FIELD_LIMITS.MASKED_VALUE_MAX)
      .regex(PATTERNS.MASKED_ID, 'Số giấy tờ phải được mask, ví dụ ***892.'),
    nationality: z.string().trim().min(2).max(FIELD_LIMITS.NATIONALITY_MAX),
    providerName: KycProviderNameSchema.default('MANUAL_CONTROLLED'),
    documents: z.array(Tier2UploadedDocInputSchema).min(3).max(3),
  })
  .strict()
  .refine(
    (data) => {
      const kinds = new Set(data.documents.map((d) => d.documentKind));
      return (
        kinds.has('CCCD_FRONT') &&
        kinds.has('CCCD_BACK') &&
        kinds.has('SELFIE_LIVENESS')
      );
    },
    { message: 'Cần đủ 3 ảnh: mặt trước, mặt sau giấy tờ và ảnh chân dung.' },
  );
export type Tier2SubmitBody = z.infer<typeof Tier2SubmitBodySchema>;

/**
 * Phase 3 Tier 3 Business Verification & Public Employer Badge Schemas
 */
export const Tier3UploadedDocInputSchema = z
  .object({
    documentKind: z.enum([
      'STOREFRONT_PHOTO',
      'INTERIOR_PHOTO',
      'BUSINESS_LICENSE',
      'AUTHORIZATION_LETTER',
    ]),
    storagePath: z
      .string()
      .max(FIELD_LIMITS.STORAGE_PATH_MAX)
      .regex(PATTERNS.STORAGE_PRIVATE_PATH),
    mimeType: AllowedKycMimeTypeSchema,
    fileSizeBytes: z.number().int().positive().max(FIELD_LIMITS.MAX_KYC_FILE_BYTES),
    sha256Checksum: z.string().length(FIELD_LIMITS.SHA256_LENGTH).regex(PATTERNS.SHA256),
  })
  .strict();
export type Tier3UploadedDocInput = z.infer<typeof Tier3UploadedDocInputSchema>;

export const Tier3SubmitBodySchema = z
  .object({
    requestId: SafeIdSchema,
    entityType: z.enum(['HOUSEHOLD_BUSINESS', 'ENTERPRISE']),
    submitterRole: SubmitterRoleSchema,
    businessName: z
      .string()
      .trim()
      .min(FIELD_LIMITS.BUSINESS_NAME_MIN, 'Tên cửa hàng/doanh nghiệp tối thiểu 2 ký tự.')
      .max(FIELD_LIMITS.BUSINESS_NAME_MAX, 'Tên cửa hàng/doanh nghiệp tối đa 160 ký tự.')
      .optional(),
    contactPhoneMasked: z
      .string()
      .max(FIELD_LIMITS.MASKED_VALUE_MAX)
      .regex(PATTERNS.MASKED_PHONE)
      .optional(),
    registrationNumberMasked: z
      .string()
      .max(FIELD_LIMITS.MASKED_VALUE_MAX)
      .regex(PATTERNS.MASKED_ID)
      .nullable()
      .optional(),
    taxCodeMasked: z
      .string()
      .max(FIELD_LIMITS.MASKED_VALUE_MAX)
      .regex(PATTERNS.MASKED_ID)
      .nullable()
      .optional(),
    industryCategory: z.string().trim().min(2).max(FIELD_LIMITS.INDUSTRY_MAX).optional(),
    allowedJobCategories: z
      .array(z.string().trim().min(2).max(FIELD_LIMITS.JOB_CATEGORY_ITEM_MAX))
      .min(1)
      .max(FIELD_LIMITS.ALLOWED_JOB_CATEGORIES_MAX)
      .optional(),
    hasBusinessLicense: z.boolean().optional(),
    publicAddress: z
      .string()
      .trim()
      .min(FIELD_LIMITS.PUBLIC_ADDRESS_MIN)
      .max(FIELD_LIMITS.PUBLIC_ADDRESS_MAX)
      .optional(),
    internalFullAddress: z
      .string()
      .trim()
      .min(FIELD_LIMITS.INTERNAL_ADDRESS_MIN)
      .max(FIELD_LIMITS.INTERNAL_ADDRESS_MAX)
      .optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    documents: z.array(Tier3UploadedDocInputSchema).max(4).default([]),
  })
  .strict();
export type Tier3SubmitBody = z.infer<typeof Tier3SubmitBodySchema>;

export const PublicEmployerBadgeSchema = z
  .object({
    userId: SafeIdSchema,
    verificationTier: VerificationTierSchema,
    isVerifiedBusiness: z.boolean(),
    badgeLabel: z.string().min(2).max(80),
    businessName: z.string().max(FIELD_LIMITS.BUSINESS_NAME_MAX).nullable(),
    entityType: BusinessEntityTypeSchema.nullable(),
    industryCategory: z.string().max(FIELD_LIMITS.INDUSTRY_MAX).nullable(),
    allowedJobCategories: z
      .array(z.string().max(FIELD_LIMITS.JOB_CATEGORY_ITEM_MAX))
      .max(FIELD_LIMITS.ALLOWED_JOB_CATEGORIES_MAX),
    publicDistrict: z.string().max(FIELD_LIMITS.PUBLIC_ADDRESS_MAX).nullable(),
    verifiedAt: z.string().datetime().nullable(),
  })
  .strict();
export type PublicEmployerBadge = z.infer<typeof PublicEmployerBadgeSchema>;

/**
 * Phase 4 Job Posts, Risk Engine Input/Output, Job Reports & Admin Alerts
 */
export const JobPostStatusSchema = z.enum([
  'DRAFT',
  'PENDING_APPROVAL',
  'PENDING_MODERATION',
  'PUBLISHED',
  'REJECTED',
  'HIDDEN_UNDER_REVIEW',
  'SUSPENDED',
]);
export type JobPostStatus = z.infer<typeof JobPostStatusSchema>;

export const WorkplaceTypeSchema = z.enum([
  'PUBLIC_VENUE',
  'VERIFIED_BUSINESS_PREMISES',
  'PRIVATE_RESIDENCE',
  'REMOTE',
  'UNSPECIFIED',
]);
export type WorkplaceType = z.infer<typeof WorkplaceTypeSchema>;

export const JobPostSchema = z.object({
  jobId: SafeIdSchema,
  authorUserId: SafeIdSchema,
  authorTierAtSubmission: VerificationTierSchema,
  title: z.string().trim().min(FIELD_LIMITS.JOB_TITLE_MIN).max(FIELD_LIMITS.JOB_TITLE_MAX),
  description: z
    .string()
    .trim()
    .min(FIELD_LIMITS.JOB_DESCRIPTION_MIN)
    .max(FIELD_LIMITS.JOB_DESCRIPTION_MAX),
  taskDetails: z
    .string()
    .trim()
    .min(FIELD_LIMITS.JOB_TASK_DETAILS_MIN)
    .max(FIELD_LIMITS.JOB_TASK_DETAILS_MAX),
  jobCategory: z.string().trim().min(2).max(FIELD_LIMITS.JOB_CATEGORY_ITEM_MAX),
  workplaceType: WorkplaceTypeSchema,
  workplaceAddress: z
    .string()
    .trim()
    .min(FIELD_LIMITS.WORKPLACE_ADDRESS_MIN)
    .max(FIELD_LIMITS.WORKPLACE_ADDRESS_MAX),
  isRemote: z.boolean(),
  hourlyWageVnd: z.number().int().min(0).max(FIELD_LIMITS.MAX_HOURLY_WAGE_VND),
  status: JobPostStatusSchema,
  editCountLast24h: z.number().int().min(0).max(1000),
  lastEditedAt: TimestampValueSchema.nullable(),
  editWindowResetAt: TimestampValueSchema.nullable(),
  distinctReporterCount: z.number().int().min(0).max(10000),
  riskScore: z.number().int().min(0).max(100).nullable(),
  lastAssessmentId: SafeIdSchema.nullable(),
  moderationNote: z.string().max(FIELD_LIMITS.REASON_MAX).nullable(),
  publishedAt: TimestampValueSchema.nullable(),
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type JobPost = z.infer<typeof JobPostSchema>;

export const JobPostMutationIntentSchema = z.enum([
  'SAVE_DRAFT',
  'SUBMIT_FOR_APPROVAL',
  'PUBLISH',
]);
export type JobPostMutationIntent = z.infer<typeof JobPostMutationIntentSchema>;

export const CreateJobPostInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(FIELD_LIMITS.JOB_TITLE_MIN, 'Tiêu đề công việc tối thiểu 5 ký tự.')
      .max(FIELD_LIMITS.JOB_TITLE_MAX, 'Tiêu đề công việc tối đa 160 ký tự.'),
    description: z
      .string()
      .trim()
      .min(FIELD_LIMITS.JOB_DESCRIPTION_MIN, 'Mô tả công việc tối thiểu 20 ký tự.')
      .max(FIELD_LIMITS.JOB_DESCRIPTION_MAX, 'Mô tả công việc tối đa 4000 ký tự.'),
    taskDetails: z
      .string()
      .trim()
      .min(FIELD_LIMITS.JOB_TASK_DETAILS_MIN, 'Chi tiết đầu việc tối thiểu 10 ký tự.')
      .max(FIELD_LIMITS.JOB_TASK_DETAILS_MAX, 'Chi tiết đầu việc tối đa 1000 ký tự.'),
    jobCategory: z.string().trim().min(2).max(FIELD_LIMITS.JOB_CATEGORY_ITEM_MAX),
    workplaceType: WorkplaceTypeSchema,
    workplaceAddress: z
      .string()
      .trim()
      .min(FIELD_LIMITS.WORKPLACE_ADDRESS_MIN, 'Địa điểm làm việc tối thiểu 4 ký tự.')
      .max(FIELD_LIMITS.WORKPLACE_ADDRESS_MAX, 'Địa điểm làm việc tối đa 300 ký tự.'),
    isRemote: z.boolean().default(false),
    hourlyWageVnd: z
      .number()
      .int('Mức thù lao phải là số nguyên (VNĐ/giờ).')
      .min(0, 'Mức thù lao không được âm.')
      .max(FIELD_LIMITS.MAX_HOURLY_WAGE_VND),
    intent: JobPostMutationIntentSchema.default('SAVE_DRAFT'),
  })
  .strict();
export type CreateJobPostInput = z.infer<typeof CreateJobPostInputSchema>;

export const UpdateJobPostInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(FIELD_LIMITS.JOB_TITLE_MIN)
      .max(FIELD_LIMITS.JOB_TITLE_MAX)
      .optional(),
    description: z
      .string()
      .trim()
      .min(FIELD_LIMITS.JOB_DESCRIPTION_MIN)
      .max(FIELD_LIMITS.JOB_DESCRIPTION_MAX)
      .optional(),
    taskDetails: z
      .string()
      .trim()
      .min(FIELD_LIMITS.JOB_TASK_DETAILS_MIN)
      .max(FIELD_LIMITS.JOB_TASK_DETAILS_MAX)
      .optional(),
    jobCategory: z.string().trim().min(2).max(FIELD_LIMITS.JOB_CATEGORY_ITEM_MAX).optional(),
    workplaceType: WorkplaceTypeSchema.optional(),
    workplaceAddress: z
      .string()
      .trim()
      .min(FIELD_LIMITS.WORKPLACE_ADDRESS_MIN)
      .max(FIELD_LIMITS.WORKPLACE_ADDRESS_MAX)
      .optional(),
    isRemote: z.boolean().optional(),
    hourlyWageVnd: z
      .number()
      .int()
      .min(0)
      .max(FIELD_LIMITS.MAX_HOURLY_WAGE_VND)
      .optional(),
    intent: JobPostMutationIntentSchema.optional(),
  })
  .strict();
export type UpdateJobPostInput = z.infer<typeof UpdateJobPostInputSchema>;

export const JobReportInputSchema = z
  .object({
    reasonCategory: ReportReasonCategorySchema,
    description: z
      .string()
      .trim()
      .min(FIELD_LIMITS.DESCRIPTION_MIN, 'Mô tả vi phạm tối thiểu 10 ký tự.')
      .max(FIELD_LIMITS.DESCRIPTION_MAX, 'Mô tả vi phạm tối đa 1000 ký tự.'),
  })
  .strict();
export type JobReportInput = z.infer<typeof JobReportInputSchema>;

export const AdminAlertSchema = z.object({
  alertId: SafeIdSchema,
  alertType: z.enum([
    'JOB_AUTO_HIDDEN_REPORTS',
    'HIGH_RISK_JOB_REJECTED',
    'PERSONAL_SAFETY_THREAT',
  ]),
  severity: z.enum(['MEDIUM', 'HIGH', 'CRITICAL']),
  targetType: z.enum(['JOB_POST', 'USER']),
  targetId: SafeIdSchema,
  targetUserId: SafeIdSchema,
  distinctReportCount: z.number().int().min(0).max(10000),
  summary: z.string().min(1).max(FIELD_LIMITS.REASON_MAX),
  status: z.enum(['OPEN', 'ACKNOWLEDGED', 'RESOLVED']),
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type AdminAlert = z.infer<typeof AdminAlertSchema>;

/**
 * Phase 5 Admin Dashboard Action Schemas
 */
export const SignedUrlRequestBodySchema = z
  .object({
    documentId: SafeIdSchema,
  })
  .strict();
export type SignedUrlRequestBody = z.infer<typeof SignedUrlRequestBodySchema>;

export const AdminVerificationReviewBodySchema = z
  .object({
    action: z.enum(['APPROVE', 'REQUEST_INFO', 'REJECT']),
    reason: z.string().trim().max(FIELD_LIMITS.REASON_MAX).optional(),
    actionRequiredFields: z
      .array(z.string().trim().min(1).max(64))
      .max(FIELD_LIMITS.ACTION_REQUIRED_FIELDS_MAX)
      .default([]),
    notes: z.string().trim().max(FIELD_LIMITS.NOTES_MAX).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.action === 'REQUEST_INFO') {
      if (!data.reason || data.reason.length < 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['reason'],
          message: 'Yêu cầu bổ sung bắt buộc nhập lý do rõ ràng (tối thiểu 5 ký tự).',
        });
      }
      if (data.actionRequiredFields.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['actionRequiredFields'],
          message: 'Vui lòng chọn ít nhất 1 mục cần người dùng bổ sung.',
        });
      }
    }
    if (data.action === 'REJECT' && (!data.reason || data.reason.length < 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'Từ chối hồ sơ bắt buộc nhập lý do rõ ràng (tối thiểu 5 ký tự).',
      });
    }
  });
export type AdminVerificationReviewBody = z.infer<typeof AdminVerificationReviewBodySchema>;

export const AdminUserRevokeBodySchema = z
  .object({
    action: z.enum(['SUSPEND', 'UNSUSPEND', 'REVERIFY_REQUIRED']),
    reason: z
      .string()
      .trim()
      .min(5, 'Vui lòng nhập lý do tối thiểu 5 ký tự.')
      .max(FIELD_LIMITS.REASON_MAX),
  })
  .strict();
export type AdminUserRevokeBody = z.infer<typeof AdminUserRevokeBodySchema>;

/**
 * Phase 6 Decree 13/2023/ND-CP Personal Data Erasure & Revocation Schema
 */
export const PrivacyDeleteRequestBodySchema = z
  .object({
    confirmText: z.literal('XAC NHAN XOA DU LIEU', {
      message: 'Vui lòng nhập chính xác cụm từ: XAC NHAN XOA DU LIEU',
    }),
    reason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();
export type PrivacyDeleteRequestBody = z.infer<typeof PrivacyDeleteRequestBodySchema>;
