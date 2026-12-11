import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Bookmark,
  Briefcase,
  Building2,
  CheckCircle2,
  Flag,
  MapPin,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import {
  FIRESTORE_COLLECTIONS,
  type JobPost,
  type PublicEmployerBadge,
  type ReportReasonCategory,
} from '../types/verification.ts';
import { db } from '../lib/firebase/client.ts';
import { getApiErrorMessage, safeFetchJson } from '../lib/http.ts';
import { DetailPageSkeleton, EmptyState } from '../components/ui/States.tsx';
import { EmployerTrustPill, JobStatusBadge } from '../components/ui/VerificationBadge.tsx';

interface JobDetailPayload extends JobPost {
  employerBadge?: PublicEmployerBadge | null;
}

interface JobDetailPageProps {
  jobId: string;
  user: User | null;
  isSaved: boolean;
  isApplied: boolean;
  onToggleSave: (jobId: string) => void;
  onMarkApplied: (jobId: string) => void;
  onBackToJobs: () => void;
  onSignIn: () => void;
}

const REPORT_REASONS: Array<{ value: ReportReasonCategory; label: string }> = [
  { value: 'OFF_PLATFORM_PAYMENT', label: 'Yêu cầu đặt cọc / chuyển khoản ngoài nền tảng' },
  { value: 'FRAUD', label: 'Dấu hiệu lừa đảo, việc nhẹ lương cao' },
  { value: 'FAKE_IDENTITY', label: 'Thông tin nhà tuyển dụng không có thật' },
  { value: 'IMPERSONATION', label: 'Mạo danh thương hiệu / doanh nghiệp' },
  { value: 'HARASSMENT', label: 'Quấy rối hoặc đe dọa an toàn cá nhân' },
  { value: 'OTHER', label: 'Vi phạm chính sách khác' },
];

