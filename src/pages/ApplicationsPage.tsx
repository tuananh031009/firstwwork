import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import {
  Bookmark,
  Briefcase,
  CheckCircle2,
  MapPin,
  Trash2,
} from 'lucide-react';
import { db } from '../lib/firebase/client.ts';
import { getApiErrorMessage, safeFetchJson } from '../lib/http.ts';
import { FIRESTORE_COLLECTIONS, type JobPost, type PublicEmployerBadge } from '../types/verification.ts';
import { EmptyState, JobCardSkeletonList } from '../components/ui/States.tsx';
import { EmployerTrustPill } from '../components/ui/VerificationBadge.tsx';

interface ApplicationsPageProps {
  user: User | null;
  authReady: boolean;
  appliedJobIds: string[];
  savedJobIds: string[];
  onRemoveApplied: (jobId: string) => void;
  onToggleSaveJob: (jobId: string) => void;
  onNavigate: (path: string) => void;
}

interface JobRecord extends JobPost {
  employerBadge?: PublicEmployerBadge | null;
}

export function ApplicationsPage({
  user,
  authReady,
  appliedJobIds,
  savedJobIds,
  onRemoveApplied,
  onToggleSaveJob,
  onNavigate,
}: ApplicationsPageProps) {
  const [tab, setTab] = useState<'APPLIED' | 'SAVED'>('APPLIED');
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await safeFetchJson<{ jobs?: JobRecord[] }>('/api/jobs/public');
      if (!res.ok || !res.data) {
        const shouldFallbackToClientFirestore =
          res.isHtmlOrNonJson ||
          res.code === 'ADMIN_IAM_REQUIRED' ||
          res.status === 401 ||
          res.status === 403 ||
          res.status === 404 ||
          res.status >= 500;
        if (shouldFallbackToClientFirestore) {
          const q = query(
            collection(db, FIRESTORE_COLLECTIONS.JOB_POSTS),
            where('status', '==', 'PUBLISHED'),
            limit(30),
          );
          const snap = await getDocs(q);
          setJobs(snap.docs.map((d) => d.data() as JobRecord));
          return;
        }
        throw new Error(getApiErrorMessage(res, 'Không thể tải danh sách công việc.'));
      }
      setJobs(res.data.jobs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi kết nối máy chủ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const appliedSet = useMemo(() => new Set(appliedJobIds), [appliedJobIds]);
  const savedSet = useMemo(() => new Set(savedJobIds), [savedJobIds]);

  const displayedJobs = useMemo(() => {
    const targetSet = tab === 'APPLIED' ? appliedSet : savedSet;
    return jobs.filter((j) => targetSet.has(j.jobId));
  }, [jobs, tab, appliedSet, savedSet]);

  if (!authReady) {
    return <JobCardSkeletonList count={2} />;
  }

  if (!user) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center max-w-lg mx-auto space-y-4">
        <h1 className="text-xl font-bold text-slate-900">Quản lý ứng tuyển</h1>
        <p className="text-sm text-slate-600">
          Vui lòng đăng nhập để theo dõi các công việc bạn đã ứng tuyển và danh sách việc đã lưu.
        </p>
        <div className="flex items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('/login')}
            className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl min-h-[44px]"
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/jobs')}
            className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl min-h-[44px]"
          >
            Khám phá việc làm
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Quản lý ứng tuyển &amp; Việc đã lưu
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Theo dõi các tin tuyển dụng bạn đã đánh dấu ứng tuyển trên trình duyệt này.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setTab('APPLIED')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors tabular-nums ${
              tab === 'APPLIED' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Đã ứng tuyển ({appliedJobIds.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('SAVED')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors tabular-nums ${
              tab === 'SAVED' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Đã lưu ({savedJobIds.length})
          </button>
        </div>
      </div>

      {loading ? (
        <JobCardSkeletonList count={3} />
      ) : error ? (
        <div className="p-5 bg-red-50 border border-red-200 rounded-2xl text-sm text-red-700 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadJobs()}
            className="px-3 py-1.5 text-xs font-semibold bg-white border border-red-200 rounded-lg"
          >
            Thử lại
          </button>
        </div>
      ) : displayedJobs.length === 0 ? (
        <EmptyState
          icon={tab === 'APPLIED' ? <Briefcase className="w-6 h-6" /> : <Bookmark className="w-6 h-6" />}
          title={
            tab === 'APPLIED'
              ? 'Bạn chưa ghi nhận lượt ứng tuyển nào'
              : 'Danh sách việc làm đã lưu đang trống'
          }
          description="Khám phá các tin tuyển dụng đang công khai và kiểm tra huy hiệu xác minh trước khi ứng tuyển."
          actionLabel="Tìm việc làm ngay"
          onAction={() => onNavigate('/jobs')}
        />
      ) : (
        <div className="space-y-3">
          {displayedJobs.map((job) => (
            <div
              key={job.jobId}
              className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {tab === 'APPLIED' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md">
                      <CheckCircle2 className="w-3 h-3" />
                      Đã đánh dấu ứng tuyển
                    </span>
                  )}
                  <EmployerTrustPill
                    badge={job.employerBadge}
                    authorTier={job.authorTierAtSubmission}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(`/jobs/${job.jobId}`)}
                  className="text-left text-base font-semibold text-slate-900 hover:text-blue-600 transition-colors"
                >
                  {job.title}
                </button>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                  <span className="font-semibold text-slate-800 tabular-nums">
                    {job.hourlyWageVnd.toLocaleString('vi-VN')}đ/giờ
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {job.isRemote ? 'Làm từ xa' : job.workplaceAddress}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate(`/jobs/${job.jobId}`)}
                  className="px-3.5 py-2 text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-xl min-h-[40px]"
                >
                  Xem chi tiết
                </button>
                <button
                  type="button"
                  onClick={() =>
                    tab === 'APPLIED' ? onRemoveApplied(job.jobId) : onToggleSaveJob(job.jobId)
                  }
                  aria-label="Xóa khỏi danh sách"
                  className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 border border-slate-200 rounded-xl min-h-[40px] min-w-[40px] flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
