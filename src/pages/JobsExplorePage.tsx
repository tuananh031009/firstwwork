import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Briefcase,
  Filter,
  MapPin,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import {
  FIRESTORE_COLLECTIONS,
  STANDARD_INDUSTRY_CATEGORIES,
  type JobPost,
  type PublicEmployerBadge,
} from '../types/verification.ts';
import { db } from '../lib/firebase/client.ts';
import { getApiErrorMessage, safeFetchJson } from '../lib/http.ts';
import { EmptyState, JobCardSkeletonList } from '../components/ui/States.tsx';
import { EmployerTrustPill } from '../components/ui/VerificationBadge.tsx';

export interface PublicJobCardItem extends JobPost {
  employerBadge?: PublicEmployerBadge | null;
}

interface JobsExplorePageProps {
  mode: 'explore' | 'saved';
  searchQuery: string;
  presetWorkMode?: 'ALL' | 'ONLINE' | 'OFFLINE';
  presetCategory?: string;
  presetVersion?: number;
  savedJobIds: string[];
  onToggleSaveJob: (jobId: string) => void;
  onOpenJobDetail: (jobId: string) => void;
  onSearchQueryChange: (q: string) => void;
  onNavigateExplore: () => void;
}

const ALL_CATEGORIES_FLAT = STANDARD_INDUSTRY_CATEGORIES.flatMap((g) => g.jobCategories);

