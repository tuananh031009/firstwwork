import {
  CATEGORY_WAGE_BENCHMARKS,
  DEFAULT_WAGE_BENCHMARK,
  LOW_RISK_CATEGORIES,
  type JobPostStatus,
  type JobRiskCategory,
  type SystemDecision,
  type TriggeredRiskRule,
  type VerificationTier,
  type WorkplaceType,
} from '../../types/verification.ts';

export interface RiskEvaluationInput {
  title: string;
  description: string;
  taskDetails: string;
  jobCategory: string;
  workplaceType: WorkplaceType;
  workplaceAddress: string;
  isRemote: boolean;
  hourlyWageVnd: number;
  editCountLast24h: number;
  activeReportCount: number;
  authorTier: VerificationTier;
  authorIsTrustedTier3: boolean;
}

export interface ComputedRiskResult {
  riskScore: number;
  jobRiskCategory: JobRiskCategory;
  violationFlags: string[];
  triggeredRules: TriggeredRiskRule[];
  hasPersonalSafetyThreat: boolean;
  systemDecision: SystemDecision;
  targetStatus: JobPostStatus;
  accountWarningRequired: boolean;
  moderationNote: string | null;
}

const UNCLEAR_OR_ISOLATED_LOCATION_REGEX =
  /(nhà riêng|phòng trọ|chung cư|căn hộ|khách sạn|nhà nghỉ|vắng vẻ|hẻm sâu|chốt địa chỉ sau|inbox lấy địa chỉ|liên hệ lấy địa chỉ|thỏa thuận địa điểm|không cố định)/i;

const RISKY_CONTENT_KEYWORDS_REGEX =
  /(việc nhẹ lương cao|đặt cọc|nạp tiền|chuyển khoản trước|ck trước|phí giữ chỗ|đóng phí|hoa hồng đa cấp|tăng đơn ảo|làm theo lệnh|telegram|whatsapp|zalo kín|không cần phỏng vấn|lương khủng|thu nhập thụ động)/i;

const PERSONAL_SAFETY_THREAT_REGEX =
  /(giữ cccd|giữ cmnd|giữ hộ chiếu|giữ giấy tờ gốc|tiếp khách riêng|qua đêm|vào phòng kín|phòng riêng|đòi nợ|tín dụng đen|cờ bạc|cá độ|rửa tiền|môi giới xuất khẩu chui|đi tour riêng|massage kích dục|ép doanh số đặt cọc)/i;

export function classifyJobCategoryRisk(jobCategory: string): JobRiskCategory {
  if ((LOW_RISK_CATEGORIES as readonly string[]).includes(jobCategory)) {
    return 'LOW_RISK';
  }
  if (
    jobCategory.includes('Giao hàng') ||
    jobCategory.includes('kỹ thuật') ||
    jobCategory.includes('PG / PB')
  ) {
    return 'HIGH_RISK';
  }
  return 'MEDIUM_RISK';
}

