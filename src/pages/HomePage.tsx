import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  HeadphonesIcon,
  MapPin,
  Search,
  Shield,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import { db } from '../lib/firebase/client.ts';
import { getApiErrorMessage, safeFetchJson } from '../lib/http.ts';
import { FIRESTORE_COLLECTIONS, type JobPost, type PublicEmployerBadge } from '../types/verification.ts';
import { EmptyState, JobCardSkeletonList } from '../components/ui/States.tsx';
import { EmployerTrustPill } from '../components/ui/VerificationBadge.tsx';

export interface HomeJobExplorePreset {
  query?: string;
  workMode?: 'ALL' | 'ONLINE' | 'OFFLINE';
  category?: string;
}

interface HomePageProps {
  user: User | null;
  onNavigate: (path: string) => void;
  onExploreWithPreset: (preset: HomeJobExplorePreset) => void;
}

interface FeaturedJobItem extends JobPost {
  employerBadge?: PublicEmployerBadge | null;
}

const POPULAR_KEYWORDS = ['Thiết kế', 'Phục vụ', 'Nhập liệu', 'Gia sư'];

const JOB_CATEGORIES = [
  {
    id: 'online',
    title: 'Công việc trực tuyến',
    subtitle: 'Làm từ xa, linh hoạt thời gian',
    image: '/src/assets/images/cat_online_work_1797003802167.jpg',
    preset: { workMode: 'ONLINE' as const, category: 'ALL', query: '' },
  },
  {
    id: 'onsite',
    title: 'Công việc thực tế',
    subtitle: 'Tại cửa hàng, doanh nghiệp',
    image: '/src/assets/images/cat_onsite_work_1797003804283.jpg',
    preset: { workMode: 'OFFLINE' as const, category: 'ALL', query: '' },
  },
  {
    id: 'business',
    title: 'Hỗ trợ kinh doanh',
    subtitle: 'Marketing, bán hàng, thu ngân',
    image: '/src/assets/images/cat_business_support_1797003805363.jpg',
    preset: { workMode: 'ALL' as const, category: 'Nhân viên bán hàng', query: '' },
  },
  {
    id: 'other',
    title: 'Dịch vụ khác',
    subtitle: 'Gia sư, nhập liệu, đa lĩnh vực',
    image: '/src/assets/images/cat_other_services_1797003805138.jpg',
    preset: { workMode: 'ALL' as const, category: 'ALL', query: '' },
  },
];

function getJobCategoryIllustration(job: FeaturedJobItem): string {
  if (job.isRemote) return '/src/assets/images/cat_online_work_1797003802167.jpg';
  if (job.jobCategory.includes('bán hàng') || job.jobCategory.includes('Marketing')) {
    return '/src/assets/images/cat_business_support_1797003805363.jpg';
  }
  return '/src/assets/images/cat_onsite_work_1797003804283.jpg';
}