export function JobsExplorePage({
  mode,
  searchQuery,
  presetWorkMode = 'ALL',
  presetCategory = 'ALL',
  presetVersion = 0,
  savedJobIds,
  onToggleSaveJob,
  onOpenJobDetail,
  onSearchQueryChange,
  onNavigateExplore,
}: JobsExplorePageProps) {
  const [jobs, setJobs] = useState<PublicJobCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Smart Filters
  const [selectedCategory, setSelectedCategory] = useState<string>(presetCategory);
  const [minWageVnd, setMinWageVnd] = useState<number>(0);
  const [workMode, setWorkMode] = useState<'ALL' | 'ONLINE' | 'OFFLINE'>(presetWorkMode);
  const [tierFilter, setTierFilter] = useState<'ALL' | 'TIER3' | 'TIER2'>('ALL');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  useEffect(() => {
    if (presetVersion > 0) {
      setWorkMode(presetWorkMode);
      setSelectedCategory(presetCategory);
    }
  }, [presetVersion, presetWorkMode, presetCategory]);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await safeFetchJson<{ jobs?: PublicJobCardItem[] }>('/api/jobs/public');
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
          const clientJobs: PublicJobCardItem[] = snap.docs
            .map((d) => d.data() as PublicJobCardItem)
            .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
          setJobs(clientJobs);
          return;
        }
        throw new Error(getApiErrorMessage(res, 'Không thể tải danh sách việc làm.'));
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

  const savedSet = useMemo(() => new Set(savedJobIds), [savedJobIds]);

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((job) => {
      if (mode === 'saved' && !savedSet.has(job.jobId)) {
        return false;
      }
      if (q) {
        const hay = `${job.title} ${job.jobCategory} ${job.workplaceAddress} ${
          job.employerBadge?.businessName ?? ''
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (selectedCategory !== 'ALL' && job.jobCategory !== selectedCategory) {
        return false;
      }
      if (minWageVnd > 0 && job.hourlyWageVnd < minWageVnd) {
        return false;
      }
      if (workMode === 'ONLINE' && !job.isRemote) {
        return false;
      }
      if (workMode === 'OFFLINE' && job.isRemote) {
        return false;
      }
      const effTier = job.employerBadge?.verificationTier ?? job.authorTierAtSubmission;
      if (tierFilter === 'TIER3' && effTier < 3) return false;
      if (tierFilter === 'TIER2' && effTier < 2) return false;
      return true;
    });
  }, [jobs, mode, savedSet, searchQuery, selectedCategory, minWageVnd, workMode, tierFilter]);

  const activeFilterCount =
    (selectedCategory !== 'ALL' ? 1 : 0) +
    (minWageVnd > 0 ? 1 : 0) +
    (workMode !== 'ALL' ? 1 : 0) +
    (tierFilter !== 'ALL' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const resetFilters = () => {
    setSelectedCategory('ALL');
    setMinWageVnd(0);
    setWorkMode('ALL');
    setTierFilter('ALL');
    onSearchQueryChange('');
  };

  const renderFilterForm = () => (
    <div className="space-y-5">
      <div className="space-y-2">
        <label className="block text-xs font-semibold text-slate-700">Ngành nghề</label>
        <select
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value)}
          className="w-full px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
        >
          <option value="ALL">Tất cả ngành nghề</option>
          {ALL_CATEGORIES_FLAT.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <label className="block text-xs font-semibold text-slate-700">Mức thù lao tối thiểu</label>
        <div className="grid grid-cols-2 gap-2">
          {[
            { value: 0, label: 'Tất cả' },
            { value: 25000, label: '≥ 25k/giờ' },
            { value: 35000, label: '≥ 35k/giờ' },
            { value: 50000, label: '≥ 50k/giờ' },
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setMinWageVnd(opt.value)}
              className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors min-h-[40px] tabular-nums ${
                minWageVnd === opt.value
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <label className="block text-xs font-semibold text-slate-700">Hình thức làm việc</label>
        <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'ALL', label: 'Tất cả' },
              { id: 'OFFLINE', label: 'Trực tiếp' },
              { id: 'ONLINE', label: 'Online' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setWorkMode(opt.id)}
              className={`py-2 text-xs font-medium rounded-md transition-colors ${
                workMode === opt.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <label className="block text-xs font-semibold text-slate-700">Độ tin cậy người đăng</label>
        <div className="space-y-1.5">
          {(
            [
              { id: 'ALL', label: 'Tất cả nhà tuyển dụng' },
              { id: 'TIER2', label: 'Từ Cấp 2 trở lên (Cá nhân KYC)' },
              { id: 'TIER3', label: 'Chỉ Doanh nghiệp Cấp 3' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTierFilter(opt.id)}
              className={`w-full text-left px-3 py-2.5 text-xs font-medium rounded-lg border transition-colors min-h-[42px] ${
                tierFilter === opt.id
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {activeFilterCount > 0 && (
        <button
          type="button"
          onClick={resetFilters}
          className="w-full py-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors min-h-[42px]"
        >
          Đặt lại bộ lọc ({activeFilterCount})
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Page Intro + Mobile Search & Filter Trigger */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight text-balance">
              {mode === 'saved'
                ? 'Việc làm đã lưu'
                : 'Khám phá việc làm minh bạch & an toàn'}
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">
              {mode === 'saved'
                ? 'Danh sách các công việc bạn đã đánh dấu để xem lại hoặc ứng tuyển sau.'
                : 'Mỗi tin tuyển dụng trên FirstWork đều gắn huy hiệu cấp độ xác minh thực tế của người đăng và được sàng lọc tự động.'}
            </p>
          </div>
          <div className="text-xs font-medium text-slate-500 tabular-nums shrink-0">
            {loading ? 'Đang tải...' : `${filteredJobs.length} việc làm phù hợp`}
          </div>
        </div>

        {/* Mobile Search & Filter Bar */}
        <div className="flex md:hidden items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Tìm tên việc, quận, cửa hàng..."
              className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg min-h-[44px]"
            />
          </div>
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg min-h-[44px] shrink-0"
          >
            <SlidersHorizontal className="w-4 h-4" />
            Lọc{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
        </div>
      </section>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-xl px-4 py-3 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadJobs()}
            className="text-xs font-semibold underline shrink-0"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Desktop 2-Column Marketplace Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Desktop Smart Filters Sidebar */}
        <aside className="hidden lg:block lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 sticky top-24">
          <div className="flex items-center gap-2 pb-3 mb-4 border-b border-slate-100">
            <Filter className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900">Bộ lọc thông minh</h2>
          </div>
          {renderFilterForm()}
        </aside>

        {/* Job Cards Grid */}
        <section className="lg:col-span-9 space-y-4">
          {loading ? (
            <JobCardSkeletonList count={4} />
          ) : filteredJobs.length === 0 ? (
            mode === 'saved' ? (
              <EmptyState
                icon={<Bookmark className="w-6 h-6" />}
                title="Chưa có việc làm nào được lưu"
                description="Khi xem danh sách việc làm, bạn có thể bấm biểu tượng lưu để theo dõi nhanh các công việc từ nhà tuyển dụng uy tín."
                actionLabel="Khám phá việc làm ngay"
                onAction={onNavigateExplore}
              />
            ) : (
              <EmptyState
                icon={<Briefcase className="w-6 h-6" />}
                title="Không tìm thấy tin tuyển dụng phù hợp"
                description={
                  activeFilterCount > 0
                    ? 'Hãy thử mở rộng mức thù lao hoặc chọn lại ngành nghề khác để xem nhiều cơ hội hơn.'
                    : 'Hiện chưa có tin tuyển dụng công khai nào. Bạn có thể quay lại sau hoặc tự đăng tin tuyển dụng.'
                }
                actionLabel={activeFilterCount > 0 ? 'Xóa bộ lọc' : 'Tải lại danh sách'}
                onAction={activeFilterCount > 0 ? resetFilters : () => void loadJobs()}
              />
            )
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredJobs.map((job) => {
                const isSaved = savedSet.has(job.jobId);
                return (
                  <article
                    key={job.jobId}
                    className="bg-white border border-slate-200 hover:border-blue-300 rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors"
                  >
                    <div className="space-y-3">
                      {/* Title + Bookmark */}
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => onOpenJobDetail(job.jobId)}
                          className="text-left group flex-1 min-w-0"
                        >
                          <h2 className="text-base font-semibold text-slate-900 group-hover:text-blue-600 transition-colors line-clamp-2">
                            {job.title}
                          </h2>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleSaveJob(job.jobId)}
                          aria-label={isSaved ? 'Bỏ lưu việc làm' : 'Lưu việc làm'}
                          className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
                            isSaved
                              ? 'bg-blue-50 border-blue-200 text-blue-600'
                              : 'bg-white border-slate-200 text-slate-400 hover:text-slate-700'
                          }`}
                        >
                          <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                        </button>
                      </div>

                      {/* Unboxed Metadata */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                        <span className="font-medium text-slate-700">{job.jobCategory}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.isRemote ? 'Làm Online' : 'Tại địa điểm'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
                          <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                          <span className="truncate">{job.workplaceAddress}</span>
                        </span>
                      </div>

                      {/* Prominent Employer Verification Badge */}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <EmployerTrustPill
                          badge={job.employerBadge}
                          authorTier={job.authorTierAtSubmission}
                        />
                        {job.employerBadge?.businessName && (
                          <span className="text-xs font-medium text-slate-700 truncate max-w-[200px]">
                            {job.employerBadge.businessName}
                          </span>
                        )}
                      </div>

                      <p className="text-sm text-slate-600 line-clamp-2 leading-relaxed">
                        {job.description}
                      </p>
                    </div>

                    {/* Footer: Wage + View CTA */}
                    <div className="pt-3.5 border-t border-slate-100 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[11px] text-slate-500">Thù lao</div>
                        <div className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                          {job.hourlyWageVnd.toLocaleString('vi-VN')} đ/giờ
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenJobDetail(job.jobId)}
                        className="px-4 py-2 text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors min-h-[40px] whitespace-nowrap"
                      >
                        Xem chi tiết
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Mobile Filter Drawer / Full-screen Modal */}
      {mobileFilterOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Bộ lọc tìm kiếm</h2>
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1">{renderFilterForm()}</div>
            <div className="p-4 border-t border-slate-200 bg-slate-50 rounded-b-2xl">
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                className="w-full py-3 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg min-h-[44px]"
              >
                Xem {filteredJobs.length} kết quả
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
