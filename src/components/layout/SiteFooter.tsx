import { ShieldCheck } from 'lucide-react';

interface SiteFooterProps {
  onNavigate: (path: string) => void;
}

export function SiteFooter({ onNavigate }: SiteFooterProps) {
  return (
    <footer className="bg-white border-t border-slate-200 mt-12">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-10 sm:py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 pb-8 border-b border-slate-100">
          {/* Brand Summary */}
          <div className="lg:col-span-4 space-y-3">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="flex items-center gap-2 text-lg font-bold tracking-tight text-slate-900"
            >
              <span className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center">
                <ShieldCheck className="w-4.5 h-4.5" />
              </span>
              <span>FirstWork</span>
            </button>
            <p className="text-sm font-medium text-slate-800">Công việc nhỏ. Cơ hội lớn.</p>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed max-w-sm">
              Nền tảng kết nối người tìm việc và nhà tuyển dụng minh bạch, hỗ trợ xác minh danh tính
              phân tầng và kiểm duyệt rủi ro bài đăng.
            </p>
          </div>

          {/* About */}
          <div className="lg:col-span-2 space-y-3">
            <div className="text-xs font-semibold text-slate-900 uppercase tracking-wider">
              Về chúng tôi
            </div>
            <ul className="space-y-2 text-sm text-slate-600">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Trang chủ
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/news')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Tin tức &amp; An toàn
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/settings/verification')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Xác minh tài khoản
                </button>
              </li>
            </ul>
          </div>

          {/* For Job Seekers */}
          <div className="lg:col-span-2 space-y-3">
            <div className="text-xs font-semibold text-slate-900 uppercase tracking-wider">
              Người tìm việc
            </div>
            <ul className="space-y-2 text-sm text-slate-600">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/jobs')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Khám phá việc làm
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/applications')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Quản lý ứng tuyển
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/saved')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Việc làm đã lưu
                </button>
              </li>
            </ul>
          </div>

          {/* For Employers */}
          <div className="lg:col-span-2 space-y-3">
            <div className="text-xs font-semibold text-slate-900 uppercase tracking-wider">
              Nhà tuyển dụng
            </div>
            <ul className="space-y-2 text-sm text-slate-600">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/employer/jobs/create')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Đăng tin tuyển dụng
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/employer/jobs')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Quản lý công việc
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/settings/verification/business')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Xác minh doanh nghiệp
                </button>
              </li>
            </ul>
          </div>

          {/* Support & Legal */}
          <div className="lg:col-span-2 space-y-3">
            <div className="text-xs font-semibold text-slate-900 uppercase tracking-wider">
              Hỗ trợ &amp; Chính sách
            </div>
            <ul className="space-y-2 text-sm text-slate-600">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/help')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Trung tâm trợ giúp
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/settings/privacy')}
                  className="hover:text-blue-600 transition-colors"
                >
                  Chính sách bảo mật
                </button>
              </li>
              <li>
                <a
                  href="mailto:support@firstwork.vn"
                  className="hover:text-blue-600 transition-colors"
                >
                  support@firstwork.vn
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-slate-500">
          <p>© 2026 FirstWork. Nền tảng việc làm minh bạch và an toàn.</p>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => onNavigate('/help')}
              className="hover:text-slate-900 transition-colors"
            >
              Điều khoản sử dụng
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onNavigate('/settings/privacy')}
              className="hover:text-slate-900 transition-colors"
            >
              Quyền riêng tư (NĐ 13)
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
