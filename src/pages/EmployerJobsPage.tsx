import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Edit3,
  Eye,
  FilePlus2,
  FolderKanban,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase/client.ts';
import { getApiErrorMessage, safeFetchJson } from '../lib/http.ts';
import {
  CATEGORY_WAGE_BENCHMARKS,
  DEFAULT_WAGE_BENCHMARK,
  FIRESTORE_COLLECTIONS,
  LOW_RISK_CATEGORIES,
  STANDARD_INDUSTRY_CATEGORIES,
  type BusinessVerification,
  type JobPost,
  type JobRiskAssessment,
  type Profile,
  type WorkplaceType,
} from '../types/verification.ts';
import { EmptyState, TableRowSkeleton } from '../components/ui/States.tsx';
import { JobStatusBadge } from '../components/ui/VerificationBadge.tsx';

interface JobWithAssessment extends JobPost {
  riskAssessment?: JobRiskAssessment | null;
}

interface AuthorPermissions {
  tier: number;
  isSuspended: boolean;
  monthlyLowRiskPostsCount: number;
  monthlyLowRiskPostsLimit: number;
  lowRiskCategories: readonly string[];
  approvedBusinessCategories: string[];
  hasApprovedBusiness: boolean;
}

interface EmployerJobsPageProps {
  mode: 'list' | 'create' | 'edit';
  editJobId?: string;
  user: User | null;
  authReady: boolean;
  onNavigate: (path: string) => void;
  onSignIn: () => void;
}

const WORKPLACE_OPTIONS: Array<{ value: WorkplaceType; label: string }> = [
  { value: 'VERIFIED_BUSINESS_PREMISES', label: 'Cửa hàng / Văn phòng cố định' },
  { value: 'PUBLIC_VENUE', label: 'Địa điểm công cộng / Trung tâm thương mại' },
  { value: 'REMOTE', label: 'Làm việc từ xa (Online / Remote)' },
  { value: 'PRIVATE_RESIDENCE', label: 'Nhà riêng / Căn hộ cá nhân' },
  { value: 'UNSPECIFIED', label: 'Chưa xác định địa điểm cụ thể' },
];

