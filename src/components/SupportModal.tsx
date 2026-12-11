import { useState } from 'react';
import { Check, Copy, Mail, X } from 'lucide-react';

interface SupportModalProps {
  open: boolean;
  onClose: () => void;
  userId?: string | null;
  requestId?: string | null;
}

export function SupportModal({ open, onClose, userId, requestId }: SupportModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const referenceText = `UID: ${userId ?? 'Chưa đăng nhập'}${requestId ? ` | Mã yêu cầu: ${requestId}` : ''}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(referenceText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="support-modal-title"
    >
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl border border-slate-200 p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 id="support-modal-title" className="text-lg font-semibold text-slate-900">
              Hỗ trợ xác minh tài khoản
            </h3>
            <p className="text-sm text-slate-500">
              Đội ngũ FirstWork hỗ trợ xử lý thủ công trong vòng 12–24 giờ làm việc.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại hỗ trợ"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-4">
          <p className="font-medium text-slate-900">Mẹo giúp hồ sơ được duyệt nhanh hơn:</p>
          <ul className="space-y-1.5 list-disc pl-5">
            <li>Chụp giấy tờ ở nơi đủ ánh sáng, không bị lóa đèn hoặc che góc.</li>
            <li>Ảnh chân dung rõ khuôn mặt, không đeo kính râm hoặc khẩu trang.</li>
            <li>Tên hiển thị và thông tin cá nhân khớp với giấy tờ tùy thân.</li>
          </ul>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-500">Mã tham chiếu của bạn</div>
          <div className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5">
            <span className="text-xs font-mono text-slate-700 truncate">{referenceText}</span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Đã sao chép' : 'Sao chép'}
            </button>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors min-h-[44px]"
          >
            Đóng
          </button>
          <a
            href={`mailto:support@firstwork.vn?subject=${encodeURIComponent('Hỗ trợ xác minh FirstWork')}&body=${encodeURIComponent(`Mã tham chiếu: ${referenceText}\n\nNội dung cần hỗ trợ:\n`)}`}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors min-h-[44px]"
          >
            <Mail className="w-4 h-4" />
            Gửi email hỗ trợ
          </a>
        </div>
      </div>
    </div>
  );
}
