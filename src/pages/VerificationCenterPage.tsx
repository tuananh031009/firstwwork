import { useCallback, useEffect, useRef, useState } from 'react';
import {
  linkWithPhoneNumber,
  RecaptchaVerifier,
  sendEmailVerification,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  HelpCircle,
  Lock,
  Phone,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { SupportModal } from '../components/SupportModal.tsx';
import { Tier2KycWizard } from '../components/Tier2KycWizard.tsx';
import { Tier3BusinessWizard } from '../components/Tier3BusinessWizard.tsx';
import { EmptyState, TableRowSkeleton } from '../components/ui/States.tsx';
import { VerificationBadge, type VerificationBadgeVariant } from '../components/ui/VerificationBadge.tsx';
import { auth, db } from '../lib/firebase/client.ts';
import { getApiErrorMessage, safeFetchJson } from '../lib/http.ts';
import {
  getKycProvider,
  maskPhoneNumber,
  normalizeVietnamPhone,
  type KycStatusCheckResult,
  type KycSubmitIdentityResult,
} from '../services/kyc/index.ts';
import {
  FIELD_LIMITS,
  FIRESTORE_COLLECTIONS,
  type BusinessLocation,
  type BusinessVerification,
  type Profile,
  type VerificationDocument,
  type VerificationRequest,
  type VerificationTier,
} from '../types/verification.ts';

interface VerificationCenterPageProps {
  subtab: 'overview' | 'phone' | 'identity' | 'business';
  user: User | null;
  authReady: boolean;
  onNavigate: (path: string) => void;
  onSignIn: () => void;
  onStateChanged: () => void;
}

function resolveBadgeVariant(
  tier: VerificationTier,
  isSuspended: boolean,
  tier2Status?: string | null,
  tier3Status?: string | null,
): { variant: VerificationBadgeVariant; label: string; description: string } {
  if (isSuspended) {
    return {
      variant: 'SUSPENDED',
      label: 'Tài khoản đang tạm giới hạn',
      description: 'Vui lòng liên hệ bộ phận hỗ trợ để rà soát lại quyền hoạt động.',
    };
  }
  if (tier >= 3) {
    return {
      variant: 'TIER3',
      label: 'Đã xác minh Doanh nghiệp (Cấp 3)',
      description: 'Mở khóa toàn bộ quyền đăng việc trong phạm vi ngành nghề đã xác minh.',
    };
  }
  if (tier === 2 && tier3Status === 'ACTION_REQUIRED') {
    return {
      variant: 'ACTION_REQUIRED',
      label: 'Hồ sơ Cấp 3 cần bổ sung',
      description: 'Quản trị viên cần bạn bổ sung thêm ảnh hoặc thông tin cơ sở.',
    };
  }
  if (tier === 2 && tier3Status === 'PENDING') {
    return {
      variant: 'PENDING',
      label: 'Cấp 2 đã duyệt · Cấp 3 đang chờ duyệt',
      description: 'Bạn vẫn có thể đăng tối đa 3 tin rủi ro thấp/tháng trong lúc chờ duyệt Cấp 3.',
    };
  }
  if (tier === 2) {
    return {
      variant: 'TIER2',
      label: 'Đã xác minh Cá nhân (Cấp 2)',
      description: 'Được đăng tối đa 3 tin rủi ro thấp/tháng và đủ điều kiện nâng cấp Cấp 3.',
    };
  }
  if (tier2Status === 'PENDING') {
    return {
      variant: 'PENDING',
      label: 'Đang kiểm duyệt thủ công (Cấp 2)',
      description: 'Hồ sơ của bạn đã được tiếp nhận, thời gian dự kiến 12–24 giờ làm việc.',
    };
  }
  if (tier2Status === 'ACTION_REQUIRED') {
    return {
      variant: 'ACTION_REQUIRED',
      label: 'Hồ sơ Cấp 2 cần bổ sung',
      description: 'Một số ảnh hoặc trường thông tin chưa đạt yêu cầu, hãy cập nhật lại.',
    };
  }
  if (tier === 1) {
    return {
      variant: 'UNVERIFIED',
      label: 'Tài khoản cơ bản (Cấp 1)',
      description: 'Đã xác thực liên hệ cơ bản. Hoàn tất Cấp 2 để bắt đầu đăng việc.',
    };
  }
  return {
    variant: 'UNVERIFIED',
    label: 'Chưa xác minh danh tính (Cấp 0)',
    description: 'Xác thực Email, Số điện thoại OTP và Tên hiển thị để kích hoạt Cấp 1.',
  };
}

export function VerificationCenterPage({
  subtab,
  user,
  authReady,
  onNavigate,
  onSignIn,
  onStateChanged,
}: VerificationCenterPageProps) {
  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tier2Request, setTier2Request] = useState<VerificationRequest | null>(null);
  const [tier3Request, setTier3Request] = useState<VerificationRequest | null>(null);
  const [businessVerification, setBusinessVerification] = useState<BusinessVerification | null>(
    null,
  );
  const [businessLocation, setBusinessLocation] = useState<BusinessLocation | null>(null);
  const [tier3Documents, setTier3Documents] = useState<VerificationDocument[]>([]);

  const [lastSubmitResult, setLastSubmitResult] = useState<KycSubmitIdentityResult | null>(null);
  const [statusCheck, setStatusCheck] = useState<KycStatusCheckResult | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [pageNotice, setPageNotice] = useState<string | null>(null);

  // Tier 1 Phone Auth OTP state
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [upgradingTier1, setUpgradingTier1] = useState(false);

  const [supportOpen, setSupportOpen] = useState(false);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaContainerId = 'firstwork-phone-recaptcha-center';

  const loadState = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setPageError(null);
    try {
      const idToken = await user.getIdToken();
      const meRes = await safeFetchJson<{
        profile: Profile | null;
        tier2Request: VerificationRequest | null;
        tier3Request: VerificationRequest | null;
        businessVerification: BusinessVerification | null;
        businessLocation: BusinessLocation | null;
        tier3Documents: VerificationDocument[];
        auth: { displayName: string | null };
      }>('/api/verification/me', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (meRes.ok && meRes.data) {
        setProfile(meRes.data.profile);
        setTier2Request(meRes.data.tier2Request);
        setTier3Request(meRes.data.tier3Request);
        setBusinessVerification(meRes.data.businessVerification);
        setBusinessLocation(meRes.data.businessLocation);
        setTier3Documents(meRes.data.tier3Documents ?? []);
        setDisplayNameInput(
          meRes.data.profile?.displayName ?? meRes.data.auth.displayName ?? user.displayName ?? '',
        );
        return;
      }

      if (!user.emailVerified) {
        setProfile(null);
        setTier2Request(null);
        setTier3Request(null);
        setDisplayNameInput(user.displayName ?? '');
        return;
      }

      const [profileSnap, reqSnap] = await Promise.all([
        getDoc(doc(db, FIRESTORE_COLLECTIONS.PROFILES, user.uid)),
        getDocs(
          query(
            collection(db, FIRESTORE_COLLECTIONS.VERIFICATION_REQUESTS),
            where('userId', '==', user.uid),
            limit(10),
          ),
        ),
      ]);
      const loadedProfile = profileSnap.exists() ? (profileSnap.data() as Profile) : null;
      setProfile(loadedProfile);
      const reqs = reqSnap.docs.map((d) => d.data() as VerificationRequest);
      setTier2Request(reqs.find((r) => r.targetTier === 2) ?? null);
      setTier3Request(reqs.find((r) => r.targetTier === 3) ?? null);
      setDisplayNameInput(loadedProfile?.displayName ?? user.displayName ?? '');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Không thể tải trạng thái xác minh.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (authReady && user) {
      void loadState();
    }
    return () => {
      if (recaptchaRef.current) {
        recaptchaRef.current.clear();
        recaptchaRef.current = null;
      }
    };
  }, [authReady, user, loadState]);

  const handleSendVerificationEmail = async () => {
    if (!user) return;
    setPageError(null);
    setPageNotice(null);
    try {
      await sendEmailVerification(user);
      setPageNotice(
        'Đã gửi email xác thực. Sau khi bấm liên kết trong hộp thư, hãy nhấn "Làm mới trạng thái".',
      );
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Không thể gửi email xác thực.');
    }
  };

  const handleRefreshAuth = async () => {
    if (!user) return;
    setPageError(null);
    await user.reload();
    await loadState();
    onStateChanged();
    setPageNotice('Đã cập nhật trạng thái tài khoản.');
  };

  const handleSendPhoneOtp = async () => {
    if (!user) return;
    setPageError(null);
    setPageNotice(null);
    setSendingOtp(true);
    try {
      const normalizedPhone = normalizeVietnamPhone(phoneInput);
      if (recaptchaRef.current) {
        recaptchaRef.current.clear();
        recaptchaRef.current = null;
      }
      const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
        size: 'invisible',
      });
      recaptchaRef.current = verifier;
      const result = await linkWithPhoneNumber(user, normalizedPhone, verifier);
      setConfirmationResult(result);
      setPageNotice(`Đã gửi mã OTP 6 chữ số tới số ${maskPhoneNumber(normalizedPhone)}.`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('auth/operation-not-allowed')) {
        setPageError(
          'Firebase Phone Auth chưa được bật trên dự án (Authentication -> Sign-in method -> Phone).',
        );
      } else if (msg.includes('auth/credential-already-in-use')) {
        setPageError('Số điện thoại này đã được liên kết với một tài khoản khác.');
      } else {
        setPageError(msg);
      }
      if (recaptchaRef.current) {
        recaptchaRef.current.clear();
        recaptchaRef.current = null;
      }
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyPhoneOtp = async () => {
    if (!confirmationResult || !user) return;
    setPageError(null);
    setPageNotice(null);
    setVerifyingOtp(true);
    try {
      await confirmationResult.confirm(otpCode.trim());
      await user.reload();
      setConfirmationResult(null);
      setOtpCode('');
      setPageNotice('Đã xác minh số điện thoại qua OTP thành công.');
      await loadState();
      onStateChanged();
    } catch (error) {
      setPageError(
        error instanceof Error ? error.message : 'Mã OTP không đúng hoặc đã hết hạn.',
      );
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleUpgradeTier1 = async () => {
    if (!user) return;
    setPageError(null);
    setPageNotice(null);
    setUpgradingTier1(true);
    try {
      const idToken = await user.getIdToken(true);
      const effectiveDisplayName = displayNameInput.trim() || user.displayName || '';
      const res = await safeFetchJson('/api/verification/tier1/upgrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ displayName: effectiveDisplayName }),
      });
      if (!res.ok) {
        throw new Error(getApiErrorMessage(res, 'Chưa thể kích hoạt Cấp 1.'));
      }
      await user.getIdToken(true);
      await loadState();
      onStateChanged();
      setPageNotice('Tài khoản đã được nâng cấp lên Cấp 1 (Tài khoản cơ bản).');
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Lỗi nâng cấp Cấp 1.');
    } finally {
      setUpgradingTier1(false);
    }
  };

  const handleRefreshTier2Status = async () => {
    if (!user) return;
    const tx =
      lastSubmitResult?.providerTransactionId ??
      tier2Request?.providerTransactionId ??
      (tier2Request?.requestId ? `MANUAL-${tier2Request.requestId}` : null);
    if (!tx) return;
    try {
      const idToken = await user.getIdToken();
      const provider = getKycProvider('MANUAL_CONTROLLED');
      const result = await provider.checkStatus(tx, idToken);
      setStatusCheck(result);
      await loadState();
      onStateChanged();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Không thể làm mới trạng thái.');
    }
  };

  if (!authReady) {
    return <TableRowSkeleton rows={3} />;
  }

  if (!user) {
    return (
      <EmptyState
        icon={<ShieldCheck className="w-6 h-6" />}
        title="Trung tâm Xác minh Danh tính FirstWork"
        description="Đăng nhập để theo dõi lộ trình 3 cấp độ xác minh, xác thực SĐT OTP và gửi hồ sơ định danh cá nhân / doanh nghiệp an toàn."
        actionLabel="Đăng nhập ngay"
        onAction={onSignIn}
      />
    );
  }

  const currentTier: VerificationTier = profile?.verificationTier ?? 0;
  const emailVerified = Boolean(user.emailVerified || profile?.emailVerified);
  const phoneVerified = Boolean(user.phoneNumber || profile?.phoneVerified);
  const effectiveDisplayName = displayNameInput.trim() || user.displayName || '';
  const hasDisplayName = effectiveDisplayName.length >= 2;
  const tier2Status = lastSubmitResult?.status ?? tier2Request?.status ?? null;
  const tier3Status = tier3Request?.status ?? null;
  const badgeInfo = resolveBadgeVariant(
    currentTier,
    Boolean(profile?.isSuspended),
    tier2Status,
    tier3Status,
  );

  const stepperItems = [
    {
      id: 'phone' as const,
      path: '/settings/verification/phone',
      tierNum: 1,
      title: 'Cấp 1 · Liên hệ OTP',
      subtitle: 'Email + SĐT + Tên hiển thị',
      done: currentTier >= 1,
      pending: false,
      locked: false,
    },
    {
      id: 'identity' as const,
      path: '/settings/verification/identity',
      tierNum: 2,
      title: 'Cấp 2 · Cá nhân KYC',
      subtitle: 'CCCD/Hộ chiếu + Chân dung',
      done: currentTier >= 2,
      pending: tier2Status === 'PENDING' && currentTier < 2,
      locked: currentTier < 1,
    },
    {
      id: 'business' as const,
      path: '/settings/verification/business',
      tierNum: 3,
      title: 'Cấp 3 · Doanh nghiệp KYB',
      subtitle: 'Mặt tiền + Không gian + GPKD',
      done: currentTier >= 3,
      pending: tier3Status === 'PENDING' && currentTier < 3,
      locked: currentTier < 2,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top Stepper Navigation Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <VerificationBadge variant={badgeInfo.variant} label={badgeInfo.label} size="md" />
              <span className="text-xs text-slate-500 tabular-nums">
                Cấp hiện tại: {currentTier}/3
              </span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Trung tâm Xác minh Danh tính
            </h1>
            <p className="text-sm text-slate-600">{badgeInfo.description}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg min-h-[42px]"
            >
              <HelpCircle className="w-4 h-4" />
              Hỗ trợ
            </button>
            {subtab !== 'overview' && (
              <button
                type="button"
                onClick={() => onNavigate('/settings/verification')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg min-h-[42px]"
              >
                <ArrowLeft className="w-4 h-4" />
                Tổng quan
              </button>
            )}
          </div>
        </div>

        {/* Interactive 3-Tier Visual Stepper */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-4 border-t border-slate-100">
          {stepperItems.map((step) => {
            const isCurrentTab = subtab === step.id;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => onNavigate(step.path)}
                className={`text-left p-4 rounded-xl border transition-colors flex items-start justify-between gap-3 min-h-[76px] ${
                  isCurrentTab
                    ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                    : step.done
                      ? 'border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50/70'
                      : step.pending
                        ? 'border-amber-200 bg-amber-50/40 hover:bg-amber-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    {step.done ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : step.pending ? (
                      <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                    ) : step.locked ? (
                      <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : (
                      <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                        {step.tierNum}
                      </span>
                    )}
                    <span className="truncate">{step.title}</span>
                  </div>
                  <div className="text-xs text-slate-500">{step.subtitle}</div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              </button>
            );
          })}
        </div>
      </section>

      {pageNotice && (
        <div className="text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
          {pageNotice}
        </div>
      )}
      {pageError && (
        <div className="text-sm text-red-900 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
          {pageError}
        </div>
      )}

      {/* SUBTAB: OVERVIEW */}
      {subtab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 flex flex-col justify-between">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-blue-600">Bước 1</span>
                {currentTier >= 1 && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
              </div>
              <h2 className="text-base font-semibold text-slate-900">
                Xác thực liên hệ (Cấp 1)
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Xác nhận Email, Tên hiển thị và Số điện thoại qua mã OTP để mở khóa lưu nháp tin tuyển dụng.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/settings/verification/phone')}
              className="w-full py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg min-h-[42px]"
            >
              {currentTier >= 1 ? 'Xem thông tin Cấp 1' : 'Bắt đầu xác thực SĐT'}
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 flex flex-col justify-between">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-blue-600">Bước 2</span>
                {currentTier >= 2 ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : tier2Status === 'PENDING' ? (
                  <Clock className="w-4 h-4 text-amber-600" />
                ) : null}
              </div>
              <h2 className="text-base font-semibold text-slate-900">
                Xác minh cá nhân (Cấp 2)
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Tải ảnh giấy tờ tùy thân và chân dung (hỗ trợ chụp trực tiếp bằng camera). Mở khóa 3 tin rủi ro thấp/tháng.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/settings/verification/identity')}
              className="w-full py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg min-h-[42px]"
            >
              {currentTier >= 2
                ? 'Đã hoàn tất Cấp 2'
                : tier2Status === 'PENDING'
                  ? 'Theo dõi hồ sơ Cấp 2'
                  : 'Xác minh cá nhân ngay'}
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 flex flex-col justify-between">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-blue-600">Bước 3</span>
                {currentTier >= 3 ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : currentTier < 2 ? (
                  <Lock className="w-4 h-4 text-slate-400" />
                ) : null}
              </div>
              <h2 className="text-base font-semibold text-slate-900">
                Cửa hàng / Doanh nghiệp (Cấp 3)
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Xác thực địa điểm làm việc thực tế, mặt tiền và ngành nghề để đăng tin không giới hạn.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/settings/verification/business')}
              className="w-full py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg min-h-[42px]"
            >
              {currentTier >= 3
                ? 'Xem hồ sơ Doanh nghiệp'
                : currentTier < 2
                  ? 'Cần hoàn tất Cấp 2 trước'
                  : 'Đăng ký xác minh Cấp 3'}
            </button>
          </div>
        </div>
      )}

      {/* SUBTAB: PHONE (/settings/verification/phone) */}
      {subtab === 'phone' && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <UserCheck className="w-5 h-5 text-blue-600" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Cấp 1 · Xác thực Email, Tên hiển thị & Số điện thoại OTP
                </h2>
                <p className="text-xs text-slate-500">
                  Kích hoạt tức thì sau khi hoàn thành đủ 3 bước xác nhận liên hệ.
                </p>
              </div>
            </div>
            {currentTier >= 1 && (
              <VerificationBadge variant="TIER2" label="Đã hoàn thành Cấp 1" />
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">1. Email tài khoản</span>
                <span
                  className={`text-xs font-semibold ${
                    emailVerified ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {emailVerified ? 'Đã xác thực' : 'Chưa xác thực'}
                </span>
              </div>
              <div className="text-sm font-medium text-slate-900 truncate">
                {user.email ?? 'Chưa có email'}
              </div>
              {!emailVerified && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleSendVerificationEmail}
                    className="px-3 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 min-h-[40px]"
                  >
                    Gửi lại email xác thực
                  </button>
                  <button
                    type="button"
                    onClick={handleRefreshAuth}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 min-h-[40px]"
                  >
                    Làm mới trạng thái
                  </button>
                </div>
              )}
            </div>

            <div className="border border-slate-200 rounded-xl p-4 space-y-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-500">2. Tên hiển thị trên hồ sơ</span>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.DISPLAY_NAME_MAX}
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                  placeholder="Ví dụ: Nguyễn Minh Anh"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                />
              </label>
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5" />
                3. Xác thực Số điện thoại (Firebase Phone Auth OTP)
              </span>
              <span
                className={`text-xs font-semibold ${
                  phoneVerified ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {phoneVerified
                  ? `Đã xác thực (${profile?.phoneMasked ?? (user.phoneNumber ? maskPhoneNumber(user.phoneNumber) : 'OK')})`
                  : 'Chưa xác thực'}
              </span>
            </div>

            {!phoneVerified && (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="tel"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="Nhập SĐT (ví dụ: 0901234567)"
                    className="flex-1 px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                  />
                  <button
                    type="button"
                    disabled={sendingOtp || !phoneInput.trim()}
                    onClick={handleSendPhoneOtp}
                    className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-lg min-h-[44px] whitespace-nowrap"
                  >
                    {sendingOtp ? 'Đang gửi OTP...' : 'Gửi mã OTP'}
                  </button>
                </div>

                {confirmationResult && (
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="Nhập mã OTP 6 chữ số"
                      className="flex-1 px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                    />
                    <button
                      type="button"
                      disabled={verifyingOtp || otpCode.trim().length < 6}
                      onClick={handleVerifyPhoneOtp}
                      className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg min-h-[44px] whitespace-nowrap"
                    >
                      {verifyingOtp ? 'Đang xác nhận...' : 'Xác nhận OTP'}
                    </button>
                  </div>
                )}
                <div id={recaptchaContainerId} />
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-500">
              {currentTier >= 1
                ? 'Bạn đã hoàn tất Cấp 1. Có thể tiếp tục xác minh cá nhân Cấp 2.'
                : 'Hệ thống xác thực trực tiếp trên máy chủ trước khi nâng quyền Cấp 1.'}
            </span>
            {currentTier === 0 ? (
              <button
                type="button"
                disabled={upgradingTier1 || !emailVerified || !phoneVerified || !hasDisplayName}
                onClick={handleUpgradeTier1}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-lg min-h-[44px]"
              >
                {upgradingTier1 ? 'Đang kích hoạt...' : 'Kích hoạt tài khoản Cấp 1'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('/settings/verification/identity')}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg min-h-[44px]"
              >
                Tiếp tục Cấp 2 (Cá nhân)
              </button>
            )}
          </div>
        </section>
      )}

      {/* SUBTAB: IDENTITY (/settings/verification/identity) */}
      {subtab === 'identity' && (
        <section className="space-y-4">
          {currentTier < 1 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-slate-900">
                    Cần hoàn thành xác thực liên hệ Cấp 1 trước
                  </h2>
                  <p className="text-sm text-slate-600">
                    Vui lòng xác thực Email và Số điện thoại OTP ở Bước 1 trước khi nộp hồ sơ định danh Cấp 2.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/settings/verification/phone')}
                className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg min-h-[44px]"
              >
                Đi tới xác thực Cấp 1
              </button>
            </div>
          ) : currentTier >= 2 ? (
            <div className="bg-white border border-emerald-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <VerificationBadge variant="TIER2" label="Đã xác minh Cá nhân - Cấp 2" size="md" />
                <h2 className="text-lg font-semibold text-slate-900">
                  Danh tính cá nhân của bạn đã được phê duyệt
                </h2>
                <p className="text-sm text-slate-600">
                  Bạn có thể đăng tối đa 3 tin rủi ro thấp mỗi tháng hoặc tiếp tục xác minh Doanh nghiệp / Cửa hàng Cấp 3.
                </p>
              </div>
              {currentTier === 2 && (
                <button
                  type="button"
                  onClick={() => onNavigate('/settings/verification/business')}
                  className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg min-h-[44px] shrink-0"
                >
                  Tiếp tục lên Cấp 3
                </button>
              )}
            </div>
          ) : tier2Status === 'PENDING' ? (
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <VerificationBadge variant="PENDING" label="Đang kiểm duyệt thủ công" />
                  <h2 className="text-lg font-semibold text-slate-900 pt-1">
                    Hồ sơ xác minh Cấp 2 đã được tiếp nhận
                  </h2>
                  <p className="text-sm text-slate-600">
                    Mã giao dịch:{' '}
                    <span className="font-mono text-slate-900">
                      {lastSubmitResult?.providerTransactionId ??
                        tier2Request?.providerTransactionId ??
                        `MANUAL-${tier2Request?.requestId ?? ''}`}
                    </span>{' '}
                    · Thời gian dự kiến 12–24 giờ làm việc.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRefreshTier2Status}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg min-h-[44px] shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Làm mới trạng thái
                </button>
              </div>
              {statusCheck && (
                <div className="text-xs font-mono text-slate-700 bg-white border border-amber-200 rounded-lg p-3">
                  Trạng thái máy chủ: {statusCheck.status} · {statusCheck.notice}
                </div>
              )}
            </div>
          ) : (
            <Tier2KycWizard
              user={user}
              defaultFullName={effectiveDisplayName}
              onCancel={() => onNavigate('/settings/verification')}
              onSuccess={(result) => {
                setLastSubmitResult(result);
                setPageNotice('Hồ sơ Cấp 2 đã gửi thành công và đang kiểm duyệt thủ công.');
                void loadState();
                onStateChanged();
              }}
            />
          )}
        </section>
      )}

      {/* SUBTAB: BUSINESS (/settings/verification/business) */}
      {subtab === 'business' && (
        <section className="space-y-4">
          {currentTier < 2 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-slate-900">
                    Xác minh Doanh nghiệp (Cấp 3) đang khóa
                  </h2>
                  <p className="text-sm text-slate-600">
                    Để đảm bảo tính minh bạch, người đại diện bắt buộc phải đạt <strong>Cấp 2 (Cá nhân đã xác minh)</strong> trước khi đăng ký xác minh Cửa hàng / Doanh nghiệp.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/settings/verification/identity')}
                className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg min-h-[44px]"
              >
                {currentTier === 0 ? 'Hoàn thành Cấp 1 & 2 trước' : 'Hoàn thành Cấp 2 trước'}
              </button>
            </div>
          ) : currentTier >= 3 ? (
            <div className="bg-white border border-emerald-200 rounded-xl p-6 space-y-3">
              <VerificationBadge variant="TIER3" label="Đã xác minh Doanh nghiệp - Cấp 3" size="md" />
              <h2 className="text-lg font-semibold text-slate-900">
                {businessVerification?.businessName ?? 'Doanh nghiệp / Cửa hàng đã xác minh'}
              </h2>
              <p className="text-sm text-slate-600">
                Ngành nghề: <strong>{businessVerification?.industryCategory ?? '—'}</strong> · Phạm vi đăng việc:{' '}
                {businessVerification?.allowedJobCategories.join(', ') ?? '—'}
              </p>
            </div>
          ) : tier3Status === 'PENDING' ? (
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <VerificationBadge variant="PENDING" label="Đang kiểm duyệt Cấp 3" />
                <h2 className="text-lg font-semibold text-slate-900 pt-1">
                  {businessVerification?.businessName ?? 'Hồ sơ Cấp 3 đang chờ kiểm duyệt'}
                </h2>
                <p className="text-sm text-slate-600">
                  Mã giao dịch:{' '}
                  <span className="font-mono text-slate-900">
                    {tier3Request?.providerTransactionId ?? `KYB-${tier3Request?.requestId ?? ''}`}
                  </span>{' '}
                  · Dự kiến 12–24 giờ làm việc.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadState()}
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg min-h-[44px] shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Làm mới trạng thái
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Checklist giấy tờ cần chuẩn bị */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Building2 className="w-4 h-4 text-emerald-600" />
                  Checklist hồ sơ Cấp 3 cần chuẩn bị
                </div>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    Ảnh mặt tiền cửa hàng / văn phòng thấy rõ bảng hiệu
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    Ảnh không gian làm việc thực tế bên trong
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    Giấy phép ĐKKD (bắt buộc với Doanh nghiệp, tùy chọn với Hộ nhỏ)
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    Giấy ủy quyền (nếu bạn là người đại diện nộp thay chủ sở hữu)
                  </li>
                </ul>
              </div>

              <Tier3BusinessWizard
                user={user}
                existingRequest={tier3Request}
                existingBusiness={businessVerification}
                existingLocation={businessLocation}
                existingDocuments={tier3Documents}
                onCancel={() => onNavigate('/settings/verification')}
                onSuccess={(notice) => {
                  setPageNotice(notice);
                  void loadState();
                  onStateChanged();
                }}
              />
            </div>
          )}
        </section>
      )}

      <SupportModal
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
        userId={user.uid}
        requestId={
          tier3Request?.requestId ?? lastSubmitResult?.requestId ?? tier2Request?.requestId ?? null
        }
      />
    </div>
  );
}
