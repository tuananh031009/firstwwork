import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import {
  ArrowRight,
  ChevronDown,
  HelpCircle,
  Mail,
  Send,
  ShieldCheck,
} from 'lucide-react';

interface HelpCenterPageProps {
  onNavigate: (path: string) => void;
}

const GUIDE_IMAGES = {
  seeker: [
    {
      step: 'Bước 01',
      title: 'Tìm kiếm & lọc công việc',
      caption: 'Lọc theo ngành nghề, mức thù lao theo giờ và hình thức Online/Offline.',
      src: '/src/assets/images/guide_find_step1_browse_1796980231978.jpg',
      route: '/jobs',
      action: 'Mở trang Việc làm',
    },
    {
      step: 'Bước 02',
      title: 'Kiểm tra huy hiệu xác thực',
      caption: 'Xem tài khoản nhà tuyển dụng đã xác minh Cấp 2 hay Cấp 3 trước khi ứng tuyển.',
      src: '/src/assets/images/guide_find_step2_verify_badge_1796980232130.jpg',
      route: '/jobs',
      action: 'Xem danh sách việc',
    },
    {
      step: 'Bước 03',
      title: 'Ứng tuyển & báo cáo an toàn',
      caption: 'Lưu việc, xác nhận ứng tuyển hoặc báo cáo ngay nếu phát hiện dấu hiệu thu phí.',
      src: '/src/assets/images/guide_find_step3_apply_safe_1796980232676.jpg',
      route: '/applications',
      action: 'Quản lý ứng tuyển',
    },
  ],
  employer: [
    {
      step: 'Bước 01',
      title: 'Xác minh tài khoản Cấp 1 – 3',
      caption: 'Xác thực Email/OTP (Cấp 1), eKYC cá nhân (Cấp 2) hoặc Doanh nghiệp (Cấp 3).',
      src: '/src/assets/images/guide_post_step1_verify_tier_1796980231481.jpg',
      route: '/settings/verification',
      action: 'Tới Trung tâm xác minh',
    },
    {
      step: 'Bước 02',
      title: 'Điền thông tin công việc',
      caption: 'Mô tả đầu việc cụ thể, địa điểm và thù lao; có thể lưu bản nháp bất cứ lúc nào.',
      src: '/src/assets/images/guide_post_step2_create_draft_1796980231739.jpg',
      route: '/employer/jobs/create',
      action: 'Tạo tin tuyển dụng',
    },
    {
      step: 'Bước 03',
      title: 'Kiểm duyệt rủi ro & Công khai',
      caption: 'Risk Engine chấm điểm 0–100 để duyệt hiển thị ngay hoặc chuyển kiểm duyệt viên.',
      src: '/src/assets/images/guide_post_step3_risk_publish_1796980233707.jpg',
      route: '/employer/jobs',
      action: 'Quản lý tin đăng',
    },
  ],
};

const FAQ_ITEMS = [
  {
    q: 'Tại sao tài khoản mới chỉ lưu được bản nháp mà chưa thể công khai tin tuyển dụng?',
    a: 'Để bảo vệ người tìm việc khỏi tin ảo, FirstWork yêu cầu nhà tuyển dụng hoàn tất tối thiểu Cấp 1 (Email + OTP SĐT) để lưu bản nháp và Cấp 2 (Định danh cá nhân) trước khi gửi công khai các tin rủi ro thấp (tối đa 3 tin/tháng).',
  },
  {
    q: 'Mất bao lâu để hồ sơ xác minh Cấp 2 hoặc Cấp 3 được duyệt?',
    a: 'Hồ sơ kiểm duyệt thủ công thường được xử lý trong vòng 12–24 giờ làm việc. Nếu thiếu hoặc mờ ảnh, trạng thái sẽ chuyển sang "Cần bổ sung hồ sơ" kèm hướng dẫn cụ thể.',
  },
  {
    q: 'Ảnh CCCD và giấy phép kinh doanh của tôi được bảo mật như thế nào?',
    a: 'Toàn bộ tệp được lưu ở vùng riêng tư không thể truy cập trực tiếp. Quản trị viên chỉ xem qua liên kết Signed URL hết hạn sau 5 phút và ảnh gốc sẽ bị xóa ngay sau khi hoàn tất duyệt hoặc từ chối.',
  },
  {
    q: 'Tôi thấy một tin tuyển dụng yêu cầu đóng tiền cọc trước, phải làm gì?',
    a: 'Tuyệt đối không chuyển khoản đặt cọc. Hãy bấm nút "Báo cáo tin đăng" ngay tại trang chi tiết công việc; hệ thống sẽ tự động tạm ẩn tin khi đạt ngưỡng báo cáo để kiểm duyệt viên xử lý.',
  },
];

const ContactSchema = z.object({
  name: z.string().trim().min(2, 'Vui lòng nhập họ tên tối thiểu 2 ký tự.'),
  email: z.string().trim().email('Email liên hệ chưa đúng định dạng.'),
  topic: z.string().trim().min(2, 'Vui lòng chọn chủ đề.'),
  message: z.string().trim().min(10, 'Nội dung cần tối thiểu 10 ký tự.'),
});