export function computeJobRiskScore(input: RiskEvaluationInput): ComputedRiskResult {
  const triggeredRules: TriggeredRiskRule[] = [];
  const violationFlags: string[] = [];

  const normalizedAddress = input.workplaceAddress.trim();
  const combinedText = `${input.title} ${input.description} ${input.taskDetails} ${normalizedAddress}`;

  // Rule 1 (+30): Private residence / unclear address / isolated area
  const isPrivateOrUnclearLocation =
    input.workplaceType === 'PRIVATE_RESIDENCE' ||
    input.workplaceType === 'UNSPECIFIED' ||
    (!input.isRemote &&
      (normalizedAddress.length < 12 || UNCLEAR_OR_ISOLATED_LOCATION_REGEX.test(normalizedAddress)));

  if (isPrivateOrUnclearLocation) {
    triggeredRules.push({
      ruleCode: 'PRIVATE_OR_ISOLATED_LOCATION',
      points: 30,
      reason:
        'Địa điểm làm việc là nhà riêng, khu vực ít người qua lại hoặc địa chỉ chưa rõ ràng.',
    });
    violationFlags.push('PRIVATE_OR_ISOLATED_LOCATION');
  }

  // Rule 2 (+25): Vague content, missing concrete tasks, or risky keywords
  const isVagueDescription =
    input.taskDetails.trim().length < 25 ||
    input.description.trim().length < 50 ||
    input.taskDetails.trim().split(/\s+/).length < 5;
  const hasRiskyKeywords = RISKY_CONTENT_KEYWORDS_REGEX.test(combinedText);

  if (isVagueDescription || hasRiskyKeywords) {
    const details: string[] = [];
    if (isVagueDescription) {
      details.push('thiếu mô tả đầu việc cụ thể');
    }
    if (hasRiskyKeywords) {
      details.push('chứa từ khóa cảnh báo rủi ro/thu phí');
    }
    triggeredRules.push({
      ruleCode: 'VAGUE_OR_RISKY_CONTENT',
      points: 25,
      reason: `Nội dung tin đăng mập mờ (${details.join(' và ')}).`,
    });
    violationFlags.push('VAGUE_OR_RISKY_CONTENT');
  }

  // Rule 3 (+20): Abnormal wage compared to category benchmark
  const benchmark = CATEGORY_WAGE_BENCHMARKS[input.jobCategory] ?? DEFAULT_WAGE_BENCHMARK;
  if (
    input.hourlyWageVnd <= 0 ||
    input.hourlyWageVnd < benchmark.minHourlyVnd ||
    input.hourlyWageVnd > benchmark.maxHourlyVnd
  ) {
    triggeredRules.push({
      ruleCode: 'ABNORMAL_WAGE_ANOMALY',
      points: 20,
      reason: `Mức thù lao ${input.hourlyWageVnd.toLocaleString('vi-VN')}đ/giờ nằm ngoài khung chuẩn của "${input.jobCategory}" (${benchmark.minHourlyVnd.toLocaleString('vi-VN')}–${benchmark.maxHourlyVnd.toLocaleString('vi-VN')}đ/giờ).`,
    });
    violationFlags.push('ABNORMAL_WAGE_ANOMALY');
  }

  // Rule 4 (+35): Account has non-dismissed user_reports history
  if (input.activeReportCount > 0) {
    triggeredRules.push({
      ruleCode: 'AUTHOR_REPORT_HISTORY',
      points: 35,
      reason: `Tài khoản đăng tin có lịch sử ${input.activeReportCount} báo cáo vi phạm đang mở/đã xác nhận.`,
    });
    violationFlags.push('AUTHOR_REPORT_HISTORY');
  }

  // Rule 5 (+15): Post edited more than 3 times in 24h
  if (input.editCountLast24h > 3) {
    triggeredRules.push({
      ruleCode: 'FREQUENT_EDITS_24H',
      points: 15,
      reason: `Bài đăng bị chỉnh sửa ${input.editCountLast24h} lần trong 24 giờ (vượt ngưỡng 3 lần).`,
    });
    violationFlags.push('FREQUENT_EDITS_24H');
  }

  // Personal safety threat check
  const hasPersonalSafetyThreat = PERSONAL_SAFETY_THREAT_REGEX.test(combinedText);
  if (hasPersonalSafetyThreat) {
    violationFlags.push('PERSONAL_SAFETY_THREAT');
  }

  const rawScore = triggeredRules.reduce((sum, rule) => sum + rule.points, 0);
  const riskScore = Math.min(100, rawScore);
  const jobRiskCategory = classifyJobCategoryRisk(input.jobCategory);

  let systemDecision: SystemDecision;
  let targetStatus: JobPostStatus;
  let accountWarningRequired = false;
  let moderationNote: string | null = null;

  if (riskScore > 70 || hasPersonalSafetyThreat) {
    systemDecision = 'REJECT';
    targetStatus = 'REJECTED';
    accountWarningRequired = true;
    moderationNote = hasPersonalSafetyThreat
      ? 'Tin bị từ chối tự động do phát hiện dấu hiệu đe dọa an toàn cá nhân. Tài khoản đã bị ghi nhận cảnh báo.'
      : `Tin bị chặn tự động do điểm rủi ro cao (${riskScore}/100). Vui lòng kiểm tra lại quy chuẩn an toàn.`;
  } else if (riskScore <= 25 && input.authorIsTrustedTier3) {
    systemDecision = 'AUTO_APPROVE';
    targetStatus = 'PUBLISHED';
    moderationNote = 'Đã duyệt tự động (Cấp 3 uy tín & điểm rủi ro thấp).';
  } else if (riskScore >= 26 && riskScore <= 70) {
    systemDecision = 'MANUAL_REVIEW';
    targetStatus = 'PENDING_MODERATION';
    moderationNote = `Điểm rủi ro ${riskScore}/100 (26–70): Chuyển hàng đợi kiểm duyệt bắt buộc bởi Admin.`;
  } else {
    // riskScore <= 25 for Tier 2 (or non-trusted Tier 3) -> fast review queue
    systemDecision = 'MANUAL_REVIEW';
    targetStatus = 'PENDING_APPROVAL';
    moderationNote = 'Điểm rủi ro thấp (≤ 25), đang chờ duyệt nhanh từ kiểm duyệt viên.';
  }

  return {
    riskScore,
    jobRiskCategory,
    violationFlags,
    triggeredRules,
    hasPersonalSafetyThreat,
    systemDecision,
    targetStatus,
    accountWarningRequired,
    moderationNote,
  };
}