export function HomePage({ user, onNavigate, onExploreWithPreset }: HomePageProps) {
  const [heroQuery, setHeroQuery] = useState('');
  const [featuredJobs, setFeaturedJobs] = useState<FeaturedJobItem[]>([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobsError, setJobsError] = useState<string | null>(null);
  const [showDemoReviewSample, setShowDemoReviewSample] = useState(false);

  const [heroImgError, setHeroImgError] = useState(false);
  const [trustBgError, setTrustBgError] = useState(false);

  const loadFeaturedJobs = useCallback(async () => {
    setJobsLoading(true);
    setJobsError(null);
    try {
      const res = await safeFetchJson<{ jobs?: FeaturedJobItem[] }>('/api/jobs/public');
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
            limit(6),
          );
          const snap = await getDocs(q);
          const items = snap.docs
            .map((d) => d.data() as FeaturedJobItem)
            .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
            .slice(0, 3);
          setFeaturedJobs(items);
          return;
        }
        throw new Error(getApiErrorMessage(res, 'Không thể tải danh sách công việc nổi bật.'));
      }
      setFeaturedJobs((res.data.jobs ?? []).slice(0, 3));
    } catch (err) {
      setJobsError(err instanceof Error ? err.message : 'Không thể kết nối máy chủ.');
    } finally {
      setJobsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeaturedJobs();
  }, [loadFeaturedJobs]);

  const handleHeroSearch = (e: FormEvent) => {
    e.preventDefault();
    onExploreWithPreset({ query: heroQuery.trim(), workMode: 'ALL', category: 'ALL' });
  };

  return (
    <div className="space-y-16 sm:space-y-20 pb-8">
      {/* B. HERO SECTION */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#EDF5FF] via-white to-[#E6F0FF] border border-blue-100/80 p-6 sm:p-10 lg:p-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Left Copy + Search */}
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-blue-700 bg-white/90 border border-blue-100 px-3 py-1.5 rounded-lg">
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
              <span>Nền tảng việc làm đáng tin cậy</span>
            </div>

            <div className="space-y-3">
              <h1 className="text-[clamp(2.2rem,4.3vw,3.5rem)] font-extrabold tracking-tight text-slate-900 leading-[1.12] text-balance">
                Công việc nhỏ.
                <span className="block text-blue-600">Cơ hội lớn.</span>
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                Kết nối người tìm việc và nhà tuyển dụng với quy trình minh bạch, xác minh danh
                tính rõ ràng và kiểm duyệt an toàn.
              </p>
            </div>

            {/* Hero Job Search Bar */}
            <form
              onSubmit={handleHeroSearch}
              className="bg-white border border-slate-200 rounded-2xl p-2 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-2 max-w-xl"
            >
              <div className="relative flex-1 flex items-center">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                <input
                  type="search"
                  value={heroQuery}
                  onChange={(e) => setHeroQuery(e.target.value)}
                  placeholder="Tìm kiếm công việc (VD: thiết kế, phục vụ, nhập liệu...)"
                  className="w-full pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none rounded-xl min-h-[44px]"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors min-h-[44px] whitespace-nowrap shrink-0"
              >
                <span>Tìm kiếm</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {/* Popular Keywords */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-slate-500">Tìm kiếm phổ biến:</span>
              {POPULAR_KEYWORDS.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => onExploreWithPreset({ query: kw, workMode: 'ALL', category: 'ALL' })}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:border-blue-300 hover:text-blue-700 font-medium transition-colors"
                >
                  {kw}
                </button>
              ))}
            </div>
          </div>

          {/* Right Visual + Trust Callouts */}
          <div className="lg:col-span-6 relative">
            <div className="relative rounded-2xl overflow-hidden border border-white/80 shadow-md bg-slate-100 aspect-[4/3]">
              {!heroImgError ? (
                <img
                  src="/src/assets/images/hero_student_working_1797003803671.jpg"
                  alt="Sinh viên và người trẻ làm việc trong không gian hiện đại cùng FirstWork"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-blue-50 to-sky-100 p-8 text-center">
                  <Briefcase className="w-10 h-10 text-blue-600" />
                  <p className="text-sm font-semibold text-slate-800">
                    Môi trường kết nối việc làm minh bạch cho sinh viên và doanh nghiệp nhỏ
                  </p>
                </div>
              )}

              {/* Bottom-left floating trust indicator */}
              <div className="hidden sm:flex items-center gap-2.5 absolute bottom-4 left-4 bg-white/95 backdrop-blur-sm border border-slate-200/80 rounded-xl px-3.5 py-2.5 shadow-sm">
                <span className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <Briefcase className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-xs font-semibold text-slate-900">Việc làm đa dạng</div>
                  <div className="text-[11px] text-slate-500">Online · Tại cửa hàng</div>
                </div>
              </div>

              {/* Bottom-right floating verification architecture indicator */}
              <div className="hidden sm:flex items-center gap-2.5 absolute bottom-4 right-4 bg-white/95 backdrop-blur-sm border border-slate-200/80 rounded-xl px-3.5 py-2.5 shadow-sm">
                <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-xs font-semibold text-slate-900">Kiểm duyệt 3 cấp độ</div>
                  <div className="text-[11px] text-slate-500">Huy hiệu gắn theo hồ sơ thật</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* C. DANH MỤC CÔNG VIỆC */}
      <section className="space-y-8">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <p className="text-xs font-semibold text-blue-600 uppercase tracking-wider">
            Khám phá danh mục
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
            Tìm kiếm công việc theo nhu cầu của bạn
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {JOB_CATEGORIES.map((cat) => (
            <CategoryCard
              key={cat.id}
              title={cat.title}
              subtitle={cat.subtitle}
              imageSrc={cat.image}
              onClick={() => onExploreWithPreset(cat.preset)}
            />
          ))}
        </div>
      </section>

      {/* D. VÌ SAO NÊN CHỌN FIRSTWORK? */}
      <section className="relative overflow-hidden rounded-3xl border border-blue-100 bg-[#EFF6FF]">
        {!trustBgError && (
          <img
            src="/src/assets/images/trust_city_shield_bg_1797003804703.jpg"
            alt="Thành phố hiện đại và biểu tượng bảo vệ danh tính trên FirstWork"
            referrerPolicy="no-referrer"
            onError={() => setTrustBgError(true)}
            className="absolute inset-0 w-full h-full object-cover object-right"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#EFF6FF]/98 via-[#EFF6FF]/90 to-[#EFF6FF]/45 lg:to-transparent"
        />

        <div className="relative z-10 p-6 sm:p-10 lg:p-14 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5 space-y-5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 bg-white/95 border border-blue-100 px-3 py-1.5 rounded-lg">
              <Shield className="w-3.5 h-3.5 text-blue-600" />
              <span>Vì sao nên chọn FirstWork?</span>
            </div>

            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 leading-tight text-balance">
              Uy tín tạo nên cơ hội bền vững
            </h2>

            <p className="text-sm sm:text-base text-slate-700 leading-relaxed">
              Mọi hồ sơ nhà tuyển dụng và bài đăng công việc đều được kiểm soát phân tầng trước khi
              hiển thị với ứng viên.
            </p>

            <div>
              <button
                type="button"
                onClick={() => onNavigate('/settings/verification')}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors min-h-[44px]"
              >
                <span>Tìm hiểu thêm</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TrustHighlightCard
              icon={<FileCheck2 className="w-4 h-4 text-blue-600" />}
              title="Minh bạch thông tin"
              caption="Công khai mức lương, địa điểm và đầu việc cụ thể."
            />
            <TrustHighlightCard
              icon={<ShieldCheck className="w-4 h-4 text-emerald-600" />}
              title="Hỗ trợ xác minh danh tính"
              caption="Phân cấp rõ tài khoản cơ bản, cá nhân eKYC và doanh nghiệp."
            />
            <TrustHighlightCard
              icon={<ClipboardCheck className="w-4 h-4 text-blue-600" />}
              title="Kiểm duyệt công việc"
              caption="Tự động chấm điểm rủi ro và tạm ẩn tin bị báo cáo."
            />
            <TrustHighlightCard
              icon={<HeadphonesIcon className="w-4 h-4 text-emerald-600" />}
              title="Hỗ trợ người dùng"
              caption="Cảnh báo dấu hiệu thu phí ngoài luồng và bảo vệ dữ liệu cá nhân."
            />
          </div>
        </div>
      </section>

      {/* E. CÁCH THỨC HOẠT ĐỘNG */}
      <section className="space-y-10 py-2">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <p className="text-xs font-semibold text-blue-600 uppercase tracking-wider">
            Cách thức hoạt động
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Chỉ với 3 bước đơn giản
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8 relative">
          <StepCard
            stepNumber="1"
            icon={<FileCheck2 className="w-6 h-6 text-blue-600" />}
            title="Đăng việc"
            description="Người tuyển dụng xác minh tài khoản, mô tả đầu việc rõ ràng và mức thù lao minh bạch."
          />
          <StepCard
            stepNumber="2"
            icon={<Users className="w-6 h-6 text-blue-600" />}
            title="Nhận ứng tuyển"
            description="Người tìm việc lọc nhu cầu phù hợp, kiểm tra huy hiệu xác thực và gửi ứng tuyển."
          />
          <StepCard
            stepNumber="3"
            icon={<CheckCircle2 className="w-6 h-6 text-blue-600" />}
            title="Hoàn thành"
            description="Hai bên xác nhận kết quả công việc và trao đổi thanh toán theo cơ chế minh bạch của nền tảng."
          />
        </div>
      </section>

      {/* F. CÔNG VIỆC NỔI BẬT */}
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-blue-600 uppercase tracking-wider">
              Việc làm nổi bật
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Những công việc đang được quan tâm
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('/jobs')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-600 hover:text-blue-700 self-start sm:self-auto min-h-[40px]"
          >
            <span>Xem tất cả</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {jobsLoading ? (
          <JobCardSkeletonList count={3} />
        ) : jobsError ? (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-red-900">Không thể tải tin tuyển dụng</h3>
              <p className="text-xs sm:text-sm text-red-700">{jobsError}</p>
            </div>
            <button
              type="button"
              onClick={() => void loadFeaturedJobs()}
              className="px-4 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 min-h-[40px]"
            >
              Thử lại
            </button>
          </div>
        ) : featuredJobs.length === 0 ? (
          <EmptyState
            icon={<Briefcase className="w-6 h-6" />}
            title="Chưa có công việc nào được công khai"
            description="Hệ thống chỉ hiển thị tin tuyển dụng thật đã qua kiểm duyệt rủi ro. Bạn có thể tạo tin đầu tiên hoặc xem hướng dẫn bắt đầu."
            actionLabel="Đăng tin tuyển dụng"
            onAction={() => onNavigate('/employer/jobs/create')}
            secondaryActionLabel="Xem hướng dẫn"
            onSecondaryAction={() => onNavigate('/help')}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {featuredJobs.map((job) => (
              <article
                key={job.jobId}
                className="group bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col justify-between transition-all hover:border-blue-300 hover:shadow-sm"
              >
                <div>
                  <div className="aspect-[16/9] bg-slate-100 border-b border-slate-100 overflow-hidden">
                    <img
                      src={getJobCategoryIllustration(job)}
                      alt={job.jobCategory}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                  </div>
                  <div className="p-5 space-y-3">
                    {((job.employerBadge && job.employerBadge.verificationTier >= 2) ||
                      job.authorTierAtSubmission >= 2) && (
                      <div>
                        <EmployerTrustPill
                          badge={job.employerBadge}
                          authorTier={job.authorTierAtSubmission}
                        />
                      </div>
                    )}
                    <h3 className="text-base font-semibold text-slate-900 line-clamp-2 group-hover:text-blue-600 transition-colors">
                      {job.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 line-clamp-2 leading-relaxed">
                      {job.description}
                    </p>
                  </div>
                </div>

                <div className="px-5 pb-5 pt-3 border-t border-slate-100 space-y-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900 tabular-nums">
                      <TrendingUp className="w-3.5 h-3.5 text-blue-600" />
                      {job.hourlyWageVnd.toLocaleString('vi-VN')}đ/giờ
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 truncate max-w-[160px]">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {job.isRemote ? 'Làm từ xa' : job.workplaceAddress}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      Theo ca / linh hoạt
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate(`/jobs/${job.jobId}`)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-blue-600 bg-blue-50/70 hover:bg-blue-600 hover:text-white rounded-xl transition-colors min-h-[42px]"
                  >
                    <span>Xem chi tiết</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* G. ĐÁNH GIÁ VÀ PHẢN HỒI */}
      <section className="bg-slate-50 border border-slate-200 rounded-3xl p-6 sm:p-8 lg:p-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-5 space-y-2.5">
            <p className="text-xs font-semibold text-blue-600 uppercase tracking-wider">
              Đánh giá từ cộng đồng
            </p>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Phản hồi thực tế từ người dùng FirstWork
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Chúng tôi chỉ hiển thị đánh giá đã xác nhận từ người dùng thật sau khi hoàn thành công
              việc trên hệ thống.
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/help#contact')}
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-blue-600 hover:text-blue-700"
              >
                <span>Gửi phản hồi trải nghiệm</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowDemoReviewSample((v) => !v)}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 underline underline-offset-2"
              >
                {showDemoReviewSample ? 'Ẩn mẫu minh họa' : 'Xem mẫu giao diện (Demo)'}
              </button>
            </div>
          </div>

          <div className="lg:col-span-7">
            {showDemoReviewSample ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-md">
                    Nội dung minh họa trong môi trường thử nghiệm
                  </span>
                  <span className="text-slate-400">Không phải dữ liệu người dùng thật</span>
                </div>
                <p className="text-sm text-slate-700 leading-relaxed">
                  “Thông tin công việc, địa điểm và mức thù lao được hiển thị rõ ràng trước khi ứng
                  tuyển giúp mình yên tâm hơn khi tìm việc bán thời gian.”
                </p>
                <div className="text-xs text-slate-500">
                  <span className="font-semibold text-slate-900">Ứng viên mẫu (Demo)</span> · Sinh viên
                </div>
              </div>
            ) : (
              <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-6 text-center space-y-2">
                <div className="text-sm font-semibold text-slate-800">
                  Chưa có đánh giá công khai từ hệ thống
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  Khi có phản hồi thực tế từ ứng viên và nhà tuyển dụng sau giao dịch, đánh giá sẽ
                  hiển thị tại khu vực này.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* H. BANNER KÊU GỌI HÀNH ĐỘNG */}
      <section className="relative overflow-hidden rounded-3xl bg-blue-700 text-white">
        {!trustBgError && (
          <img
            src="/src/assets/images/trust_city_shield_bg_1797003804703.jpg"
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-35"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-blue-800/92 via-blue-700/88 to-sky-600/85"
        />

        <div className="relative z-10 px-6 py-10 sm:px-10 sm:py-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-start gap-4 max-w-2xl">
            <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6 text-white" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white text-balance">
                FirstWork – Nền tảng việc làm an toàn, đáng tin cậy
              </h2>
              <p className="text-xs sm:text-sm text-blue-100 leading-relaxed">
                Cùng nhau xây dựng một cộng đồng việc làm ngắn hạn minh bạch, xác thực và hiệu quả.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate(user ? '/jobs' : '/register')}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-blue-700 bg-white hover:bg-blue-50 rounded-xl transition-colors min-h-[46px] whitespace-nowrap shrink-0 self-start md:self-auto"
          >
            <span>Bắt đầu ngay</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
}

function CategoryCard({
  title,
  subtitle,
  imageSrc,
  onClick,
}: {
  title: string;
  subtitle: string;
  imageSrc: string;
  onClick: () => void;
}) {
  const [imgErr, setImgErr] = useState(false);

  return (
    <button
      type="button"
      onClick={onClick}
      className="group text-left bg-white border border-slate-200 rounded-2xl overflow-hidden hover:border-blue-300 hover:shadow-sm transition-all flex flex-col justify-between"
    >
      <div className="aspect-[4/3] w-full bg-gradient-to-br from-blue-50 to-slate-100 overflow-hidden">
        {!imgErr ? (
          <img
            src={imageSrc}
            alt={title}
            referrerPolicy="no-referrer"
            onError={() => setImgErr(true)}
            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Briefcase className="w-8 h-8 text-blue-600" />
          </div>
        )}
      </div>

      <div className="p-4 sm:p-5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm sm:text-base font-semibold text-slate-900 group-hover:text-blue-600 transition-colors truncate">
            {title}
          </div>
          <div className="text-xs text-slate-500 mt-0.5 truncate">{subtitle}</div>
        </div>
        <span className="w-8 h-8 rounded-full border border-slate-200 flex items-center justify-center text-slate-500 group-hover:border-blue-600 group-hover:text-blue-600 transition-colors shrink-0">
          <ArrowRight className="w-4 h-4" />
        </span>
      </div>
    </button>
  );
}

function TrustHighlightCard({
  icon,
  title,
  caption,
}: {
  icon: React.ReactNode;
  title: string;
  caption: string;
}) {
  return (
    <div className="bg-white/95 backdrop-blur-sm border border-white rounded-2xl p-4 sm:p-5 shadow-sm space-y-1.5">
      <div className="flex items-center gap-2">
        <span className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
          {icon}
        </span>
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      </div>
      <p className="text-xs text-slate-600 leading-relaxed">{caption}</p>
    </div>
  );
}

function StepCard({
  stepNumber,
  icon,
  title,
  description,
}: {
  stepNumber: string;
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
      <div className="relative w-14 h-14 mx-auto rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center">
        {icon}
        <span className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center tabular-nums">
          {stepNumber}
        </span>
      </div>
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{description}</p>
    </div>
  );
}