export function EmployerJobsPage({
  mode,
  editJobId,
  user,
  authReady,
  onNavigate,
  onSignIn,
}: EmployerJobsPageProps) {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [permissions, setPermissions] = useState<AuthorPermissions | null>(null);
  const [myJobs, setMyJobs] = useState<JobWithAssessment[]>([]);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [upgradePromptCode, setUpgradePromptCode] = useState<string | null>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [jobCategory, setJobCategory] = useState<string>(LOW_RISK_CATEGORIES[0]);
  const [workplaceType, setWorkplaceType] = useState<WorkplaceType>('VERIFIED_BUSINESS_PREMISES');
  const [workplaceAddress, setWorkplaceAddress] = useState('');
  const [isRemote, setIsRemote] = useState(false);
  const [hourlyWageVnd, setHourlyWageVnd] = useState('35000');
  const [taskDetails, setTaskDetails] = useState('');
  const [description, setDescription] = useState('');

  const resetForm = useCallback(() => {
    setTitle('');
    setJobCategory(LOW_RISK_CATEGORIES[0]);
    setWorkplaceType('VERIFIED_BUSINESS_PREMISES');
    setWorkplaceAddress('');
    setIsRemote(false);
    setHourlyWageVnd('35000');
    setTaskDetails('');
    setDescription('');
  }, []);

  const loadEmployerData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setBannerError(null);
    try {
      const idToken = await user.getIdToken();
      const res = await safeFetchJson<{
        permissions?: AuthorPermissions;
        jobs?: JobWithAssessment[];
      }>('/api/jobs/mine', {
        headers: { Authorization: `Bearer ${idToken}` },
      });

      let loadedPermissions: AuthorPermissions | null = null;
      let jobs: JobWithAssessment[] = [];

      if (!res.ok || !res.data) {
        const shouldFallback =
          res.isHtmlOrNonJson ||
          res.code === 'ADMIN_IAM_REQUIRED' ||
          res.status === 401 ||
          res.status === 403 ||
          res.status === 404 ||
          res.status >= 500;
        if (!shouldFallback) {
          throw new Error(getApiErrorMessage(res, 'Không thể tải danh sách tin tuyển dụng.'));
        }

        if (user.emailVerified) {
          const [profileSnap, businessSnap, jobsSnap] = await Promise.all([
            getDoc(doc(db, FIRESTORE_COLLECTIONS.PROFILES, user.uid)),
            getDocs(
              query(
                collection(db, FIRESTORE_COLLECTIONS.BUSINESS_VERIFICATIONS),
                where('userId', '==', user.uid),
                where('verificationStatus', '==', 'APPROVED'),
                limit(1),
              ),
            ),
            getDocs(
              query(
                collection(db, FIRESTORE_COLLECTIONS.JOB_POSTS),
                where('authorUserId', '==', user.uid),
                limit(50),
              ),
            ),
          ]);
          const profileData = profileSnap.exists() ? (profileSnap.data() as Profile) : null;
          const approvedBusiness = !businessSnap.empty
            ? (businessSnap.docs[0].data() as BusinessVerification)
            : null;
          loadedPermissions = {
            tier: profileData?.verificationTier ?? 0,
            isSuspended: Boolean(profileData?.isSuspended),
            monthlyLowRiskPostsCount: profileData?.monthlyLowRiskPostsCount ?? 0,
            monthlyLowRiskPostsLimit: 3,
            lowRiskCategories: LOW_RISK_CATEGORIES,
            approvedBusinessCategories: approvedBusiness?.allowedJobCategories ?? [],
            hasApprovedBusiness: Boolean(approvedBusiness),
          };
          jobs = jobsSnap.docs
            .map((d) => d.data() as JobWithAssessment)
            .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
        } else {
          loadedPermissions = {
            tier: 0,
            isSuspended: false,
            monthlyLowRiskPostsCount: 0,
            monthlyLowRiskPostsLimit: 3,
            lowRiskCategories: LOW_RISK_CATEGORIES,
            approvedBusinessCategories: [],
            hasApprovedBusiness: false,
          };
          jobs = [];
        }
      } else {
        loadedPermissions = res.data.permissions ?? null;
        jobs = res.data.jobs ?? [];
      }

      setPermissions(loadedPermissions);
      setMyJobs(jobs);

      if (mode === 'edit' && editJobId) {
        const target = jobs.find((j) => j.jobId === editJobId);
        if (target) {
          setTitle(target.title);
          setJobCategory(target.jobCategory);
          setWorkplaceType(target.workplaceType);
          setWorkplaceAddress(target.workplaceAddress);
          setIsRemote(target.isRemote);
          setHourlyWageVnd(String(target.hourlyWageVnd));
          setTaskDetails(target.taskDetails);
          setDescription(target.description);
        }
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu nhà tuyển dụng.');
    } finally {
      setLoading(false);
    }
  }, [user, mode, editJobId]);

  useEffect(() => {
    if (authReady && user) {
      void loadEmployerData();
    }
  }, [authReady, user, loadEmployerData]);

  useEffect(() => {
    if (mode === 'create') {
      resetForm();
    }
  }, [mode, resetForm]);

  const handleSaveOrPublish = async (intent: 'SAVE_DRAFT' | 'SUBMIT_FOR_APPROVAL') => {
    if (!user) return;
    setBannerError(null);
    setBannerNotice(null);
    setUpgradePromptCode(null);
    setSubmitting(true);

    try {
      const idToken = await user.getIdToken();
      const parsedWage = Number.parseInt(hourlyWageVnd, 10);
      if (!Number.isFinite(parsedWage) || parsedWage < 0) {
        throw new Error('Vui lòng nhập mức thù lao hợp lệ (VNĐ/giờ).');
      }

      const payload = {
        title: title.trim(),
        description: description.trim(),
        taskDetails: taskDetails.trim(),
        jobCategory,
        workplaceType,
        workplaceAddress: workplaceAddress.trim(),
        isRemote,
        hourlyWageVnd: parsedWage,
        intent,
      };

      const isEdit = mode === 'edit' && Boolean(editJobId);
      const url = isEdit ? `/api/jobs/${editJobId}` : '/api/jobs';
      const method = isEdit ? 'PATCH' : 'POST';

      const res = await safeFetchJson<{ job?: JobPost }>(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        if (
          res.code === 'TIER_INSUFFICIENT_FOR_PUBLISH' ||
          res.code === 'TIER3_REQUIRED_FOR_CATEGORY' ||
          res.code === 'MONTHLY_LIMIT_EXCEEDED' ||
          res.code === 'JOB_CATEGORY_OUT_OF_BUSINESS_SCOPE'
        ) {
          setUpgradePromptCode(res.code);
        }
        throw new Error(getApiErrorMessage(res, 'Không thể lưu tin tuyển dụng.'));
      }

      if (intent === 'SAVE_DRAFT') {
        setBannerNotice('Đã lưu bản nháp bài tuyển dụng (Draft).');
      } else if (res.data?.job) {
        setBannerNotice(
          `Risk Engine đã đánh giá ${res.data.job.riskScore ?? 0}/100 điểm · Trạng thái mới: ${res.data.job.status}.`,
        );
      }

      await loadEmployerData();
      if (mode === 'create' || mode === 'edit') {
        onNavigate('/employer/jobs');
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Lỗi lưu bài đăng.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!authReady) {
    return <TableRowSkeleton rows={4} />;
  }

  if (!user) {
    return (
      <EmptyState
        icon={<FolderKanban className="w-6 h-6" />}
        title="Đăng nhập để quản lý & đăng tin tuyển dụng"
        description="Tài khoản FirstWork cho phép lưu bản nháp miễn phí ở Cấp 1 và công khai bài đăng khi đạt Cấp 2 hoặc Cấp 3."
        actionLabel="Đăng nhập ngay"
        onAction={onSignIn}
      />
    );
  }

  const tier = permissions?.tier ?? 0;
  const remainingTier2 = Math.max(
    0,
    (permissions?.monthlyLowRiskPostsLimit ?? 3) - (permissions?.monthlyLowRiskPostsCount ?? 0),
  );
  const canPublish = tier >= 2 && !permissions?.isSuspended;
  const currentWageBenchmark = CATEGORY_WAGE_BENCHMARKS[jobCategory] ?? DEFAULT_WAGE_BENCHMARK;

  return (
    <div className="space-y-6">
      {/* Top Tier Permission Status Banner */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              tier >= 3
                ? 'bg-emerald-50 text-emerald-600'
                : tier === 2
                  ? 'bg-blue-50 text-blue-600'
                  : 'bg-slate-100 text-slate-600'
            }`}
          >
            {tier >= 2 ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          </div>
          <div className="space-y-0.5">
            <div className="text-sm font-semibold text-slate-900 tabular-nums">
              {permissions?.isSuspended
                ? 'Tài khoản đang tạm giới hạn quyền đăng tin'
                : tier >= 3
                  ? 'Bạn đang ở Cấp 3 (Doanh nghiệp đã xác minh): Không giới hạn lượt đăng trong ngành đã duyệt'
                  : tier === 2
                    ? `Bạn đang ở Cấp 2: Còn ${remainingTier2}/3 lượt đăng việc rủi ro thấp trong tháng này`
                    : `Bạn đang ở Cấp ${tier}: Có thể soạn thảo & lưu nháp (Draft), cần xác minh Cấp 2 để công khai`}
            </div>
            <p className="text-xs text-slate-600">
              {tier >= 3 && permissions?.approvedBusinessCategories.length
                ? `Ngành nghề được phép đăng: ${permissions.approvedBusinessCategories.join(' · ')}`
                : tier === 2
                  ? 'Mọi công việc rủi ro cao hoặc cần trên 3 tin/tháng yêu cầu nâng cấp Doanh nghiệp Cấp 3.'
                  : 'Hoàn thành xác minh danh tính cá nhân để mở khóa công khai tin tuyển dụng.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {tier < 3 && (
            <button
              type="button"
              onClick={() => onNavigate('/settings/verification')}
              className="px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors min-h-[40px] whitespace-nowrap"
            >
              {tier < 2 ? 'Nâng cấp Cấp 2' : 'Nâng cấp Cấp 3'}
            </button>
          )}
          {mode === 'list' && (
            <button
              type="button"
              onClick={() => onNavigate('/employer/jobs/create')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors min-h-[40px] whitespace-nowrap"
            >
              {canPublish ? <Plus className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              Tạo tin mới
            </button>
          )}
        </div>
      </section>

      {bannerNotice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-xl px-4 py-3 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{bannerNotice}</span>
        </div>
      )}

      {bannerError && (
        <div className="bg-red-50 border border-red-200 text-red-900 text-sm rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{bannerError}</span>
          </div>
          {upgradePromptCode && (
            <button
              type="button"
              onClick={() => onNavigate('/settings/verification')}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0"
            >
              Đi tới Xác minh tài khoản
            </button>
          )}
        </div>
      )}

      {mode === 'list' ? (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-slate-900">Tin tuyển dụng của bạn</h1>
              <p className="text-xs text-slate-500">
                Theo dõi trạng thái hiển thị, điểm rủi ro tự động và chỉnh sửa bản nháp.
              </p>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadEmployerData()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg min-h-[40px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Làm mới
            </button>
          </div>

          {loading ? (
            <TableRowSkeleton rows={4} />
          ) : myJobs.length === 0 ? (
            <EmptyState
              icon={<FilePlus2 className="w-6 h-6" />}
              title="Bạn chưa có tin tuyển dụng nào"
              description="Bắt đầu tạo tin tuyển dụng đầu tiên. Nếu bạn đang ở Cấp 1, bạn vẫn có thể lưu bản nháp để chuẩn bị trước."
              actionLabel="Tạo tin tuyển dụng"
              onAction={() => onNavigate('/employer/jobs/create')}
            />
          ) : (
            <>
              {/* Desktop Clean Table (>= lg) */}
              <div className="hidden lg:block bg-white border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                      <th className="py-3.5 px-4">Tin tuyển dụng</th>
                      <th className="py-3.5 px-4">Trạng thái</th>
                      <th className="py-3.5 px-4">Thù lao</th>
                      <th className="py-3.5 px-4">Risk Score</th>
                      <th className="py-3.5 px-4 text-right">Hành động</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {myJobs.map((job) => {
                      const canEdit =
                        job.status !== 'REJECTED' && job.status !== 'HIDDEN_UNDER_REVIEW';
                      return (
                        <tr key={job.jobId} className="hover:bg-slate-50/70 align-top">
                          <td className="py-4 px-4 max-w-md">
                            <div className="font-semibold text-slate-900">{job.title}</div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {job.jobCategory} · {job.workplaceAddress}
                            </div>
                            {job.moderationNote && (
                              <div className="text-xs text-slate-600 mt-1.5 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5">
                                {job.moderationNote}
                              </div>
                            )}
                          </td>
                          <td className="py-4 px-4">
                            <JobStatusBadge status={job.status} />
                          </td>
                          <td className="py-4 px-4 font-mono text-xs font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                            {job.hourlyWageVnd.toLocaleString('vi-VN')} đ/h
                          </td>
                          <td className="py-4 px-4 font-mono text-xs tabular-nums">
                            {typeof job.riskScore === 'number' ? (
                              <span
                                className={
                                  job.riskScore > 70
                                    ? 'text-red-700 font-semibold'
                                    : job.riskScore > 25
                                      ? 'text-amber-700 font-semibold'
                                      : 'text-emerald-700 font-semibold'
                                }
                              >
                                {job.riskScore}/100
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-4 px-4 text-right">
                            <div className="inline-flex items-center gap-2">
                              {job.status === 'PUBLISHED' && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate(`/jobs/${job.jobId}`)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  Xem
                                </button>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate(`/employer/jobs/edit/${job.jobId}`)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  Sửa
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards (< lg) — Zero horizontal overflow */}
              <div className="lg:hidden space-y-3">
                {myJobs.map((job) => {
                  const canEdit =
                    job.status !== 'REJECTED' && job.status !== 'HIDDEN_UNDER_REVIEW';
                  return (
                    <article
                      key={job.jobId}
                      className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <h3 className="text-sm font-semibold text-slate-900">{job.title}</h3>
                          <p className="text-xs text-slate-500">
                            {job.jobCategory} · {job.hourlyWageVnd.toLocaleString('vi-VN')} đ/giờ
                          </p>
                        </div>
                        <JobStatusBadge status={job.status} />
                      </div>

                      {typeof job.riskScore === 'number' && (
                        <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between">
                          <span>Điểm rủi ro hệ thống:</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {job.riskScore}/100
                          </span>
                        </div>
                      )}

                      <div className="flex items-center gap-2 pt-1">
                        {job.status === 'PUBLISHED' && (
                          <button
                            type="button"
                            onClick={() => onNavigate(`/jobs/${job.jobId}`)}
                            className="flex-1 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg min-h-[42px]"
                          >
                            Xem tin công khai
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => onNavigate(`/employer/jobs/edit/${job.jobId}`)}
                            className="flex-1 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg min-h-[42px]"
                          >
                            Chỉnh sửa tin
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </section>
      ) : (
        /* CREATE / EDIT JOB FORM */
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-7 space-y-6">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => onNavigate('/employer/jobs')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 mb-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Quay lại danh sách tin
              </button>
              <h1 className="text-xl font-bold text-slate-900">
                {mode === 'edit' ? 'Chỉnh sửa bài tuyển dụng' : 'Soạn tin tuyển dụng mới'}
              </h1>
              <p className="text-xs text-slate-500">
                Mọi tin gửi công khai đều được hệ thống kiểm tra quyền theo cấp độ và đánh giá rủi ro tự động.
              </p>
            </div>
          </div>

          {!canPublish && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-amber-900">
                <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-semibold">Tính năng Công khai bài đang khóa ở Cấp {tier}</div>
                  <p className="text-amber-800">
                    Bạn vẫn có thể soạn thảo đầy đủ nội dung và bấm <strong>Lưu bản nháp (Draft)</strong>. Khi nâng cấp lên Cấp 2, bạn có thể công khai ngay chỉ với 1 lần nhấn.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/settings/verification')}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0 min-h-[40px]"
              >
                Nâng cấp lên Cấp 2
              </button>
            </div>
          )}

          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Tiêu đề công việc *</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ví dụ: Nhân viên Pha chế Ca Sáng tại Quận 1"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Danh mục công việc *</span>
                <select
                  value={jobCategory}
                  onChange={(e) => setJobCategory(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                >
                  {STANDARD_INDUSTRY_CATEGORIES.map((group) => (
                    <optgroup key={group.industry} label={group.industry}>
                      {group.jobCategories.map((cat) => {
                        const isLow = (LOW_RISK_CATEGORIES as readonly string[]).includes(cat);
                        return (
                          <option key={cat} value={cat}>
                            {cat} {isLow ? '(Rủi ro thấp · Cấp 2+)' : '(Yêu cầu Cấp 3)'}
                          </option>
                        );
                      })}
                    </optgroup>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Thù lao (VNĐ/giờ) · Khung chuẩn:{' '}
                  <span className="font-mono tabular-nums text-slate-500">
                    {currentWageBenchmark.minHourlyVnd.toLocaleString('vi-VN')}–
                    {currentWageBenchmark.maxHourlyVnd.toLocaleString('vi-VN')}đ
                  </span>
                </span>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={hourlyWageVnd}
                  onChange={(e) => setHourlyWageVnd(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Hình thức địa điểm *</span>
                <select
                  value={workplaceType}
                  onChange={(e) => {
                    const next = e.target.value as WorkplaceType;
                    setWorkplaceType(next);
                    setIsRemote(next === 'REMOTE');
                  }}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                >
                  {WORKPLACE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Địa chỉ làm việc *</span>
                <input
                  type="text"
                  value={workplaceAddress}
                  onChange={(e) => setWorkplaceAddress(e.target.value)}
                  placeholder="Số nhà, đường, Phường, Quận"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                />
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Đầu việc cụ thể trong ca (tối thiểu 25 ký tự) *
              </span>
              <textarea
                rows={2}
                value={taskDetails}
                onChange={(e) => setTaskDetails(e.target.value)}
                placeholder="Ví dụ: Chuẩn bị nguyên liệu quầy pha chế, phục vụ khách hàng theo thực đơn và vệ sinh khu vực quầy cuối ca."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Mô tả chi tiết & Quyền lợi (tối thiểu 50 ký tự) *
              </span>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mô tả rõ thời gian làm việc, quyền lợi bảo hiểm/phụ cấp và quy trình trả lương minh bạch..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </label>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSaveOrPublish('SAVE_DRAFT')}
              className="flex-1 px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors min-h-[44px]"
            >
              {submitting ? 'Đang lưu...' : 'Lưu bản nháp (Draft)'}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSaveOrPublish('SUBMIT_FOR_APPROVAL')}
              className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg transition-colors min-h-[44px] ${
                canPublish
                  ? 'bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-40'
                  : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
              }`}
            >
              {!canPublish && <Lock className="w-4 h-4" />}
              {submitting ? 'Đang gửi...' : 'Công khai bài đăng'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
