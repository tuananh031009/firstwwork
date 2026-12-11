import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { ref, uploadBytes } from 'firebase/storage';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileImage,
  Lock,
  Trash2,
  Upload,
} from 'lucide-react';
import { storage } from '../lib/firebase/client.ts';
import { getApiErrorMessage, safeFetchJson } from '../lib/http.ts';
import {
  compressKycImage,
  computeFileSha256,
  getExtensionForMime,
  maskIdNumber,
  maskPhoneNumber,
  normalizeVietnamPhone,
  validateKycImageFile,
  type AllowedKycImageMime,
} from '../services/kyc/masking.ts';
import {
  FIELD_LIMITS,
  STANDARD_INDUSTRY_CATEGORIES,
  type BusinessLocation,
  type BusinessVerification,
  type SubmitterRole,
  type Tier3UploadedDocInput,
  type VerificationDocument,
  type VerificationRequest,
} from '../types/verification.ts';

interface Tier3BusinessWizardProps {
  user: User;
  existingRequest: VerificationRequest | null;
  existingBusiness: BusinessVerification | null;
  existingLocation: BusinessLocation | null;
  existingDocuments: VerificationDocument[];
  onSuccess: (notice: string) => void;
  onCancel: () => void;
}

type Tier3DocKind = Tier3UploadedDocInput['documentKind'];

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

