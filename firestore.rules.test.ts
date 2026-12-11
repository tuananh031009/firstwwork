import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AdminAlertSchema,
  AdminUserRevokeBodySchema,
  AdminVerificationReviewBodySchema,
  AuditActionTypeSchema,
  BusinessVerificationInputSchema,
  CreateJobPostInputSchema,
  CreateUserReportInputSchema,
  CreateVerificationRequestInputSchema,
  FIELD_LIMITS,
  IdentityVerificationInputSchema,
  JobPostSchema,
  JobReportInputSchema,
  PrivacyDeleteRequestBodySchema,
  PublicEmployerBadgeSchema,
  SignedUrlRequestBodySchema,
  Tier1UpgradeInputSchema,
  Tier2SubmitBodySchema,
  Tier3SubmitBodySchema,
  UpdateOwnProfileInputSchema,
  VerificationDocumentSchema,
} from './src/types/verification.ts';
import { assertJobPostingPermission } from './src/services/jobs/guards.ts';
import { computeJobRiskScore } from './src/services/risk/riskEngine.ts';
import {
  maskDateOfBirth,
  maskIdNumber,
  normalizeVietnamPhone,
} from './src/services/kyc/masking.ts';

/**
 * Phase 0-3 TDD Verification Runner:
 * 1) Validates all Dirty Dozen attack payloads are blocked by Zod schemas & static rule invariants.
 * 2) Verifies synchronization between firebase-blueprint.json, firestore.rules, and storage.rules.
 */
