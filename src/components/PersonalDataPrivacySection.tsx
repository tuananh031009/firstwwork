import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { AlertTriangle, CheckCircle2, FileX2, Shield, Trash2 } from 'lucide-react';
import { getApiErrorMessage, safeFetchJson } from '../lib/http.ts';

interface PersonalDataSummary {
  userId: string;
  verificationTier: number;
  overallStatus: string;
  activePublishedJobsCount: number;
  identitySummary: {
    fullName: string;
    documentType: string;
    maskedIdNumber: string;
    dateOfBirthMasked: string;
    nationality: string;
    verificationStatus: string;
  } | null;
  businessSummary: {
    businessName: string;
    entityType: string;
    industryCategory: string;
    contactPhoneMasked: string;
    registrationNumberMasked: string | null;
    publicAddress: string | null;
    internalFullAddress: string | null;
    verificationStatus: string;
  } | null;
  documents: Array<{
    documentId: string;
    documentKind: string;
    purgeStatus: string;
    mimeType: string;
    fileSizeBytes: number;
    createdAt: string | null;
    purgedAt: string | null;
  }>;
}

interface PersonalDataPrivacySectionProps {
  user: User;
  refreshTrigger: number;
  onDataErased: (notice: string) => void;
}

export function PersonalDataPrivacySection({
  user,
  refreshTrigger,
  onDataErased,
}: PersonalDataPrivacySectionProps) {
  const [summary, setSummary] = useState<PersonalDataSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await user.getIdToken();
      const res = await safeFetchJson<PersonalDataSummary>('/api/privacy/personal-data', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok || !res.data) {
        throw new Error(getApiErrorMessage(res, 'Không thể tải tóm tắt dữ liệu cá nhân.'));
      }
      setSummary(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu cá nhân.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, refreshTrigger]);

  const handleEraseAndRevoke = async () => {
    setSubmitError(null);
    if (confirmText.trim() !== 'XAC NHAN XOA DU LIEU') {
      setSubmitError('Vui lòng nhập chính xác: XAC NHAN XOA DU LIEU');
      return;
    }

    setSubmitting(true);
    try {
      const token = await user.getIdToken();
      const res = await safeFetchJson<{
        deletedFilesCount?: number;
        suspendedJobsCount?: number;
        newTier?: number;
      }>('/api/privacy/revoke-and-delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmText: 'XAC NHAN XOA DU LIEU',
          reason: reason.trim().length >= 3 ? reason.trim() : undefined,
        }),
      });
      if (!res.ok) {
        throw new Error(getApiErrorMessage(res, 'Không thể xóa dữ liệu cá nhân.'));
      }

      await user.getIdToken(true);
      setConfirmOpen(false);
      setConfirmText('');
      setReason('');
      await loadSummary();
      onDataErased(
        `Đã xóa ${res.data?.deletedFilesCount ?? 0} tệp ảnh KYC, ẩn dữ liệu định danh, hạ cấp về Cấp ${res.data?.newTier ?? 1} và tạm dừng ${res.data?.suspendedJobsCount ?? 0} tin tuyển dụng đang hiển thị.`,
      );
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Lỗi thực hiện yêu cầu xóa dữ liệu.');
    } finally {
      setSubmitting(false);
    }
  };

  const hasStoredVerificationData = Boolean(
    summary?.identitySummary || summary?.businessSummary || (summary?.documents.length ?? 0) > 0,
  );

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-2.5">
          <Shield className="w-5 h-5 text-slate-700 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Quyền đối với dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Xem tóm tắt dữ liệu định danh đã mask và gửi yêu cầu xóa dữ liệu / thu hồi xác minh bất kỳ lúc nào.
            </p>
          </div>
        </div>

        {hasStoredVerificationData && (
          <button
            type="button"
            onClick={() => {
              setConfirmOpen((v) => !v);
              setSubmitError(null);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg transition-colors min-h-[40px] w-full sm:w-auto shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {confirmOpen ? 'Đóng yêu cầu xóa' : 'Xóa dữ liệu & Thu hồi xác minh'}
          </button>
        )}
      </div>

      {loading && (
        <div className="text-xs text-slate-500">Đang tải bản tóm tắt dữ liệu lưu trữ...</div>
      )}
      {error && (
        <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">
          {error}
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5">
            <div className="font-semibold text-slate-900">Hồ sơ định danh cá nhân (Cấp 2)</div>
            {summary.identitySummary ? (
              <div className="space-y-1 text-slate-600">
                <div>
                  Họ tên: <strong className="text-slate-900">{summary.identitySummary.fullName}</strong>
                </div>
                <div>
                  Giấy tờ:{' '}
                  <span className="font-mono text-slate-900">
                    {summary.identitySummary.documentType} {summary.identitySummary.maskedIdNumber}
                  </span>{' '}
                  · Ngày sinh:{' '}
                  <span className="font-mono text-slate-900">
                    {summary.identitySummary.dateOfBirthMasked}
                  </span>
                </div>
                <div>Trạng thái: {summary.identitySummary.verificationStatus}</div>
              </div>
            ) : (
              <p className="text-slate-500">Chưa lưu dữ liệu định danh cá nhân Cấp 2.</p>
            )}
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5">
            <div className="font-semibold text-slate-900">
              Hồ sơ doanh nghiệp & Tệp riêng tư ({summary.documents.length} tệp)
            </div>
            {summary.businessSummary ? (
              <div className="space-y-1 text-slate-600">
                <div>
                  Đơn vị: <strong className="text-slate-900">{summary.businessSummary.businessName}</strong>
                </div>
                <div>
                  Địa chỉ nội bộ:{' '}
                  <span className="text-slate-800">
                    {summary.businessSummary.internalFullAddress ?? '—'}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-slate-500">Chưa lưu dữ liệu doanh nghiệp Cấp 3.</p>
            )}
            {summary.documents.length > 0 && (
              <div className="pt-1 flex flex-wrap gap-1.5">
                {summary.documents.map((docItem) => (
                  <span
                    key={docItem.documentId}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-white border border-slate-200 rounded font-mono text-[11px] text-slate-700"
                  >
                    {docItem.purgeStatus === 'PURGED' ? (
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <FileX2 className="w-3 h-3 text-amber-600" />
                    )}
                    {docItem.documentKind}: {docItem.purgeStatus}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {confirmOpen && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-3">
          <div className="flex items-start gap-2.5 text-red-900">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <div className="font-semibold text-sm">
                Cảnh báo: Hành động này sẽ thu hồi quyền đăng việc của bạn
              </div>
              <ul className="list-disc pl-4 space-y-1 text-red-800">
                <li>
                  Toàn bộ ảnh giấy tờ trên Storage sẽ bị xóa vĩnh viễn và thông tin định danh/doanh nghiệp sẽ được xóa khỏi hồ sơ xác minh.
                </li>
                <li>
                  Tài khoản sẽ bị hạ về Cấp {summary && summary.verificationTier >= 1 ? 1 : 0} (không thể đăng tin tuyển dụng công khai cho đến khi xác minh lại).
                </li>
                <li>
                  Hiện bạn đang có{' '}
                  <strong className="tabular-nums">
                    {summary?.activePublishedJobsCount ?? 0}
                  </strong>{' '}
                  tin tuyển dụng đang hiển thị (<span className="font-mono">PUBLISHED</span>) — tất cả sẽ tự động tạm dừng (<span className="font-mono">SUSPENDED</span>).
                </li>
              </ul>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-xs font-medium text-red-900">
                Nhập chính xác <span className="font-mono">XAC NHAN XOA DU LIEU</span>
              </span>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="XAC NHAN XOA DU LIEU"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-red-300 rounded-lg min-h-[42px]"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-xs font-medium text-red-900">Lý do (tùy chọn)</span>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ví dụ: Ngừng tuyển dụng trên nền tảng"
                className="w-full px-3 py-2 text-xs bg-white border border-red-300 rounded-lg min-h-[42px]"
              />
            </label>
          </div>

          {submitError && (
            <div className="text-xs text-red-900 font-medium">{submitError}</div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg min-h-[42px]"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              disabled={submitting || confirmText.trim() !== 'XAC NHAN XOA DU LIEU'}
              onClick={() => void handleEraseAndRevoke()}
              className="px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-40 rounded-lg min-h-[42px]"
            >
              {submitting ? 'Đang xóa dữ liệu...' : 'Xác nhận xóa dữ liệu & thu hồi quyền'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
