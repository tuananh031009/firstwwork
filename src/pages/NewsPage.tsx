import { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Shield, ShieldAlert, ShieldCheck } from 'lucide-react';

interface NewsPageProps {
  onNavigate: (path: string) => void;
}

interface GuideArticle {
  id: string;
  category: 'AN_TOAN' | 'XAC_MINH' | 'CHINH_SAC';
  categoryLabel: string;
  title: string;
  summary: string;
  body: string[];
  actionLabel: string;
  actionRoute: string;
}

const ARTICLES: GuideArticle[] = [
  {
    id: 'tiered-kyc-guide',
    category: 'XAC_MINH',
    categoryLabel: 'Xác minh danh tính',
    title: 'Hệ thống xác minh 3 cấp độ trên FirstWork hoạt động như thế nào?',
    summary:
      'Tìm hiểu sự khác biệt giữa tài khoản cơ bản (Cấp 1), cá nhân đã xác minh (Cấp 2) và doanh nghiệp/cửa hàng thực tế (Cấp 3).',
    body: [
      'FirstWork phân tách rõ quyền hạn đăng tin tuyển dụng theo cấp độ xác thực nhằm giảm thiểu rủi ro tin giả và lừa đảo sinh viên.',
      'Ở Cấp 0 và Cấp 1 (Email + OTP số điện thoại), người dùng chỉ được tạo và lưu bản nháp công việc, không thể công khai tin.',
      'Khi hoàn tất định danh cá nhân (Cấp 2), tài khoản có thể đăng tối đa 3 tin rủi ro thấp mỗi tháng. Doanh nghiệp và cửa hàng đạt Cấp 3 được mở rộng đăng tuyển đúng với ngành nghề kinh doanh đã kiểm duyệt.',
    ],
    actionLabel: 'Mở Trung tâm xác minh',
    actionRoute: '/settings/verification',
  },
  {
    id: 'anti-scam-checklist',
    category: 'AN_TOAN',
    categoryLabel: 'An toàn tìm việc',
    title: '5 dấu hiệu cần cảnh giác khi tìm việc làm thêm bán thời gian',
    summary:
      'Không chuyển khoản đặt cọc, luôn kiểm tra huy hiệu xác thực và sử dụng nút báo cáo vi phạm ngay trên trang chi tiết công việc.',
    body: [
      'Tuyệt đối không đóng tiền cọc đồng phục, phí giữ chỗ, hay chuyển khoản nhận nhiệm vụ qua tài khoản cá nhân bên ngoài nền tảng.',
      'Ưu tiên các tin tuyển dụng có huy hiệu "Cá nhân đã xác minh - Cấp 2" hoặc "Đã xác minh Doanh nghiệp - Cấp 3" kèm địa điểm rõ ràng.',
      'Nếu phát hiện dấu hiệu thu phí bất thường hoặc nội dung mập mờ, hãy bấm "Báo cáo tin đăng". Tin nhận đủ báo cáo từ cộng đồng sẽ được hệ thống tự động tạm ẩn để kiểm tra.',
    ],
    actionLabel: 'Khám phá việc làm an toàn',
    actionRoute: '/jobs',
  },
  {
    id: 'decree-13-privacy',
    category: 'CHINH_SAC',
    categoryLabel: 'Chính sách dữ liệu',
    title: 'Quyền kiểm soát dữ liệu cá nhân và tự động xóa ảnh giấy tờ gốc',
    summary:
      'Ảnh CCCD và giấy tờ doanh nghiệp chỉ được xem qua liên kết bảo mật tạm thời và bị xóa vĩnh viễn sau khi hoàn tất kiểm duyệt.',
    body: [
      'Tài liệu định danh gửi lên FirstWork được lưu trong vùng lưu trữ riêng tư tách biệt, không thể truy cập công khai.',
      'Kiểm duyệt viên chỉ xem tài liệu thông qua Signed URL có thời hạn 5 phút và mọi lượt truy cập đều được ghi lại trong nhật ký kiểm toán (Audit Logs).',
      'Ngay sau khi hồ sơ được phê duyệt hoặc từ chối, ảnh giấy tờ gốc được kích hoạt xóa khỏi bộ nhớ. Bạn cũng có thể gửi yêu cầu thu hồi xác minh tại mục Quyền riêng tư.',
    ],
    actionLabel: 'Quản lý quyền riêng tư',
    actionRoute: '/settings/privacy',
  },
];

export function NewsPage({ onNavigate }: NewsPageProps) {
  const [filter, setFilter] = useState<'ALL' | 'AN_TOAN' | 'XAC_MINH' | 'CHINH_SAC'>('ALL');
  const [selectedId, setSelectedId] = useState<string>(ARTICLES[0].id);

  const visibleArticles = useMemo(
    () => (filter === 'ALL' ? ARTICLES : ARTICLES.filter((a) => a.category === filter)),
    [filter],
  );

  const activeArticle =
    ARTICLES.find((a) => a.id === selectedId) ?? visibleArticles[0] ?? ARTICLES[0];

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-blue-600 uppercase tracking-wider">
            Tin tức &amp; Cẩm nang FirstWork
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Thông tin an toàn &amp; Hướng dẫn nền tảng
          </h1>
          <p className="text-sm text-slate-600">
            Cập nhật quy trình xác minh danh tính, phòng tránh rủi ro tìm việc và chính sách dữ liệu.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
          {[
            { id: 'ALL' as const, label: 'Tất cả' },
            { id: 'AN_TOAN' as const, label: 'An toàn' },
            { id: 'XAC_MINH' as const, label: 'Xác minh' },
            { id: 'CHINH_SAC' as const, label: 'Chính sách' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Article List */}
        <div className="lg:col-span-5 space-y-3">
          {visibleArticles.map((article) => {
            const selected = article.id === activeArticle.id;
            return (
              <button
                key={article.id}
                type="button"
                onClick={() => setSelectedId(article.id)}
                className={`w-full text-left p-5 rounded-2xl border transition-all space-y-2 ${
                  selected
                    ? 'bg-blue-50/60 border-blue-300 shadow-sm'
                    : 'bg-white border-slate-200 hover:border-blue-200'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
                  {article.category === 'AN_TOAN' ? (
                    <ShieldAlert className="w-3.5 h-3.5" />
                  ) : article.category === 'XAC_MINH' ? (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  ) : (
                    <Shield className="w-3.5 h-3.5" />
                  )}
                  <span>{article.categoryLabel}</span>
                </div>
                <h2 className="text-base font-semibold text-slate-900">{article.title}</h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {article.summary}
                </p>
              </button>
            );
          })}
        </div>

        {/* Selected Article Reader */}
        <article className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-600">
            <BookOpen className="w-4 h-4" />
            <span>{activeArticle.categoryLabel}</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 leading-snug">
            {activeArticle.title}
          </h2>
          <div className="space-y-4 text-sm sm:text-base text-slate-700 leading-relaxed pt-2 border-t border-slate-100">
            {activeArticle.body.map((para, idx) => (
              <p key={idx}>{para}</p>
            ))}
          </div>

          <div className="pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => onNavigate(activeArticle.actionRoute)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors min-h-[44px]"
            >
              <span>{activeArticle.actionLabel}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </article>
      </div>
    </div>
  );
}