function runSecurityContractChecks() {
  // Dirty Dozen #2: Profile Shadow Update (extra sensitive fields rejected by .strict())
  assert.throws(() =>
    UpdateOwnProfileInputSchema.parse({
      displayName: 'Valid Name',
      verificationTier: 3,
      role: 'ADMIN',
    }),
  );

  // Dirty Dozen #9: Resource Poisoning (oversized displayName)
  assert.throws(() =>
    UpdateOwnProfileInputSchema.parse({
      displayName: 'A'.repeat(FIELD_LIMITS.DISPLAY_NAME_MAX + 1),
    }),
  );

  // Dirty Dozen #6: Verification Request targetTier mismatch
  assert.throws(() =>
    CreateVerificationRequestInputSchema.parse({
      targetTier: 3,
      verificationType: 'BASIC_CONTACT',
    }),
  );

  // Decree 13/2023/ND-CP: Raw unmasked CCCD / DOB rejected
  assert.throws(() =>
    IdentityVerificationInputSchema.parse({
      requestId: 'req_001',
      fullName: 'Nguyen Van A',
      dateOfBirthMasked: '12/05/1995', // must be **/MM/YYYY
      documentType: 'CCCD',
      maskedIdNumber: '079095001234', // must be ***1234
      nationality: 'VN',
    }),
  );

  // Valid masked identity input passes
  const validIdentity = IdentityVerificationInputSchema.parse({
    requestId: 'req_001',
    fullName: 'Nguyen Van A',
    dateOfBirthMasked: '**/05/1995',
    documentType: 'CCCD',
    maskedIdNumber: '***1234',
    nationality: 'VN',
  });
  assert.equal(validIdentity.maskedIdNumber, '***1234');

  // Business verification category array cap (>10 rejected)
  assert.throws(() =>
    BusinessVerificationInputSchema.parse({
      requestId: 'req_002',
      representativeVerificationId: 'idv_001',
      entityType: 'SOLO_SHOP',
      submitterRole: 'OWNER',
      businessName: 'Tiem Ca Phe FirstWork',
      contactPhoneMasked: '***4567',
      taxCodeMasked: null,
      registrationNumberMasked: null,
      industryCategory: 'F&B - Nhà hàng, Quán cà phê',
      allowedJobCategories: Array.from({ length: 11 }, (_, i) => `cat_${i}`),
      hasBusinessLicense: false,
    }),
  );

  // Dirty Dozen #11: Storage file size > 5MB or non-private path rejected
  assert.throws(() =>
    VerificationDocumentSchema.parse({
      documentId: 'doc_001',
      userId: 'user_1',
      requestId: 'req_001',
      documentKind: 'CCCD_FRONT',
      storagePath: 'public/user_1/front.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: FIELD_LIMITS.MAX_KYC_FILE_BYTES + 1,
      sha256Checksum: 'a'.repeat(64),
      purgeStatus: 'ACTIVE',
      purgedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
  );

  // User report validation
  const validReport = CreateUserReportInputSchema.parse({
    reportedUserId: 'user_bad_1',
    targetType: 'JOB_POST',
    targetId: 'job_999',
    reasonCategory: 'OFF_PLATFORM_PAYMENT',
    description: 'Yêu cầu chuyển khoản đặt cọc ngoài nền tảng trước khi nhận việc.',
  });
  assert.equal(validReport.reasonCategory, 'OFF_PLATFORM_PAYMENT');

  // Verify all 10 collections + admins exist in blueprint and firestore.rules
  const blueprintRaw = fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8');
  const blueprint = JSON.parse(blueprintRaw) as { firestore: Record<string, unknown> };
  const firestoreRules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  const storageRules = fs.readFileSync(path.resolve('storage.rules'), 'utf8');

  const requiredCollections = [
    'profiles',
    'verification_requests',
    'identity_verifications',
    'business_verifications',
    'business_locations',
    'verification_documents',
    'job_posts',
    'job_risk_assessments',
    'moderation_logs',
    'audit_logs',
    'user_reports',
    'admin_alerts',
    'admins',
  ];

  for (const col of requiredCollections) {
    const matchingKey = Object.keys(blueprint.firestore).find((k) => k.startsWith(`/${col}/`));
    assert.ok(matchingKey, `Missing ${col} in firebase-blueprint.json`);
    assert.ok(
      firestoreRules.includes(`match /${col}/`),
      `Missing match /${col}/ in firestore.rules`,
    );
  }

  assert.ok(
    firestoreRules.includes('match /audit_logs/{logId}') &&
      firestoreRules.includes('allow create, update, delete: if false;'),
    'audit_logs must forbid all client writes',
  );
  assert.ok(
    storageRules.includes('match /kyc-private/{userId}/{requestId}/{fileName}') &&
      storageRules.includes('allow read, update, delete: if false;'),
    'storage.rules must block all client reads, updates, and deletes on kyc-private/',
  );

  // Phase 2 masking & Tier 1 / Tier 2 contract assertions
  assert.equal(maskIdNumber('079098001892'), '***892');
  assert.equal(maskDateOfBirth('15/05/1998'), '**/05/1998');
  assert.equal(normalizeVietnamPhone('0901234567'), '+84901234567');
  assert.throws(() => Tier1UpgradeInputSchema.parse({ displayName: 'A' }));
  assert.throws(() =>
    Tier2SubmitBodySchema.parse({
      requestId: 'req_01',
      fullName: 'Nguyen Van A',
      dateOfBirthMasked: '**/05/1998',
      documentType: 'CCCD',
      maskedIdNumber: '***892',
      nationality: 'VN',
      documents: [
        {
          documentKind: 'CCCD_FRONT',
          storagePath: 'kyc-private/u1/req_01/front.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: 1024,
          sha256Checksum: 'a'.repeat(64),
        },
      ],
    }),
  );

  // Phase 3 Tier 3 Business Verification & PublicEmployerBadge assertions
  assert.throws(() =>
    Tier3SubmitBodySchema.parse({
      requestId: 'req_tier3_01',
      entityType: 'ENTERPRISE',
      submitterRole: 'AUTHORIZED_REPRESENTATIVE',
      businessName: 'CÔNG TY TNHH FIRSTWORK',
      contactPhoneMasked: '0901234567', // must be masked ***4567
    }),
  );

  const validTier3Body = Tier3SubmitBodySchema.parse({
    requestId: 'req_tier3_01',
    entityType: 'HOUSEHOLD_BUSINESS',
    submitterRole: 'AUTHORIZED_REPRESENTATIVE',
    businessName: 'Tiệm Bánh Mì Phố Cổ',
    contactPhoneMasked: '***4567',
    registrationNumberMasked: '***890',
    industryCategory: 'F&B - Nhà hàng, Quán cà phê',
    allowedJobCategories: ['Phục vụ bàn', 'Thu ngân F&B'],
    hasBusinessLicense: true,
    publicAddress: 'Quận 1, TP. Hồ Chí Minh',
    internalFullAddress: '123 Lê Lợi, Phường Bến Thành, Quận 1, TP. Hồ Chí Minh',
    latitude: 10.7769,
    longitude: 106.7009,
    documents: [
      {
        documentKind: 'STOREFRONT_PHOTO',
        storagePath: 'kyc-private/u1/req_tier3_01/storefront.jpg',
        mimeType: 'image/jpeg',
        fileSizeBytes: 2048,
        sha256Checksum: 'b'.repeat(64),
      },
      {
        documentKind: 'INTERIOR_PHOTO',
        storagePath: 'kyc-private/u1/req_tier3_01/interior.jpg',
        mimeType: 'image/png',
        fileSizeBytes: 2048,
        sha256Checksum: 'c'.repeat(64),
      },
      {
        documentKind: 'AUTHORIZATION_LETTER',
        storagePath: 'kyc-private/u1/req_tier3_01/auth_letter.webp',
        mimeType: 'image/webp',
        fileSizeBytes: 2048,
        sha256Checksum: 'd'.repeat(64),
      },
    ],
  });
  assert.equal(validTier3Body.documents.length, 3);

  const validAuthorizationDoc = VerificationDocumentSchema.parse({
    documentId: 'doc_auth_01',
    userId: 'user_1',
    requestId: 'req_tier3_01',
    documentKind: 'AUTHORIZATION_LETTER',
    storagePath: 'kyc-private/user_1/req_tier3_01/auth.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 102400,
    sha256Checksum: 'e'.repeat(64),
    purgeStatus: 'ACTIVE',
    purgedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  assert.equal(validAuthorizationDoc.documentKind, 'AUTHORIZATION_LETTER');

  // PublicEmployerBadgeSchema must strictly exclude PII fields
  const validBadge = PublicEmployerBadgeSchema.parse({
    userId: 'user_1',
    verificationTier: 3,
    isVerifiedBusiness: true,
    badgeLabel: 'Doanh nghiệp / Cửa hàng đã xác minh (Cấp 3)',
    businessName: 'Tiệm Bánh Mì Phố Cổ',
    entityType: 'HOUSEHOLD_BUSINESS',
    industryCategory: 'F&B - Nhà hàng, Quán cà phê',
    allowedJobCategories: ['Phục vụ bàn'],
    publicDistrict: 'Quận 1, TP. Hồ Chí Minh',
    verifiedAt: new Date().toISOString(),
  });
  assert.equal(validBadge.isVerifiedBusiness, true);

  assert.throws(() =>
    PublicEmployerBadgeSchema.parse({
      ...validBadge,
      internalFullAddress: '123 Lê Lợi, Quận 1',
    }),
  );
  assert.throws(() =>
    PublicEmployerBadgeSchema.parse({
      ...validBadge,
      taxCodeMasked: '***123',
    }),
  );
  assert.throws(() =>
    PublicEmployerBadgeSchema.parse({
      ...validBadge,
      maskedIdNumber: '***892',
    }),
  );

  // Sync checks for Phase 3 & Phase 4 fields across blueprint and firestore.rules
  for (const field of [
    'submitterRole',
    'contactPhoneMasked',
    'AUTHORIZATION_LETTER',
    'triggeredRules',
    'hasPersonalSafetyThreat',
    'HIDDEN_UNDER_REVIEW',
    'JOB_AUTO_HIDDEN_REPORTS',
  ]) {
    assert.ok(blueprintRaw.includes(field), `Missing ${field} in firebase-blueprint.json`);
    assert.ok(firestoreRules.includes(field), `Missing ${field} in firestore.rules`);
  }

  // Phase 4 Server Guards: Tier 0/1/2/3 job posting checks
  const tier0Draft = assertJobPostingPermission({
    profile: { verificationTier: 0, isSuspended: false },
    businessVerification: null,
    intent: 'SAVE_DRAFT',
    jobCategory: 'Phục vụ bàn',
  });
  assert.equal(tier0Draft.tier, 0);

  assert.throws(() =>
    assertJobPostingPermission({
      profile: { verificationTier: 1, isSuspended: false },
      businessVerification: null,
      intent: 'PUBLISH',
      jobCategory: 'Phục vụ bàn',
    }),
  );

  assert.throws(() =>
    assertJobPostingPermission({
      profile: { verificationTier: 2, isSuspended: false, monthlyLowRiskPostsCount: 1 },
      businessVerification: null,
      intent: 'SUBMIT_FOR_APPROVAL',
      jobCategory: 'Giao hàng nội thành', // not LOW_RISK
    }),
  );

  assert.throws(() =>
    assertJobPostingPermission({
      profile: {
        verificationTier: 2,
        isSuspended: false,
        monthlyLowRiskPostsCount: 3,
        monthlyPostsResetAt: new Date().toISOString(),
      },
      businessVerification: null,
      intent: 'SUBMIT_FOR_APPROVAL',
      jobCategory: 'Phục vụ bàn',
    }),
  );

  // Prior month quota resets cleanly
  const tier2Reset = assertJobPostingPermission({
    profile: {
      verificationTier: 2,
      isSuspended: false,
      monthlyLowRiskPostsCount: 3,
      monthlyPostsResetAt: '2025-01-10T00:00:00.000Z',
    },
    businessVerification: null,
    intent: 'SUBMIT_FOR_APPROVAL',
    jobCategory: 'Phục vụ bàn',
    now: new Date('2026-12-11T00:00:00.000Z'),
  });
  assert.equal(tier2Reset.effectiveMonthlyCount, 0);

  // Tier 3 category scope check
  assert.throws(() =>
    assertJobPostingPermission({
      profile: { verificationTier: 3, isSuspended: false },
      businessVerification: {
        verificationStatus: 'APPROVED',
        allowedJobCategories: ['Phục vụ bàn', 'Pha chế (Barista/Bartender)'],
      },
      intent: 'PUBLISH',
      jobCategory: 'PG / PB sự kiện',
    }),
  );

  const tier3Ok = assertJobPostingPermission({
    profile: { verificationTier: 3, isSuspended: false },
    businessVerification: {
      verificationStatus: 'APPROVED',
      allowedJobCategories: ['Phục vụ bàn', 'Pha chế (Barista/Bartender)'],
    },
    intent: 'PUBLISH',
    jobCategory: 'Pha chế (Barista/Bartender)',
  });
  assert.equal(tier3Ok.isTrustedTier3, true);

  // Phase 4 Risk Engine scoring & routing rules
  const cleanTier3Risk = computeJobRiskScore({
    title: 'Nhân viên Pha chế Barista Quầy Cà Phê Quận 1',
    description:
      'Làm việc tại cửa hàng cà phê mặt tiền đường Lê Lợi, môi trường chuyên nghiệp, nhận lương minh bạch qua tài khoản theo giờ.',
    taskDetails:
      'Chuẩn bị nguyên liệu quầy pha chế, pha chế đồ uống theo thực đơn và vệ sinh khu vực làm việc cuối ca.',
    jobCategory: 'Pha chế (Barista/Bartender)',
    workplaceType: 'VERIFIED_BUSINESS_PREMISES',
    workplaceAddress: '45 Lê Lợi, Phường Bến Thành, Quận 1, TP. HCM',
    isRemote: false,
    hourlyWageVnd: 35000,
    editCountLast24h: 0,
    activeReportCount: 0,
    authorTier: 3,
    authorIsTrustedTier3: true,
  });
  assert.equal(cleanTier3Risk.riskScore, 0);
  assert.equal(cleanTier3Risk.targetStatus, 'PUBLISHED');
  assert.equal(cleanTier3Risk.systemDecision, 'AUTO_APPROVE');

  // Medium risk (26..70) -> PENDING_MODERATION (30 private residence + 20 wage = 50)
  const mediumRisk = computeJobRiskScore({
    title: 'Phục vụ tiệc gia đình cuối tuần',
    description:
      'Hỗ trợ chuẩn bị bàn ăn, phục vụ nước uống và thu dọn sau bữa tiệc tối tại khu dân cư.',
    taskDetails:
      'Bày biện chén đĩa, phục vụ đồ uống cho khách mời và dọn dẹp khu vực bàn ăn.',
    jobCategory: 'Phục vụ bàn',
    workplaceType: 'PRIVATE_RESIDENCE',
    workplaceAddress: '12 Đường số 4, Quận 7, TP. HCM',
    isRemote: false,
    hourlyWageVnd: 250000, // abnormal > 80k
    editCountLast24h: 0,
    activeReportCount: 0,
    authorTier: 3,
    authorIsTrustedTier3: true,
  });
  assert.equal(mediumRisk.riskScore, 50);
  assert.equal(mediumRisk.targetStatus, 'PENDING_MODERATION');
  assert.equal(mediumRisk.systemDecision, 'MANUAL_REVIEW');

  // High risk > 70 -> REJECTED + account warning (30 + 25 + 20 + 35 + 15 capped at 100)
  const highRisk = computeJobRiskScore({
    title: 'Việc nhẹ lương cao tại nhà riêng',
    description: 'Liên hệ telegram chốt địa chỉ sau không cần phỏng vấn.',
    taskDetails: 'Làm theo lệnh nạp tiền.',
    jobCategory: 'Phục vụ bàn',
    workplaceType: 'PRIVATE_RESIDENCE',
    workplaceAddress: 'Nhà riêng',
    isRemote: false,
    hourlyWageVnd: 500000,
    editCountLast24h: 4,
    activeReportCount: 2,
    authorTier: 2,
    authorIsTrustedTier3: false,
  });
  assert.equal(highRisk.riskScore, 100);
  assert.equal(highRisk.triggeredRules.length, 5);
  assert.equal(highRisk.targetStatus, 'REJECTED');
  assert.equal(highRisk.accountWarningRequired, true);

  // Personal safety threat forces REJECTED even if score <= 70
  const safetyThreat = computeJobRiskScore({
    title: 'Nhân viên hỗ trợ cửa hàng Quận 3',
    description:
      'Làm việc theo ca tại cửa hàng, yêu cầu ứng viên nộp giữ CCCD bản gốc trong thời gian thử việc.',
    taskDetails:
      'Đứng quầy tiếp đón khách hàng và kiểm tra hàng hóa trưng bày mỗi ca làm việc.',
    jobCategory: 'Nhân viên bán hàng',
    workplaceType: 'VERIFIED_BUSINESS_PREMISES',
    workplaceAddress: '100 Nguyễn Thị Minh Khai, Quận 3, TP. HCM',
    isRemote: false,
    hourlyWageVnd: 32000,
    editCountLast24h: 0,
    activeReportCount: 0,
    authorTier: 3,
    authorIsTrustedTier3: true,
  });
  assert.equal(safetyThreat.hasPersonalSafetyThreat, true);
  assert.equal(safetyThreat.targetStatus, 'REJECTED');

  // Validate Phase 4 Zod contracts
  CreateJobPostInputSchema.parse({
    title: 'Thu ngân cửa hàng tiện lợi',
    description:
      'Làm việc tại cửa hàng tiện lợi mặt tiền đường lớn, có hợp đồng ca làm rõ ràng.',
    taskDetails: 'Quét mã tính tiền cho khách, kiểm đếm tiền mặt giao ca.',
    jobCategory: 'Thu ngân cửa hàng',
    workplaceType: 'VERIFIED_BUSINESS_PREMISES',
    workplaceAddress: '88 Hai Bà Trưng, Quận 1, TP. HCM',
    isRemote: false,
    hourlyWageVnd: 30000,
    intent: 'SAVE_DRAFT',
  });
  JobReportInputSchema.parse({
    reasonCategory: 'OFF_PLATFORM_PAYMENT',
    description: 'Tin đăng yêu cầu đóng phí đồng phục 300k qua chuyển khoản trước.',
  });
  JobPostSchema.parse({
    jobId: 'job_01',
    authorUserId: 'user_1',
    authorTierAtSubmission: 3,
    title: 'Thu ngân cửa hàng tiện lợi',
    description:
      'Làm việc tại cửa hàng tiện lợi mặt tiền đường lớn, có hợp đồng ca làm rõ ràng.',
    taskDetails: 'Quét mã tính tiền cho khách, kiểm đếm tiền mặt giao ca.',
    jobCategory: 'Thu ngân cửa hàng',
    workplaceType: 'VERIFIED_BUSINESS_PREMISES',
    workplaceAddress: '88 Hai Bà Trưng, Quận 1, TP. HCM',
    isRemote: false,
    hourlyWageVnd: 30000,
    status: 'PUBLISHED',
    editCountLast24h: 0,
    lastEditedAt: null,
    editWindowResetAt: null,
    distinctReporterCount: 0,
    riskScore: 0,
    lastAssessmentId: 'assess_01',
    moderationNote: 'OK',
    publishedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  AdminAlertSchema.parse({
    alertId: 'alert_01',
    alertType: 'JOB_AUTO_HIDDEN_REPORTS',
    severity: 'HIGH',
    targetType: 'JOB_POST',
    targetId: 'job_01',
    targetUserId: 'user_1',
    distinctReportCount: 3,
    summary: 'Tin nhận đủ 3 báo cáo từ các tài khoản khác nhau.',
    status: 'OPEN',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  // Phase 5 Admin Dashboard & Audit Log assertions
  assert.equal(AuditActionTypeSchema.parse('VIEW_SENSITIVE_DOCUMENT'), 'VIEW_SENSITIVE_DOCUMENT');
  assert.equal(AuditActionTypeSchema.parse('CASCADE_REVOKE_JOBS'), 'CASCADE_REVOKE_JOBS');
  assert.throws(() =>
    AdminVerificationReviewBodySchema.parse({
      action: 'REQUEST_INFO',
      reason: 'Ảnh bị mờ',
      actionRequiredFields: [], // must select at least 1 field
    }),
  );
  assert.throws(() =>
    AdminVerificationReviewBodySchema.parse({
      action: 'REJECT',
      reason: '', // reason mandatory for REJECT
    }),
  );
  const validRequestInfo = AdminVerificationReviewBodySchema.parse({
    action: 'REQUEST_INFO',
    reason: 'Ảnh mặt tiền chưa thấy rõ bảng hiệu cửa hàng.',
    actionRequiredFields: ['STOREFRONT_PHOTO'],
  });
  assert.equal(validRequestInfo.actionRequiredFields[0], 'STOREFRONT_PHOTO');

  SignedUrlRequestBodySchema.parse({ documentId: 'doc_123' });
  AdminUserRevokeBodySchema.parse({
    action: 'SUSPEND',
    reason: 'Phát hiện nhiều báo cáo lừa đảo chưa xử lý.',
  });
  assert.ok(blueprintRaw.includes('VIEW_SENSITIVE_DOCUMENT'));
  assert.ok(blueprintRaw.includes('SUSPENDED'));
  assert.ok(firestoreRules.includes("'SUSPENDED'"));

  // Phase 6 Privacy & Security Audit Penetration Contract Assertions
  assert.equal(AuditActionTypeSchema.parse('USER_DATA_ERASURE'), 'USER_DATA_ERASURE');
  assert.equal(AuditActionTypeSchema.parse('ORPHAN_KYC_CLEANUP'), 'ORPHAN_KYC_CLEANUP');
  assert.ok(blueprintRaw.includes('USER_DATA_ERASURE'));
  assert.ok(blueprintRaw.includes('ORPHAN_KYC_CLEANUP'));

  // Reject missing or incorrect confirmation string on personal data deletion
  assert.throws(() =>
    PrivacyDeleteRequestBodySchema.parse({
      confirmText: 'DELETE',
    }),
  );
  const validPrivacyDelete = PrivacyDeleteRequestBodySchema.parse({
    confirmText: 'XAC NHAN XOA DU LIEU',
    reason: 'Khong con nhu cau su dung tinh nang dang tuyen.',
  });
  assert.equal(validPrivacyDelete.confirmText, 'XAC NHAN XOA DU LIEU');

  // Penetration Scenario A: Client PATCH trying to escalate verificationTier: 3 or role: ADMIN
  assert.ok(
    firestoreRules.includes("incoming().diff(existing()).affectedKeys().hasOnly(['displayName', 'updatedAt'])") &&
      firestoreRules.includes('incoming().verificationTier == existing().verificationTier') &&
      firestoreRules.includes('incoming().role == existing().role'),
    'profiles update rule must block client verificationTier/role escalation',
  );

  // Penetration Scenario B: User A attempting to read User B's verification_documents
  assert.ok(
    firestoreRules.includes('match /verification_documents/{documentId}') &&
      firestoreRules.includes('(existing().userId == request.auth.uid || isAdmin())'),
    'verification_documents must block cross-user IDOR reads',
  );

  // Penetration Scenario C: Client attempting to publish/bypass Risk Engine on job_posts
  assert.ok(
    firestoreRules.includes("existing().status == 'DRAFT'") &&
      firestoreRules.includes("incoming().status == 'DRAFT'") &&
      !firestoreRules.includes("'riskScore', 'updatedAt'"),
    'job_posts client update rule must restrict non-admin updates strictly to DRAFT fields',
  );

  // Penetration Scenario D: Storage kyc-private direct read/delete and claim-bound uploads
  assert.ok(
    storageRules.includes('allow read, update, delete: if false;') &&
      storageRules.includes('request.auth.uid == userId') &&
      storageRules.includes('request.auth.token.activeKycRequestId == requestId') &&
      storageRules.includes('request.resource.size < 5 * 1024 * 1024') &&
      storageRules.includes("request.resource.contentType.matches('image/(jpeg|jpg|png|webp)')"),
    'storage.rules must lock down kyc-private reads/deletes and enforce claim-bound uploads < 5MB',
  );

  console.log('ALL_SECURITY_CONTRACT_TESTS_PASSED');
}

runSecurityContractChecks();