export function HelpCenterPage({ onNavigate }: HelpCenterPageProps) {
  const [guideTab, setGuideTab] = useState<'seeker' | 'employer'>('seeker');
  const [openFaq, setOpenFaq] = useState<number>(0);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState('Hỗ trợ xác minh tài khoản');
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);

  const handleSupportSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormNotice(null);

    const parsed = ContactSchema.safeParse({ name, email, topic, message });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Vui lòng kiểm tra lại thông tin.');
      return;
    }

    setFormNotice(
      `Thông tin đã hợp lệ (${parsed.data.topic}). Để được hỗ trợ trực tiếp khi chưa cấu hình cổng Ticket tự động, vui lòng gửi kèm nội dung tới support@firstwork.vn.`,
    );
  };

  return (
    <div className="space-y-12 pb-6">
      {/* Header */}
      <section className="bg-gradient-to-br from-[#EFF6FF] to-white border border-blue-100 rounded-3xl p-6 sm:p-10 space-y-3">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 bg-white border border-blue-100 px-3 py-1 rounded-lg">
          <HelpCircle className="w-4 h-4" />
          <span>Trung tâm Trợ giúp FirstWork</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Hướng dẫn sử dụng &amp; Câu hỏi thường gặp
        </h1>
        <p className="text-sm sm:text-base text-slate-600 max-w-2xl">
          Xem hướng dẫn trực quan từng bước cho người tìm việc và nhà tuyển dụng, kiểm tra điều
          khoản sử dụng hoặc liên hệ đội ngũ hỗ trợ.
        </p>
      </section>

      {/* Visual Step-by-step Guide (Reusing the 6 illustrated guide cards) */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Hướng dẫn từng bước bằng hình ảnh</h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Chọn quy trình bạn muốn xem hướng dẫn thao tác trên hệ thống.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
            <button
              type="button"
              onClick={() => setGuideTab('seeker')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                guideTab === 'seeker'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Dành cho Người tìm việc
            </button>
            <button
              type="button"
              onClick={() => setGuideTab('employer')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                guideTab === 'employer'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Dành cho Nhà tuyển dụng
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {GUIDE_IMAGES[guideTab].map((item) => (
            <div
              key={item.title}
              className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className="aspect-[4/3] bg-slate-100 border-b border-slate-200 overflow-hidden">
                  <img
                    src={item.src}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-5 space-y-1.5">
                  <div className="text-xs font-mono font-semibold text-blue-600">{item.step}</div>
                  <h3 className="text-base font-semibold text-slate-900">{item.title}</h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {item.caption}
                  </p>
                </div>
              </div>
              <div className="px-5 pb-5">
                <button
                  type="button"
                  onClick={() => onNavigate(item.route)}
                  className="w-full inline-flex items-center justify-between px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-50 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 rounded-xl min-h-[40px]"
                >
                  <span>{item.action}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ + Contact */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* FAQ */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Câu hỏi thường gặp</h2>
          <div className="divide-y divide-slate-100">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={idx} className="py-3 first:pt-1 last:pb-1">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    className="w-full flex items-center justify-between gap-3 text-left py-2"
                  >
                    <span className="text-sm font-semibold text-slate-900">{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed pt-1 pb-2">
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <div id="terms" className="pt-4 border-t border-slate-100 space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Nguyên tắc sử dụng nền tảng</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Người dùng cam kết cung cấp thông tin trung thực, không đăng tin thu phí ứng viên trái
              phép và tuân thủ các quy định bảo vệ dữ liệu cá nhân hiện hành.
            </p>
          </div>
        </div>

        {/* Contact Support Form */}
        <div
          id="contact"
          className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900">Liên hệ hỗ trợ</h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Gặp vấn đề khi xác minh hoặc cần báo cáo khẩn cấp? Kiểm tra mẫu gửi hỗ trợ bên dưới.
            </p>
          </div>

          {formError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {formError}
            </div>
          )}

          {formNotice && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 space-y-2">
              <p>{formNotice}</p>
              <a
                href={`mailto:support@firstwork.vn?subject=${encodeURIComponent(
                  topic,
                )}&body=${encodeURIComponent(`${name} (${email}):\n${message}`)}`}
                className="inline-flex items-center gap-1.5 font-semibold underline"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Mở ứng dụng Email để gửi ngay</span>
              </a>
            </div>
          )}

          <form onSubmit={handleSupportSubmit} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Họ và tên</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nguyễn Văn A"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email liên hệ</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@example.com"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Chủ đề</label>
              <select
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[42px]"
              >
                <option value="Hỗ trợ xác minh tài khoản">Hỗ trợ xác minh tài khoản</option>
                <option value="Báo cáo tin tuyển dụng vi phạm">Báo cáo tin tuyển dụng vi phạm</option>
                <option value="Góp ý trải nghiệm sản phẩm">Góp ý trải nghiệm sản phẩm</option>
                <option value="Khác">Khác</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nội dung</label>
              <textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Mô tả chi tiết vấn đề bạn đang gặp..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors min-h-[44px]"
            >
              <Send className="w-4 h-4" />
              <span>Kiểm tra &amp; Tạo thư hỗ trợ</span>
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
