import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Eye,
  MapPin,
  Shield,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { PersonalDataPrivacySection } from '../components/PersonalDataPrivacySection.tsx';
import { EmptyState, TableRowSkeleton } from '../components/ui/States.tsx';
import { VerificationBadge } from '../components/ui/VerificationBadge.tsx';
import { db } from '../lib/firebase/client.ts';
import { safeFetchJson } from '../lib/http.ts';
import { getPublicEmployerBadge } from '../services/verification/publicBadgeClient.ts';
import {
  FIELD_LIMITS,
  FIRESTORE_COLLECTIONS,
  UpdateOwnProfileInputSchema,
  type Profile,
  type PublicEmployerBadge,
} from '../types/verification.ts';

interface ProfilePrivacyPageProps {
  mode: 'profile' | 'privacy';
  user: User | null;
  authReady: boolean;
  onNavigate: (path: string) => void;
  onSignIn: () => void;
  onProfileUpdated: () => void;
}

export function ProfilePrivacyPage({
  mode,
  user,
  authReady,
  onNavigate,
  onSignIn,
  onProfileUpdated,
}: ProfilePrivacyPageProps) {
  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [publicBadge, setPublicBadge] = useState<PublicEmployerBadge | null>(null);
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [privacyRefreshKey, setPrivacyRefreshKey] = useState(0);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const idToken = await user.getIdToken();
      const [meRes, badgeRes] = await Promise.all([
        safeFetchJson<{
          profile: Profile | null;
          auth: { displayName: string | null };
        }>('/api/verification/me', {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
        getPublicEmployerBadge(user.uid).catch(() => null),
      ]);
      setPublicBadge(badgeRes);

      if (meRes.ok && meRes.data) {
        setProfile(meRes.data.profile);
        setDisplayNameInput(
          meRes.data.profile?.displayName ?? meRes.data.auth.displayName ?? user.displayName ?? '',
        );
      } else if (user.emailVerified) {
        const snap = await getDoc(doc(db, FIRESTORE_COLLECTIONS.PROFILES, user.uid));
        const loaded = snap.exists() ? (snap.data() as Profile) : null;
        setProfile(loaded);
        setDisplayNameInput(loaded?.displayName ?? user.displayName ?? '');
      } else {
        setProfile(null);
        setDisplayNameInput(user.displayName ?? '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải thông tin hồ sơ.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (authReady && user) {
      void loadData();
    }
  }, [authReady, user, loadData]);

  const handleSaveDisplayName = async () => {
    if (!user) return;
    setNotice(null);
    setError(null);
    const parsed = UpdateOwnProfileInputSchema.safeParse({
      displayName: displayNameInput.trim(),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Tên hiển thị không hợp lệ.');
      return;
    }

    setSavingName(true);
    try {
      if (profile) {
        await updateDoc(doc(db, FIRESTORE_COLLECTIONS.PROFILES, user.uid), {
          displayName: parsed.data.displayName,
          updatedAt: serverTimestamp(),
        });
      }
      await loadData();
      onProfileUpdated();
      setNotice('Đã cập nhật tên hiển thị công khai trên hồ sơ.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật tên hiển thị.');
    } finally {
      setSavingName(false);
    }
  };

  if (!authReady) {
    return <TableRowSkeleton rows={3} />;
  }

  if (!user) {
    return (
      <EmptyState
        icon={mode === 'privacy' ? <Shield className="w-6 h-6" /> : <UserIcon className="w-6 h-6" />}
        title={mode === 'privacy' ? 'Quyền riêng tư & Dữ liệu cá nhân' : 'Hồ sơ tài khoản FirstWork'}
        description="Đăng nhập để quản lý thông tin hiển thị công khai, huy hiệu xác minh và quyền kiểm soát dữ liệu theo Nghị định 13/2023/NĐ-CP."
        actionLabel="Đăng nhập ngay"
        onAction={onSignIn}
      />
    );
  }

  const tier = profile?.verificationTier ?? 0;

  return (
    <div className="space-y-6">
      {/* Segmented Header between /settings/profile and /settings/privacy */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            {mode === 'privacy' ? 'Quyền riêng tư & Dữ liệu cá nhân' : 'Hồ sơ & Hiển thị công khai'}
          </h1>
          <p className="text-sm text-slate-600">
            {mode === 'privacy'
              ? 'Kiểm tra dữ liệu định danh đã mask và thực hiện quyền xóa dữ liệu cá nhân theo Nghị định 13.'
              : 'Quản lý tên hiển thị, trạng thái xác minh và huy hiệu nhà tuyển dụng công khai.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('/settings/profile')}
            className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'profile'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Hồ sơ hiển thị
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/settings/privacy')}
            className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'privacy'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Quyền riêng tư
          </button>
        </div>
      </section>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-xl px-4 py-3 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-900 text-sm rounded-xl px-4 py-3">
          {error}
        </div>
      )}

      {mode === 'profile' ? (
        loading ? (
          <TableRowSkeleton rows={2} />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Editable Profile Card */}
            <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Thông tin tài khoản</h2>
                  <p className="text-xs text-slate-500">Email & trạng thái xác minh được bảo vệ bởi máy chủ</p>
                </div>
                <VerificationBadge
                  variant={
                    profile?.isSuspended
                      ? 'SUSPENDED'
                      : tier >= 3
                        ? 'TIER3'
                        : tier === 2
                          ? 'TIER2'
                          : 'UNVERIFIED'
                  }
                  label={`Cấp ${tier}/3`}
                />
              </div>

              <div className="space-y-4">
                <div>
                  <div className="text-xs font-medium text-slate-500">Email đăng nhập</div>
                  <div className="text-sm font-medium text-slate-900 mt-0.5">{user.email}</div>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-slate-700">
                    Tên hiển thị công khai *
                  </span>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.DISPLAY_NAME_MAX}
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                  />
                </label>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={savingName}
                    onClick={() => void handleSaveDisplayName()}
                    className="px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-lg min-h-[42px]"
                  >
                    {savingName ? 'Đang lưu...' : 'Lưu tên hiển thị'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/settings/verification')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg min-h-[42px]"
                  >
                    <ShieldCheck className="w-4 h-4 text-blue-600" />
                    Nâng cấp xác minh
                  </button>
                </div>
              </div>
            </section>

            {/* Public Employer Badge Preview */}
            <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
                <Eye className="w-4 h-4 text-blue-600" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Huy hiệu hiển thị trên tin tuyển dụng
                  </h2>
                  <p className="text-xs text-slate-500">
                    Luôn ẩn số CCCD, GPKD, SĐT và địa chỉ nội bộ khi hiển thị cho ứng viên
                  </p>
                </div>
              </div>

              {publicBadge ? (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {publicBadge.businessName ?? (displayNameInput || user.displayName || 'Tài khoản FirstWork')}
                    </span>
                    <VerificationBadge
                      variant={publicBadge.verificationTier >= 3 ? 'TIER3' : publicBadge.verificationTier === 2 ? 'TIER2' : 'UNVERIFIED'}
                      label={publicBadge.badgeLabel}
                    />
                  </div>
                  {publicBadge.industryCategory && (
                    <div className="text-xs text-slate-600">
                      Ngành nghề: <strong className="text-slate-900">{publicBadge.industryCategory}</strong>
                    </div>
                  )}
                  {publicBadge.publicDistrict && (
                    <div className="text-xs text-slate-600 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      Khu vực: {publicBadge.publicDistrict}
                    </div>
                  )}
                  {publicBadge.allowedJobCategories.length > 0 && (
                    <div className="text-xs text-slate-600">
                      Phạm vi vị trí: {publicBadge.allowedJobCategories.join(' · ')}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4">
                  Hoàn tất xác minh Cấp 1–3 để hiển thị huy hiệu tin cậy trên tin tuyển dụng của bạn.
                </div>
              )}
            </section>
          </div>
        )
      ) : (
        <PersonalDataPrivacySection
          user={user}
          refreshTrigger={privacyRefreshKey}
          onDataErased={(msg) => {
            setNotice(msg);
            setPrivacyRefreshKey((k) => k + 1);
            void loadData();
            onProfileUpdated();
          }}
        />
      )}
    </div>
  );
}
