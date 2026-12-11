import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  FileImage,
  Lock,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  compressKycImage,
  getKycProvider,
  maskDateOfBirth,
  maskIdNumber,
  validateKycImageFile,
  type KycSubmitIdentityResult,
} from '../services/kyc/index.ts';
import { getApiErrorMessage, safeFetchJson } from '../lib/http.ts';
import type { IdentityDocumentType } from '../types/verification.ts';

interface Tier2KycWizardProps {
  user: User;
  defaultFullName?: string;
  onSuccess: (result: KycSubmitIdentityResult) => void;
  onCancel: () => void;
}

interface ImageSlotState {
  file: File | null;
  previewUrl: string | null;
  error: string | null;
  compressionNote: string | null;
}

const EMPTY_SLOT: ImageSlotState = {
  file: null,
  previewUrl: null,
  error: null,
  compressionNote: null,
};

export function Tier2KycWizard({
  user,
  defaultFullName = '',
  onSuccess,
  onCancel,
}: Tier2KycWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Identity details (raw values held strictly in local memory and wiped upon submit)
  const [fullName, setFullName] = useState(defaultFullName);
  const [documentType, setDocumentType] = useState<IdentityDocumentType>('CCCD');
  const [rawIdNumber, setRawIdNumber] = useState('');
  const [rawDateOfBirth, setRawDateOfBirth] = useState('');
  const [nationality, setNationality] = useState('Việt Nam');

  // Step 2 & 3: Image files & temporary object URLs
  const [frontSlot, setFrontSlot] = useState<ImageSlotState>(EMPTY_SLOT);
  const [backSlot, setBackSlot] = useState<ImageSlotState>(EMPTY_SLOT);
  const [selfieSlot, setSelfieSlot] = useState<ImageSlotState>(EMPTY_SLOT);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const objectUrlsRef = useRef<Set<string>>(new Set());

  const revokeUrl = (url: string | null) => {
    if (url) {
      URL.revokeObjectURL(url);
      objectUrlsRef.current.delete(url);
    }
  };

  const clearSensitiveMemory = () => {
    for (const url of objectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    objectUrlsRef.current.clear();
    setFrontSlot(EMPTY_SLOT);
    setBackSlot(EMPTY_SLOT);
    setSelfieSlot(EMPTY_SLOT);
    setRawIdNumber('');
    setRawDateOfBirth('');
  };

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  const maskedIdPreview = useMemo(() => {
    try {
      return rawIdNumber.trim().length >= 6 ? maskIdNumber(rawIdNumber) : null;
    } catch {
      return null;
    }
  }, [rawIdNumber]);

  const maskedDobPreview = useMemo(() => {
    try {
      return rawDateOfBirth.trim().length >= 8 ? maskDateOfBirth(rawDateOfBirth) : null;
    } catch {
      return null;
    }
  }, [rawDateOfBirth]);

  const step1Error = useMemo(() => {
    if (fullName.trim().length < 2) return 'Vui lòng nhập họ và tên đầy đủ theo giấy tờ.';
    if (!maskedIdPreview) return 'Số giấy tờ cần gồm 6–20 ký tự chữ hoặc số.';
    if (!maskedDobPreview) return 'Ngày sinh theo định dạng DD/MM/YYYY (ví dụ 15/05/1998).';
    if (nationality.trim().length < 2) return 'Vui lòng nhập quốc tịch.';
    return null;
  }, [fullName, maskedIdPreview, maskedDobPreview, nationality]);

  const handleSelectImage = async (
    setter: React.Dispatch<React.SetStateAction<ImageSlotState>>,
    current: ImageSlotState,
    rawFile: File | null,
  ) => {
    revokeUrl(current.previewUrl);
    if (!rawFile) {
      setter(EMPTY_SLOT);
      return;
    }

    const compressed = await compressKycImage(rawFile);
    const validationError = validateKycImageFile(compressed.file);
    if (validationError) {
      setter({ file: null, previewUrl: null, error: validationError, compressionNote: null });
      return;
    }

    const previewUrl = URL.createObjectURL(compressed.file);
    objectUrlsRef.current.add(previewUrl);
    const compressionNote = compressed.wasCompressed
      ? `Đã tối ưu ảnh: ${(compressed.originalBytes / 1024).toFixed(0)} KB -> ${(compressed.compressedBytes / 1024).toFixed(0)} KB`
      : `Dung lượng: ${(compressed.compressedBytes / 1024).toFixed(0)} KB`;

    setter({ file: compressed.file, previewUrl, error: null, compressionNote });
  };

  const handleSubmit = async () => {
    if (step1Error || !frontSlot.file || !backSlot.file || !selfieSlot.file) {
      setSubmitError('Vui lòng hoàn thiện đầy đủ thông tin và 3 ảnh xác minh.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const idToken = await user.getIdToken();

      // 1. Prepare active KYC request on Server and stamp activeKycRequestId claim
      const prepareRes = await safeFetchJson<{ requestId?: string }>(
        '/api/verification/tier2/prepare',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
        },
      );
      if (!prepareRes.ok || !prepareRes.data?.requestId) {
        throw new Error(
          getApiErrorMessage(prepareRes, 'Không thể khởi tạo phiên tải lên hồ sơ.'),
        );
      }

      // 2. Refresh token so Storage Rules recognize activeKycRequestId
      const refreshedToken = await user.getIdToken(true);

      // 3. Submit via IKycProvider adapter (ManualReviewKycProvider)
      const provider = getKycProvider('MANUAL_CONTROLLED');
      const result = await provider.submitIdentity({
        userId: user.uid,
        requestId: prepareRes.data.requestId,
        fullName: fullName.trim(),
        rawIdNumber: rawIdNumber.trim(),
        rawDateOfBirth: rawDateOfBirth.trim(),
        documentType,
        nationality: nationality.trim(),
        frontImage: frontSlot.file,
        backImage: backSlot.file,
        selfieImage: selfieSlot.file,
        idToken: refreshedToken,
      });

      // 4. Immediately purge raw files, object URLs, and raw ID/DOB from browser memory
      clearSensitiveMemory();
      onSuccess(result);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Gửi hồ sơ xác minh thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  const renderImageUploadBox = (
    title: string,
    hint: string,
    slot: ImageSlotState,
    setter: React.Dispatch<React.SetStateAction<ImageSlotState>>,
    captureMode?: 'user' | 'environment',
  ) => (
    <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-white">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
          <p className="text-xs text-slate-500 mt-0.5">{hint}</p>
        </div>
        {slot.previewUrl && (
          <button
            type="button"
            onClick={() => void handleSelectImage(setter, slot, null)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-red-600 bg-slate-100 rounded-lg transition-colors min-h-[36px] shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Xóa
          </button>
        )}
      </div>

      {slot.previewUrl ? (
        <div className="space-y-1.5">
          <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-50 aspect-[16/10] flex items-center justify-center">
            <img
              src={slot.previewUrl}
              alt={title}
              className="w-full h-full object-contain"
            />
          </div>
          {slot.compressionNote && (
            <p className="text-[11px] font-mono text-emerald-700 tabular-nums">
              {slot.compressionNote}
            </p>
          )}
        </div>
      ) : (
        <label className="flex flex-col items-center justify-center gap-2 border border-dashed border-slate-300 rounded-lg p-5 sm:p-6 cursor-pointer hover:bg-slate-50 transition-colors min-h-[136px] text-center">
          {captureMode === 'user' ? (
            <Camera className="w-6 h-6 text-slate-400" />
          ) : (
            <FileImage className="w-6 h-6 text-slate-400" />
          )}
          <span className="text-sm font-medium text-slate-700">
            {captureMode === 'user' ? 'Chụp hoặc chọn ảnh chân dung' : 'Chụp hoặc chọn ảnh từ thiết bị'}
          </span>
          <span className="text-xs text-slate-500">
            JPG, PNG, WEBP · Tự động nén nhẹ trước khi tải lên
          </span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture={captureMode}
            className="sr-only"
            onChange={(e) => void handleSelectImage(setter, slot, e.target.files?.[0] ?? null)}
          />
        </label>
      )}

      {slot.error && <p className="text-xs text-red-600">{slot.error}</p>}
    </div>
  );

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">
            Xác minh danh tính cá nhân (Cấp 2)
          </h3>
          <p className="text-sm text-slate-500">
            Bước {step}/3 · Chế độ kiểm duyệt thủ công có kiểm soát
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            clearSensitiveMemory();
            onCancel();
          }}
          className="text-sm font-medium text-slate-600 hover:text-slate-900 self-start sm:self-auto py-1.5"
        >
          Thu gọn
        </button>
      </div>

      {/* 3-Step Indicator */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { num: 1, label: '1. Thông tin' },
          { num: 2, label: '2. Giấy tờ' },
          { num: 3, label: '3. Chân dung' },
        ].map((item) => {
          const isCurrent = step === item.num;
          const isDone = step > item.num;
          return (
            <button
              key={item.num}
              type="button"
              disabled={item.num > step}
              onClick={() => {
                if (item.num < step) setStep(item.num as 1 | 2 | 3);
              }}
              className={`py-2.5 px-3 rounded-lg text-xs font-medium text-left transition-colors border min-h-[44px] ${
                isCurrent
                  ? 'bg-slate-900 text-white border-slate-900'
                  : isDone
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-50 text-slate-400 border-slate-200'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Step 1: Information */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5 block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">
                Họ và tên đầy đủ (theo giấy tờ)
              </span>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nguyễn Văn An"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 min-h-[44px]"
              />
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-700">Loại giấy tờ tùy thân</span>
              <select
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value as IdentityDocumentType)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 min-h-[44px]"
              >
                <option value="CCCD">Căn cước công dân (CCCD)</option>
                <option value="PASSPORT">Hộ chiếu (Passport)</option>
                <option value="CMND">Chứng minh nhân dân (CMND)</option>
              </select>
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-700">Quốc tịch</span>
              <input
                type="text"
                value={nationality}
                onChange={(e) => setNationality(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 min-h-[44px]"
              />
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-700">Số giấy tờ</span>
              <input
                type="text"
                inputMode="numeric"
                value={rawIdNumber}
                onChange={(e) => setRawIdNumber(e.target.value)}
                placeholder="Ví dụ: 079098001892"
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 min-h-[44px]"
              />
              {maskedIdPreview && (
                <span className="text-xs text-slate-500 block">
                  Lưu trữ an toàn dưới dạng: <strong className="font-mono">{maskedIdPreview}</strong>
                </span>
              )}
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-700">Ngày sinh (DD/MM/YYYY)</span>
              <input
                type="text"
                value={rawDateOfBirth}
                onChange={(e) => setRawDateOfBirth(e.target.value)}
                placeholder="15/05/1998"
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 min-h-[44px]"
              />
              {maskedDobPreview && (
                <span className="text-xs text-slate-500 block">
                  Lưu trữ an toàn dưới dạng:{' '}
                  <strong className="font-mono">{maskedDobPreview}</strong>
                </span>
              )}
            </label>
          </div>

          <div className="flex items-start gap-2.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
            <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <span>
              Theo Nghị định 13/2023/NĐ-CP, hệ thống chỉ lưu bản đã che (mask) của số giấy tờ và
              ngày sinh, không lưu số đầy đủ hay dữ liệu sinh trắc học thô.
            </span>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={Boolean(step1Error)}
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg transition-colors min-h-[44px]"
            >
              Tiếp tục: Tải ảnh giấy tờ
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Document Photos */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {renderImageUploadBox(
              'Ảnh mặt trước giấy tờ',
              'Rõ đủ 4 góc, không bị lóa sáng hoặc mờ chữ.',
              frontSlot,
              setFrontSlot,
              'environment',
            )}
            {renderImageUploadBox(
              'Ảnh mặt sau giấy tờ',
              'Hiển thị rõ mã QR/mã vạch và ngày cấp.',
              backSlot,
              setBackSlot,
              'environment',
            )}
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors min-h-[44px]"
            >
              <ArrowLeft className="w-4 h-4" />
              Quay lại
            </button>
            <button
              type="button"
              disabled={!frontSlot.file || !backSlot.file}
              onClick={() => setStep(3)}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg transition-colors min-h-[44px]"
            >
              Tiếp tục: Ảnh chân dung
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Selfie / Liveness */}
      {step === 3 && (
        <div className="space-y-4">
          {renderImageUploadBox(
            'Ảnh chân dung đối chiếu',
            'Nhìn thẳng vào camera, đủ ánh sáng, không đeo khẩu trang hay kính râm.',
            selfieSlot,
            setSelfieSlot,
            'user',
          )}

          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1">
            <div className="font-medium text-slate-900 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Cam kết bảo mật & tự động xóa ảnh gốc
            </div>
            <p>
              Ảnh giấy tờ và ảnh chân dung được gửi vào thư mục riêng tư (không công khai), chỉ
              dùng để đối chiếu và sẽ tự động xóa khỏi bộ nhớ trình duyệt ngay sau khi gửi.
            </p>
          </div>

          {submitError && (
            <div className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
              {submitError}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-3 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setStep(2)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors min-h-[44px]"
            >
              <ArrowLeft className="w-4 h-4" />
              Quay lại
            </button>
            <button
              type="button"
              disabled={submitting || !selfieSlot.file}
              onClick={handleSubmit}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg transition-colors min-h-[44px]"
            >
              <Upload className="w-4 h-4" />
              {submitting ? 'Đang mã hóa và gửi hồ sơ...' : 'Gửi hồ sơ kiểm duyệt'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