export function JobDetailPage({
  jobId,
  user,
  isSaved,
  isApplied,
  onToggleSave,
  onMarkApplied,
  onBackToJobs,
  onSignIn,
}: JobDetailPageProps) {
  const [job, setJob] = useState<JobDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [applyOpen, setApplyOpen] = useState(false);
  const [applyNote, setApplyNote] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  // Report modal state
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReasonCategory>('OFF_PLATFORM_PAYMENT');
  const [reportDescription, setReportDescription] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const loadJob = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers: Record<string, string> = {};
      if (user) {
        headers.Authorization = `Bearer ${await user.getIdToken()}`;
      }
      const res = await safeFetchJson<{ job?: JobDetailPayload }>(
        `/api/jobs/${encodeURIComponent(jobId)}`,
        { headers },
      );
      if (!res.ok || !res.data?.job) {
        const shouldFallbackToClientFirestore =
          res.isHtmlOrNonJson ||
          res.code === 'ADMIN_IAM_REQUIRED' ||
          res.status === 401 ||
          res.status === 403 ||
          res.status >= 500;
        if (shouldFallbackToClientFirestore) {
          const snap = await getDoc(doc(db, FIRESTORE_COLLECTIONS.JOB_POSTS, jobId));
          if (!snap.exists()) {
            throw new Error('Không tìm thấy tin tuyển dụng này.');
          }
          setJob(snap.data() as JobDetailPayload);
          return;
        }
        throw new Error(getApiErrorMessage(res, 'Không tìm thấy tin tuyển dụng.'));
      }
      setJob(res.data.job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải chi tiết công việc.');
    } finally {
      setLoading(false);
    }
  }, [jobId, user]);

  useEffect(() => {
    void loadJob();
  }, [loadJob]);

  const handleConfirmApply = () => {
    if (!user) {
      onSignIn();
      return;
    }
    if (!job) return;
    onMarkApplied(job.jobId);
    setApplyOpen(false);
    setApplyNote('');
    setNotice('Đã ghi nhận hồ sơ ứng tuyển của bạn cho tin tuyển dụng này.');
  };

  const handleSubmitReport = async () => {
    if (!user || !job) return;
    setReportBusy(true);
    setReportError(null);
    try {
      const idToken = await user.getIdToken();
      const res = await safeFetchJson<{
        distinctReporterCount?: number;
        autoHidden?: boolean;
      }>(`/api/jobs/${job.jobId}/report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          reasonCategory: reportReason,
          description: reportDescription.trim(),
        }),
      });
      if (!res.ok) {
        throw new Error(getApiErrorMessage(res, 'Không thể gửi báo cáo.'));
      }
      setReportOpen(false);
      setReportDescription('');
      setNotice(
        res.data?.autoHidden
          ? 'Đã tiếp nhận báo cáo. Tin đã tự động tạm ẩn để quản trị viên kiểm tra.'
          : 'Đã ghi nhận báo cáo của bạn để bảo vệ cộng đồng FirstWork.',
      );
      await loadJob();
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Lỗi gửi báo cáo.');
    } finally {
      setReportBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBackToJobs}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Quay lại danh sách việc làm
        </button>
        <DetailPageSkeleton />
      </div>
    );
  }

  if (error || !job) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBackToJobs}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Quay lại danh sách việc làm
        </button>
        <EmptyState
          icon={<Briefcase className="w-6 h-6" />}
          title="Không thể hiển thị công việc này"
          description={error ?? 'Tin tuyển dụng không tồn tại hoặc đã bị gỡ.'}
          actionLabel="Về trang Khám phá việc"
          onAction={onBackToJobs}
        />
      </div>
    );
  }

  const isOwnJob = Boolean(user && user.uid === job.authorUserId);
  const badge = job.employerBadge;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToJobs}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Quay lại danh sách việc làm
        </button>
        <JobStatusBadge status={job.status} />
      </div>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-xl px-4 py-3 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Desktop 2-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Job Description */}
        <article className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6">
          <div className="space-y-3 border-b border-slate-100 pb-5">
            <div className="flex flex-wrap items-center gap-2">
              <EmployerTrustPill badge={badge} authorTier={job.authorTierAtSubmission} />
              <span className="text-xs text-slate-500">{job.jobCategory}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight text-balance">
              {job.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-600">
              <span className="font-bold text-blue-600 font-mono tabular-nums">
                {job.hourlyWageVnd.toLocaleString('vi-VN')} đ/giờ
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-slate-400" />
                {job.workplaceAddress}
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>{job.isRemote ? 'Làm việc từ xa (Online)' : 'Làm việc trực tiếp'}</span>
            </div>
          </div>

          <section className="space-y-2.5">
            <h2 className="text-base font-semibold text-slate-900">Mô tả công việc chi tiết</h2>
            <p className="text-sm sm:text-base text-slate-700 leading-relaxed whitespace-pre-line">
              {job.description}
            </p>
          </section>

          <section className="space-y-2.5 pt-4 border-t border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">Đầu việc cụ thể trong ca</h2>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {job.taskDetails}
            </div>
          </section>

          <section className="pt-4 border-t border-slate-100 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
            <span>
              An toàn ứng tuyển: FirstWork nghiêm cấm yêu cầu đặt cọc hoặc giữ giấy tờ gốc.
            </span>
            <span className="tabular-nums">Báo cáo cộng đồng: {job.distinctReporterCount}/3</span>
          </section>
        </article>

        {/* Right Column: Employer Card + Apply & Report */}
        <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-24">
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                {badge?.verificationTier && badge.verificationTier >= 3 ? (
                  <Building2 className="w-5 h-5 text-emerald-600" />
                ) : (
                  <ShieldCheck className="w-5 h-5 text-blue-600" />
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <div className="text-xs text-slate-500">Nhà tuyển dụng</div>
                <h2 className="text-base font-semibold text-slate-900 truncate">
                  {badge?.businessName ?? 'Nhà tuyển dụng FirstWork'}
                </h2>
                <EmployerTrustPill badge={badge} authorTier={job.authorTierAtSubmission} />
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs text-slate-600">
              {badge?.industryCategory && (
                <div>
                  Ngành đã xác minh:{' '}
                  <strong className="text-slate-900">{badge.industryCategory}</strong>
                </div>
              )}
              {badge?.publicDistrict && (
                <div>
                  Khu vực hoạt động:{' '}
                  <strong className="text-slate-900">{badge.publicDistrict}</strong>
                </div>
              )}
              {badge?.allowedJobCategories && badge.allowedJobCategories.length > 0 && (
                <div>
                  Phạm vi tuyển dụng:{' '}
                  <span className="text-slate-800">{badge.allowedJobCategories.join(', ')}</span>
                </div>
              )}
              {!badge?.industryCategory && (
                <div>
                  Người đăng đã hoàn tất kiểm duyệt danh tính theo quy chuẩn an toàn của FirstWork.
                </div>
              )}
            </div>

            {/* Desktop Primary CTAs */}
            <div className="hidden lg:flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                disabled={isOwnJob || isApplied || job.status !== 'PUBLISHED'}
                onClick={() => {
                  if (!user) {
                    onSignIn();
                  } else {
                    setApplyOpen(true);
                  }
                }}
                className="w-full py-3 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors flex items-center justify-center gap-2 min-h-[44px]"
              >
                <Send className="w-4 h-4" />
                {isOwnJob
                  ? 'Đây là tin của bạn'
                  : isApplied
                    ? 'Đã ứng tuyển công việc này'
                    : 'Ứng tuyển ngay'}
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onToggleSave(job.jobId)}
                  className={`py-2.5 px-3 text-xs font-medium rounded-lg border transition-colors flex items-center justify-center gap-1.5 min-h-[42px] ${
                    isSaved
                      ? 'bg-blue-50 border-blue-200 text-blue-700'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                  {isSaved ? 'Đã lưu' : 'Lưu việc'}
                </button>
                <button
                  type="button"
                  disabled={isOwnJob}
                  onClick={() => {
                    if (!user) {
                      onSignIn();
                    } else {
                      setReportError(null);
                      setReportOpen(true);
                    }
                  }}
                  className="py-2.5 px-3 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 disabled:opacity-40 border border-red-200 rounded-lg transition-colors flex items-center justify-center gap-1.5 min-h-[42px]"
                >
                  <Flag className="w-3.5 h-3.5" />
                  Báo cáo tin
                </button>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile Sticky Bottom Apply Bar (replaces bottom nav on Job Detail) */}
      <div className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-white/95 backdrop-blur-md border-t border-slate-200 px-3 py-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onToggleSave(job.jobId)}
          aria-label="Lưu việc làm"
          className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border ${
            isSaved
              ? 'bg-blue-50 border-blue-200 text-blue-600'
              : 'bg-white border-slate-200 text-slate-600'
          }`}
        >
          <Bookmark className={`w-5 h-5 ${isSaved ? 'fill-current' : ''}`} />
        </button>
        <button
          type="button"
          disabled={isOwnJob}
          onClick={() => {
            if (!user) {
              onSignIn();
            } else {
              setReportError(null);
              setReportOpen(true);
            }
          }}
          aria-label="Báo cáo tin đáng ngờ"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700 disabled:opacity-40"
        >
          <Flag className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={isOwnJob || isApplied || job.status !== 'PUBLISHED'}
          onClick={() => {
            if (!user) {
              onSignIn();
            } else {
              setApplyOpen(true);
            }
          }}
          className="flex-1 min-h-[44px] px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg flex items-center justify-center gap-2"
        >
          <Send className="w-4 h-4" />
          {isOwnJob
            ? 'Tin của bạn'
            : isApplied
              ? 'Đã ứng tuyển'
              : 'Ứng tuyển ngay'}
        </button>
      </div>

      {/* Quick Apply Confirmation Modal */}
      {applyOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900">Xác nhận ứng tuyển</h3>
              <p className="text-xs text-slate-600">{job.title}</p>
            </div>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">
                Lời nhắn gửi nhà tuyển dụng (tùy chọn)
              </span>
              <textarea
                rows={3}
                value={applyNote}
                onChange={(e) => setApplyNote(e.target.value)}
                placeholder="Giới thiệu ngắn về thời gian rảnh hoặc kinh nghiệm của bạn..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </label>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setApplyOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg min-h-[42px]"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmApply}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg min-h-[42px]"
              >
                Gửi hồ sơ ứng tuyển
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Suspicious Job Modal */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900">
                Báo cáo tin tuyển dụng đáng ngờ
              </h3>
              <p className="text-xs text-slate-600">{job.title}</p>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">Lý do báo cáo</span>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value as ReportReasonCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white min-h-[44px]"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">
                Mô tả chi tiết (tối thiểu 10 ký tự)
              </span>
              <textarea
                rows={3}
                value={reportDescription}
                onChange={(e) => setReportDescription(e.target.value)}
                placeholder="Ví dụ: Yêu cầu chuyển khoản phí đồng phục trước khi nhận ca..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </label>

            {reportError && <div className="text-xs text-red-700">{reportError}</div>}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={reportBusy}
                onClick={() => setReportOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg min-h-[42px]"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={reportBusy || reportDescription.trim().length < 10}
                onClick={() => void handleSubmitReport()}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-40 rounded-lg min-h-[42px]"
              >
                {reportBusy ? 'Đang gửi...' : 'Gửi báo cáo'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