export function Tier3BusinessWizard({
  user,
  existingRequest,
  existingBusiness,
  existingLocation,
  existingDocuments,
  onSuccess,
  onCancel,
}: Tier3BusinessWizardProps) {
  const isActionRequired = existingRequest?.status === 'ACTION_REQUIRED';
  const actionFields = useMemo(
    () => new Set(existingRequest?.actionRequiredFields ?? []),
    [existingRequest],
  );

  const isFieldEditable = (fieldKey: string) =>
    !isActionRequired || actionFields.size === 0 || actionFields.has(fieldKey);

  const initialIndustry =
    existingBusiness?.industryCategory ?? STANDARD_INDUSTRY_CATEGORIES[0].industry;

  const [entityType, setEntityType] = useState<'HOUSEHOLD_BUSINESS' | 'ENTERPRISE'>(
    existingBusiness?.entityType === 'ENTERPRISE' ? 'ENTERPRISE' : 'HOUSEHOLD_BUSINESS',
  );
  const [submitterRole, setSubmitterRole] = useState<SubmitterRole>(
    existingBusiness?.submitterRole ?? 'OWNER',
  );
  const [businessName, setBusinessName] = useState(existingBusiness?.businessName ?? '');
  const [industryCategory, setIndustryCategory] = useState(initialIndustry);
  const [allowedJobCategories, setAllowedJobCategories] = useState<string[]>(
    existingBusiness?.allowedJobCategories ?? [...STANDARD_INDUSTRY_CATEGORIES[0].jobCategories.slice(0, 2)],
  );
  const [publicAddress, setPublicAddress] = useState(existingLocation?.publicAddress ?? '');
  const [internalFullAddress, setInternalFullAddress] = useState(
    existingLocation?.internalFullAddress ?? '',
  );
  const [contactPhone, setContactPhone] = useState('');
  const [rawRegistrationNumber, setRawRegistrationNumber] = useState('');

  const [storefrontSlot, setStorefrontSlot] = useState<ImageSlotState>(EMPTY_SLOT);
  const [interiorSlot, setInteriorSlot] = useState<ImageSlotState>(EMPTY_SLOT);
  const [licenseSlot, setLicenseSlot] = useState<ImageSlotState>(EMPTY_SLOT);
  const [authLetterSlot, setAuthLetterSlot] = useState<ImageSlotState>(EMPTY_SLOT);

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
    setStorefrontSlot(EMPTY_SLOT);
    setInteriorSlot(EMPTY_SLOT);
    setLicenseSlot(EMPTY_SLOT);
    setAuthLetterSlot(EMPTY_SLOT);
    setRawRegistrationNumber('');
    setContactPhone('');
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

  const selectedIndustryGroup = useMemo(
    () =>
      STANDARD_INDUSTRY_CATEGORIES.find((item) => item.industry === industryCategory) ??
      STANDARD_INDUSTRY_CATEGORIES[0],
    [industryCategory],
  );

  const existingDocKinds = useMemo(
    () => new Set(existingDocuments.map((d) => d.documentKind)),
    [existingDocuments],
  );

  const handleSelectIndustry = (nextIndustry: string) => {
    setIndustryCategory(nextIndustry);
    const found = STANDARD_INDUSTRY_CATEGORIES.find((i) => i.industry === nextIndustry);
    if (found) {
      setAllowedJobCategories([found.jobCategories[0]]);
    }
  };

  const toggleJobCategory = (category: string) => {
    if (!isFieldEditable('allowedJobCategories') && !isFieldEditable('industryCategory')) return;
    setAllowedJobCategories((prev) => {
      if (prev.includes(category)) {
        return prev.length > 1 ? prev.filter((c) => c !== category) : prev;
      }
      if (prev.length >= FIELD_LIMITS.ALLOWED_JOB_CATEGORIES_MAX) return prev;
      return [...prev, category];
    });
  };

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
    const err = validateKycImageFile(compressed.file);
    if (err) {
      setter({ file: null, previewUrl: null, error: err, compressionNote: null });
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
    setSubmitError(null);

    try {
      // Validate editable text fields
      if (isFieldEditable('businessName') && businessName.trim().length < 2) {
        throw new Error('Vui lòng nhập Tên cửa hàng / doanh nghiệp (tối thiểu 2 ký tự).');
      }
      if (isFieldEditable('publicAddress') && publicAddress.trim().length < 4) {
        throw new Error('Vui lòng nhập Khu vực công khai (ví dụ: Quận 1, TP.HCM).');
      }
      if (isFieldEditable('internalFullAddress') && internalFullAddress.trim().length < 8) {
        throw new Error('Vui lòng nhập Địa chỉ hoạt động đầy đủ để đối chiếu.');
      }

      let contactPhoneMasked: string | undefined;
      if (isFieldEditable('contactPhoneMasked')) {
        if (contactPhone.trim()) {
          contactPhoneMasked = maskPhoneNumber(normalizeVietnamPhone(contactPhone));
        } else if (existingBusiness?.contactPhoneMasked) {
          contactPhoneMasked = existingBusiness.contactPhoneMasked;
        } else {
          throw new Error('Vui lòng nhập Số điện thoại liên hệ hợp lệ.');
        }
      }

      let registrationNumberMasked: string | null | undefined;
      if (isFieldEditable('registrationNumberMasked')) {
        if (rawRegistrationNumber.trim()) {
          registrationNumberMasked = maskIdNumber(rawRegistrationNumber);
        } else if (existingBusiness?.registrationNumberMasked) {
          registrationNumberMasked = existingBusiness.registrationNumberMasked;
        } else if (entityType === 'ENTERPRISE') {
          throw new Error('Doanh nghiệp (ENTERPRISE) bắt buộc nhập Mã số doanh nghiệp / MST.');
        } else {
          registrationNumberMasked = null;
        }
      }

      // Check required images considering ACTION_REQUIRED partial mode
      const checkDocReady = (kind: Tier3DocKind, slot: ImageSlotState, required: boolean) => {
        if (!required) return;
        const alreadyUploaded = existingDocKinds.has(kind);
        const needsReupload = isActionRequired && actionFields.has(kind);
        if (needsReupload && !slot.file) {
          throw new Error(`Vui lòng tải lại tệp theo yêu cầu bổ sung: ${kind}.`);
        }
        if (!alreadyUploaded && !slot.file) {
          throw new Error(`Thiếu ảnh bắt buộc: ${kind}.`);
        }
      };

      checkDocReady('STOREFRONT_PHOTO', storefrontSlot, true);
      checkDocReady('INTERIOR_PHOTO', interiorSlot, true);
      checkDocReady('BUSINESS_LICENSE', licenseSlot, entityType === 'ENTERPRISE');
      checkDocReady(
        'AUTHORIZATION_LETTER',
        authLetterSlot,
        submitterRole === 'AUTHORIZED_REPRESENTATIVE',
      );

      setSubmitting(true);
      const idToken = await user.getIdToken();

      const prepareRes = await safeFetchJson<{ requestId?: string }>(
        '/api/verification/tier3/prepare',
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
          getApiErrorMessage(prepareRes, 'Không thể khởi tạo phiên xác minh Cấp 3.'),
        );
      }
      const activeRequestId = prepareRes.data.requestId;

      await user.getIdToken(true);

      const slotsToUpload: Array<{ kind: Tier3DocKind; file: File }> = [];
      const maybeQueue = (kind: Tier3DocKind, slot: ImageSlotState) => {
        if (slot.file && isFieldEditable(kind)) {
          slotsToUpload.push({ kind, file: slot.file });
        }
      };
      maybeQueue('STOREFRONT_PHOTO', storefrontSlot);
      maybeQueue('INTERIOR_PHOTO', interiorSlot);
      maybeQueue('BUSINESS_LICENSE', licenseSlot);
      maybeQueue('AUTHORIZATION_LETTER', authLetterSlot);

      const uploadedDocuments: Tier3UploadedDocInput[] = [];
      const ts = Date.now();
      for (const item of slotsToUpload) {
        const mimeType = item.file.type as AllowedKycImageMime;
        const ext = getExtensionForMime(mimeType);
        const storagePath = `kyc-private/${user.uid}/${activeRequestId}/${item.kind.toLowerCase()}_${ts}.${ext}`;
        const sha256Checksum = await computeFileSha256(item.file);

        await uploadBytes(ref(storage, storagePath), item.file, {
          contentType: mimeType,
          customMetadata: {
            documentKind: item.kind,
            requestId: activeRequestId,
          },
        });

        uploadedDocuments.push({
          documentKind: item.kind,
          storagePath,
          mimeType,
          fileSizeBytes: item.file.size,
          sha256Checksum,
        });
      }

      const freshToken = await user.getIdToken();
      const submitRes = await safeFetchJson<{ notice?: string }>(
        '/api/verification/tier3/submit',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${freshToken}`,
          },
          body: JSON.stringify({
            requestId: activeRequestId,
            entityType,
            submitterRole,
            ...(isFieldEditable('businessName') ? { businessName: businessName.trim() } : {}),
            ...(contactPhoneMasked ? { contactPhoneMasked } : {}),
            ...(registrationNumberMasked !== undefined ? { registrationNumberMasked } : {}),
            ...(isFieldEditable('industryCategory') ? { industryCategory } : {}),
            ...(isFieldEditable('allowedJobCategories') || isFieldEditable('industryCategory')
              ? { allowedJobCategories }
              : {}),
            hasBusinessLicense:
              entityType === 'ENTERPRISE' ||
              Boolean(licenseSlot.file) ||
              existingDocKinds.has('BUSINESS_LICENSE'),
            ...(isFieldEditable('publicAddress') ? { publicAddress: publicAddress.trim() } : {}),
            ...(isFieldEditable('internalFullAddress')
              ? { internalFullAddress: internalFullAddress.trim() }
              : {}),
            documents: uploadedDocuments,
          }),
        },
      );

      if (!submitRes.ok) {
        throw new Error(
          getApiErrorMessage(submitRes, 'Không thể gửi hồ sơ xác minh Cấp 3.'),
        );
      }

      clearSensitiveMemory();
      onSuccess(
        submitRes.data?.notice ??
          'Đã gửi hồ sơ xác minh Doanh nghiệp / Cửa hàng Cấp 3 (Đang kiểm duyệt thủ công).',
      );
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Lỗi gửi hồ sơ Cấp 3.');
    } finally {
      setSubmitting(false);
    }
  };

  const renderUploadSlot = (
    kind: Tier3DocKind,
    title: string,
    hint: string,
    requiredLabel: string,
    slot: ImageSlotState,
    setter: React.Dispatch<React.SetStateAction<ImageSlotState>>,
  ) => {
    const editable = isFieldEditable(kind);
    const hasApprovedExisting = existingDocKinds.has(kind) && !editable;

    return (
      <div
        className={`border rounded-xl p-4 space-y-3 ${
          isActionRequired && actionFields.has(kind)
            ? 'border-amber-300 bg-amber-50/40'
            : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
              <span className="text-xs text-slate-500">{requiredLabel}</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">{hint}</p>
          </div>
          {hasApprovedExisting && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Đã đạt
            </span>
          )}
          {slot.previewUrl && editable && (
            <button
              type="button"
              onClick={() => void handleSelectImage(setter, slot, null)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-red-600 bg-slate-100 rounded-lg min-h-[36px] shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Xóa
            </button>
          )}
        </div>

        {hasApprovedExisting ? (
          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>Tệp đã nộp trước đó được giữ nguyên, không cần tải lại.</span>
          </div>
        ) : slot.previewUrl ? (
          <div className="space-y-1.5">
            <div className="rounded-lg overflow-hidden border border-slate-200 bg-slate-50 aspect-[16/10] flex items-center justify-center">
              <img src={slot.previewUrl} alt={title} className="w-full h-full object-contain" />
            </div>
            {slot.compressionNote && (
              <p className="text-[11px] font-mono text-emerald-700 tabular-nums">
                {slot.compressionNote}
              </p>
            )}
          </div>
        ) : (
          <label className="flex flex-col items-center justify-center gap-2 border border-dashed border-slate-300 rounded-lg p-5 cursor-pointer hover:bg-slate-50 transition-colors min-h-[120px] text-center">
            <FileImage className="w-5 h-5 text-slate-400" />
            <span className="text-xs font-medium text-slate-700">
              {isActionRequired && actionFields.has(kind)
                ? 'Chụp / Tải lại ảnh theo yêu cầu Admin'
                : 'Chụp hoặc chọn ảnh JPG, PNG, WEBP (< 5MB)'}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture={
                kind === 'STOREFRONT_PHOTO' || kind === 'INTERIOR_PHOTO' ? 'environment' : undefined
              }
              className="sr-only"
              onChange={(e) => void handleSelectImage(setter, slot, e.target.files?.[0] ?? null)}
            />
          </label>
        )}

        {slot.error && <p className="text-xs text-red-600">{slot.error}</p>}
      </div>
    );
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-2.5">
          <Building2 className="w-5 h-5 text-slate-700" />
          <div>
            <h3 className="text-lg font-semibold text-slate-900">
              {isActionRequired
                ? 'Bổ sung hồ sơ Doanh nghiệp / Cửa hàng (Cấp 3)'
                : 'Đăng ký xác minh Doanh nghiệp / Cửa hàng (Cấp 3)'}
            </h3>
            <p className="text-xs text-slate-500">
              Người đại diện đã đạt Cấp 2 · Giới hạn tuyển dụng đúng ngành nghề đã xác minh
            </p>
          </div>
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

      {/* Admin Action Required Notice */}
      {isActionRequired && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Admin yêu cầu bổ sung thông tin
          </div>
          {existingRequest?.rejectionReason && (
            <p className="text-sm text-amber-900">
              Ghi chú kiểm duyệt viên: <strong>{existingRequest.rejectionReason}</strong>
            </p>
          )}
          <p className="text-xs text-amber-800">
            Hệ thống giữ nguyên các thông tin đã đạt và chỉ mở khóa những mục cần bổ sung:{' '}
            <span className="font-mono">
              {existingRequest?.actionRequiredFields.length
                ? existingRequest.actionRequiredFields.join(', ')
                : 'Toàn bộ mục liên quan'}
            </span>
          </p>
        </div>
      )}

      {/* Entity Type & Submitter Role */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <span className="text-xs font-medium text-slate-700 block">Loại hình đơn vị</span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { value: 'HOUSEHOLD_BUSINESS', label: 'Cửa hàng / Hộ KD' },
                { value: 'ENTERPRISE', label: 'Doanh nghiệp / Công ty' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={!isFieldEditable('entityType')}
                onClick={() => setEntityType(opt.value)}
                className={`px-3 py-2.5 text-xs font-medium rounded-lg border text-left transition-colors min-h-[44px] ${
                  entityType === opt.value
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                } disabled:opacity-60`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <span className="text-xs font-medium text-slate-700 block">Vai trò người nộp</span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { value: 'OWNER', label: 'Chủ sở hữu' },
                { value: 'AUTHORIZED_REPRESENTATIVE', label: 'Người được ủy quyền' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={!isFieldEditable('submitterRole')}
                onClick={() => setSubmitterRole(opt.value)}
                className={`px-3 py-2.5 text-xs font-medium rounded-lg border text-left transition-colors min-h-[44px] ${
                  submitterRole === opt.value
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                } disabled:opacity-60`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Core Business Info */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <label className="space-y-1.5 block">
          <span className="text-xs font-medium text-slate-700 flex items-center justify-between">
            <span>Tên cửa hàng / doanh nghiệp *</span>
            {!isFieldEditable('businessName') && (
              <span className="text-emerald-700">Đã đạt</span>
            )}
          </span>
          <input
            type="text"
            disabled={!isFieldEditable('businessName')}
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            placeholder="Ví dụ: Cà phê Phố Cổ FirstWork"
            className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg disabled:bg-slate-100 min-h-[44px]"
          />
        </label>

        <label className="space-y-1.5 block">
          <span className="text-xs font-medium text-slate-700 flex items-center justify-between">
            <span>SĐT liên hệ cơ sở *</span>
            {!isFieldEditable('contactPhoneMasked') && (
              <span className="text-emerald-700">Đã đạt</span>
            )}
          </span>
          <input
            type="tel"
            disabled={!isFieldEditable('contactPhoneMasked')}
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
            placeholder={
              existingBusiness?.contactPhoneMasked
                ? `Đã lưu: ${existingBusiness.contactPhoneMasked}`
                : '0901234567'
            }
            className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-100 min-h-[44px]"
          />
        </label>

        <label className="space-y-1.5 block">
          <span className="text-xs font-medium text-slate-700 flex items-center justify-between">
            <span>Lĩnh vực hoạt động chính *</span>
            {!isFieldEditable('industryCategory') && (
              <span className="text-emerald-700">Đã đạt</span>
            )}
          </span>
          <select
            disabled={!isFieldEditable('industryCategory')}
            value={industryCategory}
            onChange={(e) => handleSelectIndustry(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100 min-h-[44px]"
          >
            {STANDARD_INDUSTRY_CATEGORIES.map((item) => (
              <option key={item.industry} value={item.industry}>
                {item.industry}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1.5 block">
          <span className="text-xs font-medium text-slate-700 flex items-center justify-between">
            <span>
              Mã số doanh nghiệp / GPKD{' '}
              {entityType === 'ENTERPRISE' ? '(Bắt buộc)' : '(Tùy chọn)'}
            </span>
            {!isFieldEditable('registrationNumberMasked') && (
              <span className="text-emerald-700">Đã đạt</span>
            )}
          </span>
          <input
            type="text"
            disabled={!isFieldEditable('registrationNumberMasked')}
            value={rawRegistrationNumber}
            onChange={(e) => setRawRegistrationNumber(e.target.value)}
            placeholder={
              existingBusiness?.registrationNumberMasked
                ? `Đã lưu: ${existingBusiness.registrationNumberMasked}`
                : 'Ví dụ: 0312345678'
            }
            className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-lg disabled:bg-slate-100 min-h-[44px]"
          />
        </label>
      </div>

      {/* Allowed Job Categories */}
      <div className="space-y-2">
        <div className="text-xs font-medium text-slate-700">
          Phạm vi vị trí được phép đăng tuyển (chọn tối đa 10) *
        </div>
        <div className="flex flex-wrap gap-2">
          {selectedIndustryGroup.jobCategories.map((cat) => {
            const active = allowedJobCategories.includes(cat);
            return (
              <button
                key={cat}
                type="button"
                disabled={!isFieldEditable('allowedJobCategories') && !isFieldEditable('industryCategory')}
                onClick={() => toggleJobCategory(cat)}
                className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors min-h-[40px] ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                } disabled:opacity-60`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Addresses: Public vs Internal */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <label className="space-y-1.5 block">
          <span className="text-xs font-medium text-slate-700 flex items-center justify-between">
            <span>Khu vực hiển thị công khai (Quận/Huyện, Tỉnh/TP) *</span>
            {!isFieldEditable('publicAddress') && (
              <span className="text-emerald-700">Đã đạt</span>
            )}
          </span>
          <input
            type="text"
            disabled={!isFieldEditable('publicAddress')}
            value={publicAddress}
            onChange={(e) => setPublicAddress(e.target.value)}
            placeholder="Ví dụ: Quận 1, TP. Hồ Chí Minh"
            className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg disabled:bg-slate-100 min-h-[44px]"
          />
        </label>

        <label className="space-y-1.5 block">
          <span className="text-xs font-medium text-slate-700 flex items-center justify-between">
            <span>Địa chỉ chi tiết nội bộ (ẩn công khai) *</span>
            {!isFieldEditable('internalFullAddress') && (
              <span className="text-emerald-700">Đã đạt</span>
            )}
          </span>
          <input
            type="text"
            disabled={!isFieldEditable('internalFullAddress')}
            value={internalFullAddress}
            onChange={(e) => setInternalFullAddress(e.target.value)}
            placeholder="Số nhà, tên đường để đối chiếu ảnh mặt tiền"
            className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg disabled:bg-slate-100 min-h-[44px]"
          />
        </label>
      </div>

      {/* Photo Uploads */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {renderUploadSlot(
          'STOREFRONT_PHOTO',
          'Ảnh mặt tiền cửa hàng / văn phòng',
          'Chụp rõ bảng hiệu và số nhà/mặt đường bên ngoài.',
          '· Bắt buộc',
          storefrontSlot,
          setStorefrontSlot,
        )}
        {renderUploadSlot(
          'INTERIOR_PHOTO',
          'Ảnh không gian làm việc bên trong',
          'Chụp khu vực làm việc thực tế của nhân viên.',
          '· Bắt buộc',
          interiorSlot,
          setInteriorSlot,
        )}
        {renderUploadSlot(
          'BUSINESS_LICENSE',
          'Giấy phép đăng ký kinh doanh (ĐKKD)',
          'Rõ tên doanh nghiệp và mã số đăng ký.',
          entityType === 'ENTERPRISE' ? '· Bắt buộc' : '· Tùy chọn với hộ nhỏ lẻ',
          licenseSlot,
          setLicenseSlot,
        )}
        {submitterRole === 'AUTHORIZED_REPRESENTATIVE' &&
          renderUploadSlot(
            'AUTHORIZATION_LETTER',
            'Giấy ủy quyền người đại diện',
            'Văn bản ủy quyền có chữ ký/mộc hợp lệ từ chủ doanh nghiệp.',
            '· Bắt buộc',
            authLetterSlot,
            setAuthLetterSlot,
          )}
      </div>

      {submitError && (
        <div className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
          {submitError}
        </div>
      )}

      <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-3 pt-2 border-t border-slate-100">
        <span className="text-xs text-slate-500 self-center">
          Địa chỉ chi tiết, SĐT và GPKD chỉ dùng để kiểm duyệt và được ẩn khỏi trang tuyển dụng công khai.
        </span>
        <button
          type="button"
          disabled={submitting}
          onClick={handleSubmit}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg transition-colors min-h-[44px] whitespace-nowrap shrink-0"
        >
          <Upload className="w-4 h-4" />
          {submitting
            ? 'Đang tải tệp & gửi hồ sơ...'
            : isActionRequired
              ? 'Gửi bổ sung hồ sơ Cấp 3'
              : 'Gửi hồ sơ xác minh Cấp 3'}
        </button>
      </div>
    </div>
  );
}
