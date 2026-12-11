import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  FileCheck2,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldOff,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { EmptyState, TableRowSkeleton } from '../components/ui/States.tsx';
import { VerificationBadge, type VerificationBadgeVariant } from '../components/ui/VerificationBadge.tsx';
import { getApiErrorMessage, safeFetchJson } from '../lib/http.ts';
import {
  AuditActionTypeSchema,
  type AdminAlert,
  type AuditActionType,
  type AuditLog,
  type JobPost,
  type JobRiskAssessment,
  type Profile,
  type VerificationDocument,
  type VerificationRequest,
} from '../types/verification.ts';

export type AdminSubtab = 'verifications' | 'jobs-moderation' | 'users' | 'audit-logs';

interface AdminDashboardPageProps {
  subtab: AdminSubtab;
  user: User | null;
  authReady: boolean;
  onNavigate: (path: string) => void;
  onSignOut: () => void;
}

interface AdminVerificationQueueItem {
  request: VerificationRequest & { submittedAt?: string | null; updatedAt?: string | null };
  profile: Profile | null;
  identityVerification: Record<string, unknown> | null;
  businessVerification: Record<string, unknown> | null;
  businessLocation: Record<string, unknown> | null;
  documents: (VerificationDocument & { createdAt?: string | null })[];
}

interface RiskQueueJobItem extends JobPost {
  riskAssessment: JobRiskAssessment | null;
}

interface AdminUserRow extends Profile {
  publishedJobCount: number;
}

interface SignedPreviewState {
  requestId: string;
  documentId: string;
  documentKind: string;
  signedUrl: string;
  expiresAt: string;
  auditLogId: string;
  mimeType: string;
}

const TIER2_ACTION_FIELDS: { key: string; label: string }[] = [
  { key: 'CCCD_FRONT', label: 'Ảnh mặt trước CCCD/Hộ chiếu' },
  { key: 'CCCD_BACK', label: 'Ảnh mặt sau CCCD' },
  { key: 'SELFIE_LIVENESS', label: 'Ảnh chân dung trực tiếp' },
  { key: 'fullName', label: 'Họ tên trên giấy tờ' },
  { key: 'maskedIdNumber', label: '4 số cuối giấy tờ' },
];

const TIER3_ACTION_FIELDS: { key: string; label: string }[] = [
  { key: 'STOREFRONT_PHOTO', label: 'Ảnh mặt tiền có bảng hiệu' },
  { key: 'INTERIOR_PHOTO', label: 'Ảnh không gian làm việc bên trong' },
  { key: 'BUSINESS_LICENSE', label: 'Giấy phép ĐKKD' },
  { key: 'AUTHORIZATION_LETTER', label: 'Giấy ủy quyền' },
  { key: 'businessName', label: 'Tên cửa hàng / doanh nghiệp' },
  { key: 'industryCategory', label: 'Lĩnh vực hoạt động' },
  { key: 'publicAddress', label: 'Địa chỉ hiển thị công khai' },
  { key: 'internalFullAddress', label: 'Địa chỉ chi tiết nội bộ' },
  { key: 'contactPhoneMasked', label: 'SĐT liên hệ cơ sở' },
];

function formatDateTime(value: unknown): string {
  if (!value || typeof value !== 'string') return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function mapStatusToVariant(status: string): VerificationBadgeVariant {
  if (status === 'APPROVED' || status === 'PUBLISHED' || status === 'TIER3_VERIFIED') return 'TIER3';
  if (status === 'TIER2_VERIFIED') return 'TIER2';
  if (status === 'PENDING' || status === 'PENDING_APPROVAL' || status === 'PENDING_MODERATION') {
    return 'PENDING';
  }
  if (status === 'ACTION_REQUIRED' || status === 'REVERIFY_REQUIRED' || status === 'HIDDEN_UNDER_REVIEW') {
    return 'ACTION_REQUIRED';
  }
  if (status === 'REJECTED' || status === 'SUSPENDED') return 'SUSPENDED';
  return 'UNVERIFIED';
}

export function AdminDashboardPage({
  subtab,
  user,
  authReady,
  onNavigate,
  onSignOut,
}: AdminDashboardPageProps) {
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [hasAdminAccess, setHasAdminAccess] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [syncingClaims, setSyncingClaims] = useState(false);

  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [cleanupLoading, setCleanupLoading] = useState(false);

  // Tab 1: Split-View Verifications
  const [verifications, setVerifications] = useState<AdminVerificationQueueItem[]>([]);
  const [verificationsLoading, setVerificationsLoading] = useState(false);
  const [verifTierFilter, setVerifTierFilter] = useState<'ALL' | '2' | '3'>('ALL');
  const [verifStatusFilter, setVerifStatusFilter] = useState<'ACTIVE_QUEUE' | 'PENDING' | 'ACTION_REQUIRED'>('ACTIVE_QUEUE');
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [signedPreview, setSignedPreview] = useState<SignedPreviewState | null>(null);
  const [signedLoadingDocId, setSignedLoadingDocId] = useState<string | null>(null);

  // Review state
  const [reviewAction, setReviewAction] = useState<'APPROVE' | 'REQUEST_INFO' | 'REJECT'>('APPROVE');
  const [reviewReason, setReviewReason] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewFields, setReviewFields] = useState<string[]>([]);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  // Tab 2: High-Risk Jobs
  const [riskAlerts, setRiskAlerts] = useState<AdminAlert[]>([]);
  const [riskJobs, setRiskJobs] = useState<RiskQueueJobItem[]>([]);
  const [riskLoading, setRiskLoading] = useState(false);
  const [jobModNotes, setJobModNotes] = useState<Record<string, string>>({});
  const [moderatingJobId, setModeratingJobId] = useState<string | null>(null);

  // Tab 3: Users & Revocation
  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [revokeTargetUid, setRevokeTargetUid] = useState<string | null>(null);
  const [revokeAction, setRevokeAction] = useState<'SUSPEND' | 'REVERIFY_REQUIRED' | 'UNSUSPEND'>('SUSPEND');
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeSubmitting, setRevokeSubmitting] = useState(false);

  // Tab 4: Audit Logs
  const [auditLogs, setAuditLogs] = useState<(AuditLog & { createdAt?: string })[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [filterActorId, setFilterActorId] = useState('');
  const [filterTargetUserId, setFilterTargetUserId] = useState('');
  const [filterActionType, setFilterActionType] = useState<'' | AuditActionType>('');
  const [filterFromDate, setFilterFromDate] = useState('');
  const [filterToDate, setFilterToDate] = useState('');

  const verifyAdminAccess = useCallback(async () => {
    if (!authReady) return;
    if (!user) {
      setHasAdminAccess(false);
      setAccessError('Bạn chưa đăng nhập. Khu vực này yêu cầu quyền Quản trị viên (isAdmin === true).');
      setCheckingAccess(false);
      return;
    }

    setCheckingAccess(true);
    setAccessError(null);
    try {
      const tokenResult = await user.getIdTokenResult();
      if (tokenResult.claims.isAdmin !== true) {
        setHasAdminAccess(false);
        setAccessError('HTTP 403 · Tài khoản hiện tại không có Custom Claim isAdmin === true.');
        return;
      }

      const res = await safeFetchJson('/api/admin/access-check', {
        headers: { Authorization: `Bearer ${tokenResult.token}` },
      });
      if (!res.ok) {
        setHasAdminAccess(false);
        setAccessError(
          getApiErrorMessage(res, `HTTP ${res.status} · Truy cập bị từ chối.`),
        );
        return;
      }

      setHasAdminAccess(true);
    } catch (error) {
      setHasAdminAccess(false);
      setAccessError(error instanceof Error ? error.message : 'Không thể xác thực quyền Admin.');
    } finally {
      setCheckingAccess(false);
    }
  }, [authReady, user]);

  useEffect(() => {
    void verifyAdminAccess();
  }, [verifyAdminAccess]);

  const handleRetrySyncClaims = async () => {
    if (!user) return;
    setSyncingClaims(true);
    setAccessError(null);
    try {
      const token = await user.getIdToken();
      const res = await safeFetchJson('/api/verification/sync-claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: 'Kiểm tra và đồng bộ quyền Admin trước khi vào /admin' }),
      });
      if (!res.ok) {
        throw new Error(getApiErrorMessage(res, 'Đồng bộ claims thất bại.'));
      }
      await user.getIdToken(true);
      await verifyAdminAccess();
    } catch (error) {
      setAccessError(error instanceof Error ? error.message : 'Đồng bộ claims thất bại.');
    } finally {
      setSyncingClaims(false);
    }
  };

  const loadVerifications = useCallback(async () => {
    if (!user || !hasAdminAccess) return;
    setVerificationsLoading(true);
    setBannerError(null);
    try {
      const token = await user.getIdToken();
      const params = new URLSearchParams({ status: verifStatusFilter });
      if (verifTierFilter !== 'ALL') params.set('tier', verifTierFilter);

      const res = await safeFetchJson<{ requests?: AdminVerificationQueueItem[] }>(
        `/api/admin/verifications?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (!res.ok || !res.data) {
        throw new Error(getApiErrorMessage(res, 'Không thể tải hàng đợi xác minh.'));
      }
      const items = res.data.requests ?? [];
      setVerifications(items);
      setSelectedRequestId((prev) =>
        prev && items.some((i) => i.request.requestId === prev)
          ? prev
          : (items[0]?.request.requestId ?? null),
      );
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : 'Lỗi tải hàng đợi xác minh.');
    } finally {
      setVerificationsLoading(false);
    }
  }, [user, hasAdminAccess, verifStatusFilter, verifTierFilter]);

  const loadRiskQueue = useCallback(async () => {
    if (!user || !hasAdminAccess) return;
    setRiskLoading(true);
    setBannerError(null);
    try {
      const token = await user.getIdToken();
      const res = await safeFetchJson<{
        alerts?: AdminAlert[];
        jobs?: RiskQueueJobItem[];
      }>('/api/admin/risk-queue', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok || !res.data) {
        throw new Error(getApiErrorMessage(res, 'Không thể tải hàng đợi rủi ro.'));
      }
      setRiskAlerts(res.data.alerts ?? []);
      setRiskJobs(res.data.jobs ?? []);
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : 'Lỗi tải hàng đợi rủi ro.');
    } finally {
      setRiskLoading(false);
    }
  }, [user, hasAdminAccess]);

  const loadUsers = useCallback(async () => {
    if (!user || !hasAdminAccess) return;
    setUsersLoading(true);
    setBannerError(null);
    try {
      const token = await user.getIdToken();
      const res = await safeFetchJson<{ users?: AdminUserRow[] }>('/api/admin/users', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok || !res.data) {
        throw new Error(getApiErrorMessage(res, 'Không thể tải danh sách tài khoản.'));
      }
      setUsersList(res.data.users ?? []);
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : 'Lỗi tải danh sách tài khoản.');
    } finally {
      setUsersLoading(false);
    }
  }, [user, hasAdminAccess]);

  const loadAuditLogs = useCallback(async () => {
    if (!user || !hasAdminAccess) return;
    setAuditLoading(true);
    setBannerError(null);
    try {
      const token = await user.getIdToken();
      const params = new URLSearchParams({ limit: '100' });
      if (filterActorId.trim()) params.set('actorId', filterActorId.trim());
      if (filterTargetUserId.trim()) params.set('targetUserId', filterTargetUserId.trim());
      if (filterActionType) params.set('actionType', filterActionType);
      if (filterFromDate) params.set('from', filterFromDate);
      if (filterToDate) params.set('to', filterToDate);

      const res = await safeFetchJson<{ logs?: (AuditLog & { createdAt?: string })[] }>(
        `/api/admin/audit-logs?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (!res.ok || !res.data) {
        throw new Error(getApiErrorMessage(res, 'Không thể tải Audit Logs.'));
      }
      setAuditLogs(res.data.logs ?? []);
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : 'Lỗi tải Audit Logs.');
    } finally {
      setAuditLoading(false);
    }
  }, [user, hasAdminAccess, filterActorId, filterTargetUserId, filterActionType, filterFromDate, filterToDate]);

  useEffect(() => {
    if (!hasAdminAccess) return;
    if (subtab === 'verifications') void loadVerifications();
    if (subtab === 'jobs-moderation') void loadRiskQueue();
    if (subtab === 'users') void loadUsers();
    if (subtab === 'audit-logs') void loadAuditLogs();
  }, [hasAdminAccess, subtab, loadVerifications, loadRiskQueue, loadUsers, loadAuditLogs]);

  const handleOpenSignedDocument = async (requestId: string, docItem: VerificationDocument) => {
    if (!user) return;
    setSignedLoadingDocId(docItem.documentId);
    setBannerError(null);
    setBannerMessage(null);
    try {
      const token = await user.getIdToken();
      const res = await safeFetchJson<{
        signedUrl?: string;
        expiresAt?: string;
        documentId?: string;
        documentKind?: string;
        auditLogId?: string;
      }>(`/api/admin/verifications/${requestId}/signed-url`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ documentId: docItem.documentId }),
      });
      if (!res.ok || !res.data || !res.data.signedUrl) {
        throw new Error(getApiErrorMessage(res, 'Không thể tạo Signed URL xem tài liệu.'));
      }
      const payload = res.data;
      const signedUrl = res.data.signedUrl;
      if (!signedUrl.startsWith('https://')) {
        throw new Error('Signed URL trả về không hợp lệ (yêu cầu giao thức https://).');
      }

      setSignedPreview({
        requestId,
        documentId: payload.documentId ?? docItem.documentId,
        documentKind: payload.documentKind ?? docItem.documentKind,
        signedUrl,
        expiresAt: payload.expiresAt ?? '',
        auditLogId: payload.auditLogId ?? '',
        mimeType: docItem.mimeType,
      });
      setBannerMessage(
        `Đã ghi Audit Log VIEW_SENSITIVE_DOCUMENT (${payload.auditLogId}) và tạo Signed URL hiệu lực 5 phút.`,
      );
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : 'Lỗi tạo Signed URL.');
    } finally {
      setSignedLoadingDocId(null);
    }
  };

  const handleRunOrphanCleanup = async () => {
    if (!user) return;
    setCleanupLoading(true);
    setBannerError(null);
    setBannerMessage(null);
    try {
      const token = await user.getIdToken();
      const res = await safeFetchJson<{
        deletedOrphanFilesCount?: number;
        purgedDocumentRecordsCount?: number;
        auditLogId?: string;
        storageScanNote?: string | null;
      }>('/api/internal/cron/cleanup-orphaned-kyc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ maxAgeDays: 7 }),
      });
      if (!res.ok || !res.data) {
        throw new Error(getApiErrorMessage(res, 'Không thể chạy cron dọn dẹp KYC mồ côi.'));
      }
      const payload = res.data;
      setBannerMessage(
        `Cron dọn dẹp KYC > 7 ngày hoàn tất: đã xóa ${payload.deletedOrphanFilesCount ?? 0} tệp mồ côi, cập nhật ${payload.purgedDocumentRecordsCount ?? 0} bản ghi PURGED (Audit Log: ${payload.auditLogId ?? '—'})${payload.storageScanNote ? ` · ${payload.storageScanNote}` : ''}.`,
      );
      if (subtab === 'verifications') void loadVerifications();
      if (subtab === 'audit-logs') void loadAuditLogs();
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : 'Lỗi dọn dẹp KYC mồ côi.');
    } finally {
      setCleanupLoading(false);
    }
  };

  const handleSubmitVerificationReview = async (requestId: string) => {
    if (!user) return;
    setReviewSubmitting(true);
    setBannerError(null);
    setBannerMessage(null);
    try {
      const token = await user.getIdToken();
      const res = await safeFetchJson<{
        status?: string;
        targetTier?: number;
        purgeResult?: { purgedCount: number; failedCount: number };
      }>(`/api/admin/verifications/${requestId}/review`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: reviewAction,
          reason: reviewReason.trim() || undefined,
          actionRequiredFields: reviewAction === 'REQUEST_INFO' ? reviewFields : [],
          notes: reviewNotes.trim() || undefined,
        }),
      });
      if (!res.ok || !res.data) {
        throw new Error(getApiErrorMessage(res, 'Không thể lưu quyết định kiểm duyệt.'));
      }
      const payload = res.data;

      const purgeInfo =
        reviewAction === 'APPROVE' || reviewAction === 'REJECT'
          ? ` · Đã xóa ${payload.purgeResult?.purgedCount ?? 0} ảnh giấy tờ gốc khỏi Storage.`
          : '';

      setBannerMessage(
        `Đã xử lý hồ sơ Cấp ${payload.targetTier} -> ${payload.status} và đồng bộ Custom Claims${purgeInfo}`,
      );
      setReviewReason('');
      setReviewNotes('');
      setReviewFields([]);
      setSignedPreview(null);
      await loadVerifications();
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : 'Lỗi kiểm duyệt hồ sơ.');
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleModerateJob = async (jobId: string, action: 'APPROVE' | 'REJECT') => {
    if (!user) return;
    setModeratingJobId(jobId);
    setBannerError(null);
    setBannerMessage(null);
    try {
      const token = await user.getIdToken();
      const note = jobModNotes[jobId]?.trim();
      const res = await safeFetchJson<{ status?: string }>(`/api/admin/jobs/${jobId}/moderate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action,
          reason: note && note.length >= 5 ? note : undefined,
        }),
      });
      if (!res.ok) throw new Error(getApiErrorMessage(res, 'Không thể xử lý bài đăng.'));

      setBannerMessage(`Đã cập nhật bài đăng ${jobId} -> ${res.data?.status ?? action}.`);
      await loadRiskQueue();
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : 'Lỗi kiểm duyệt bài đăng.');
    } finally {
      setModeratingJobId(null);
    }
  };

  const handleSubmitUserRevoke = async (userId: string) => {
    if (!user) return;
    setRevokeSubmitting(true);
    setBannerError(null);
    setBannerMessage(null);
    try {
      const token = await user.getIdToken();
      const res = await safeFetchJson<{
        action?: string;
        cascadedSuspendedJobsCount?: number;
      }>(`/api/admin/users/${userId}/revoke`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: revokeAction,
          reason: revokeReason.trim(),
        }),
      });
      if (!res.ok) {
        throw new Error(getApiErrorMessage(res, 'Không thể cập nhật trạng thái tài khoản.'));
      }

      setBannerMessage(
        `Đã thực thi ${res.data?.action ?? revokeAction} cho tài khoản ${userId}. Cascade: ${res.data?.cascadedSuspendedJobsCount ?? 0} tin PUBLISHED -> SUSPENDED.`,
      );
      setRevokeTargetUid(null);
      setRevokeReason('');
      await loadUsers();
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : 'Lỗi thu hồi quyền tài khoản.');
    } finally {
      setRevokeSubmitting(false);
    }
  };

  if (!authReady || checkingAccess) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-md w-full text-sm text-slate-600 text-center">
          Đang xác thực Custom Claim <span className="font-mono">isAdmin === true</span>...
        </div>
      </div>
    );
  }

  if (!hasAdminAccess) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 max-w-lg w-full space-y-5">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-red-700" />
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-mono font-semibold text-red-700">HTTP 403 · ACCESS DENIED</p>
              <h1 className="text-xl font-bold text-slate-900">
                Khu vực Quản trị FirstWork Admin
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                {accessError ||
                  'Khu vực /admin tách biệt hoàn toàn với người dùng thường và yêu cầu Custom Claim isAdmin === true.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/jobs')}
              className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg min-h-[44px]"
            >
              Về trang Khám phá việc
            </button>
            {user && (
              <button
                type="button"
                disabled={syncingClaims}
                onClick={handleRetrySyncClaims}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 min-h-[44px]"
              >
                <RefreshCw className={`w-4 h-4 ${syncingClaims ? 'animate-spin' : ''}`} />
                Đồng bộ Claims & Thử lại
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const selectedItem =
    verifications.find((item) => item.request.requestId === selectedRequestId) ?? verifications[0] ?? null;

  const adminNavItems = [
    { id: 'verifications' as const, path: '/admin/verifications', label: 'Duyệt hồ sơ KYC/KYB', icon: FileCheck2 },
    { id: 'jobs-moderation' as const, path: '/admin/jobs-moderation', label: 'Kiểm duyệt rủi ro', icon: AlertTriangle },
    { id: 'users' as const, path: '/admin/users', label: 'Tài khoản & Thu hồi', icon: ShieldOff },
    { id: 'audit-logs' as const, path: '/admin/audit-logs', label: 'Audit Logs', icon: ShieldAlert },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Dedicated Desktop Left Admin Sidebar (completely separate layout from regular user AppShell) */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-slate-900 text-slate-100 min-h-screen sticky top-0 p-4 justify-between">
        <div className="space-y-6">
          <div className="px-2 pt-1 space-y-1">
            <div className="flex items-center gap-2 text-base font-bold text-white">
              <ShieldAlert className="w-5 h-5 text-blue-400" />
              <span>FirstWork Admin</span>
            </div>
            <p className="text-[11px] font-mono text-slate-400 truncate">
              {user?.email ?? 'isAdmin === true'}
            </p>
          </div>

          <nav className="space-y-1">
            {adminNavItems.map((item) => {
              const Icon = item.icon;
              const active = subtab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.path)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors text-left ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 pt-4 border-t border-slate-800">
          <button
            type="button"
            onClick={() => onNavigate('/jobs')}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 rounded-lg"
          >
            <ArrowLeft className="w-4 h-4" />
            Quay về giao diện Marketplace
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-red-300 hover:bg-slate-800 rounded-lg"
          >
            <LogOut className="w-4 h-4" />
            Đăng xuất Admin
          </button>
        </div>
      </aside>

      {/* Main Admin Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Admin Header + Horizontal Navigation */}
        <header className="lg:hidden sticky top-0 z-30 bg-slate-900 text-white px-3 py-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold">
              <ShieldAlert className="w-4 h-4 text-blue-400" />
              <span>FirstWork Admin</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/jobs')}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 rounded-lg min-h-[36px]"
            >
              Thoát Admin
            </button>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {adminNavItems.map((item) => {
              const active = subtab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.path)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 min-h-[36px] ${
                    active ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </header>

        <main className="max-w-[1320px] w-full mx-auto px-3 sm:px-6 py-6 space-y-6">
          {/* Top Bar Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="space-y-0.5">
              <h1 className="text-xl font-bold text-slate-900">
                {adminNavItems.find((n) => n.id === subtab)?.label}
              </h1>
              <p className="text-xs text-slate-500">
                Mọi thao tác mở giấy tờ ký Signed URL 5 phút đều được ghi nhận ngay vào audit_logs.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={cleanupLoading}
                onClick={() => void handleRunOrphanCleanup()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg min-h-[40px]"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {cleanupLoading ? 'Đang dọn dẹp...' : 'Dọn KYC mồ côi (> 7 ngày)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (subtab === 'verifications') void loadVerifications();
                  if (subtab === 'jobs-moderation') void loadRiskQueue();
                  if (subtab === 'users') void loadUsers();
                  if (subtab === 'audit-logs') void loadAuditLogs();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg min-h-[40px]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Làm mới
              </button>
            </div>
          </div>

          {bannerMessage && (
            <div className="flex items-start gap-2.5 text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{bannerMessage}</span>
            </div>
          )}

          {bannerError && (
            <div className="flex items-start gap-2.5 text-sm text-red-900 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{bannerError}</span>
            </div>
          )}

          {/* TAB 1: SPLIT-VIEW VERIFICATIONS (/admin/verifications) */}
          {subtab === 'verifications' && (
            <section className="space-y-4">
              {/* Filter Bar */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-xs font-medium text-slate-600 flex items-center gap-2">
                    Cấp độ:
                    <select
                      value={verifTierFilter}
                      onChange={(e) => setVerifTierFilter(e.target.value as 'ALL' | '2' | '3')}
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg min-h-[36px]"
                    >
                      <option value="ALL">Tất cả (Cấp 2 & Cấp 3)</option>
                      <option value="2">Cấp 2 · Cá nhân</option>
                      <option value="3">Cấp 3 · Doanh nghiệp</option>
                    </select>
                  </label>

                  <label className="text-xs font-medium text-slate-600 flex items-center gap-2">
                    Trạng thái:
                    <select
                      value={verifStatusFilter}
                      onChange={(e) =>
                        setVerifStatusFilter(
                          e.target.value as 'ACTIVE_QUEUE' | 'PENDING' | 'ACTION_REQUIRED',
                        )
                      }
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg min-h-[36px]"
                    >
                      <option value="ACTIVE_QUEUE">PENDING + ACTION_REQUIRED</option>
                      <option value="PENDING">Chỉ PENDING</option>
                      <option value="ACTION_REQUIRED">Chỉ ACTION_REQUIRED</option>
                    </select>
                  </label>
                </div>

                <div className="text-xs text-slate-500 tabular-nums">
                  {verificationsLoading ? 'Đang tải...' : `${verifications.length} hồ sơ chờ xử lý`}
                </div>
              </div>

              {verificationsLoading ? (
                <TableRowSkeleton rows={4} />
              ) : verifications.length === 0 ? (
                <EmptyState
                  icon={<FileCheck2 className="w-6 h-6" />}
                  title="Hàng đợi xác minh đang trống"
                  description="Hiện không có hồ sơ Cấp 2 hoặc Cấp 3 nào đang ở trạng thái PENDING hay ACTION_REQUIRED."
                  actionLabel="Tải lại hàng đợi"
                  onAction={() => void loadVerifications()}
                />
              ) : (
                <div className="space-y-4">
                  {/* Horizontal Queue Selector Strip */}
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {verifications.map((item) => {
                      const req = item.request;
                      const isSelected = selectedItem?.request.requestId === req.requestId;
                      return (
                        <button
                          key={req.requestId}
                          type="button"
                          onClick={() => {
                            setSelectedRequestId(req.requestId);
                            setSignedPreview(null);
                            setReviewAction('APPROVE');
                            setReviewReason('');
                            setReviewNotes('');
                            setReviewFields([]);
                          }}
                          className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors shrink-0 min-w-[220px] space-y-1 ${
                            isSelected
                              ? 'bg-blue-50 border-blue-600 ring-1 ring-blue-600'
                              : 'bg-white border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-slate-900">
                              {req.targetTier === 3 ? 'Cấp 3 · KYB' : 'Cấp 2 · KYC'}
                            </span>
                            <VerificationBadge
                              variant={mapStatusToVariant(req.status)}
                              label={req.status}
                            />
                          </div>
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {item.profile?.displayName ?? req.userId}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 truncate">
                            {req.requestId}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* SPLIT VIEW: Left = Declared Data & Review Controls | Right = Signed URL Document Viewer */}
                  {selectedItem && (
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                      {/* LEFT PANEL: Declared Metadata & Review Actions */}
                      <section className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <VerificationBadge
                                variant={selectedItem.request.targetTier === 3 ? 'TIER3' : 'TIER2'}
                                label={
                                  selectedItem.request.targetTier === 3
                                    ? 'Hồ sơ Doanh nghiệp Cấp 3'
                                    : 'Hồ sơ Cá nhân Cấp 2'
                                }
                              />
                              <VerificationBadge
                                variant={mapStatusToVariant(selectedItem.request.status)}
                                label={selectedItem.request.status}
                              />
                            </div>
                            <h2 className="text-base font-bold text-slate-900">
                              {selectedItem.profile?.displayName ?? 'Người dùng FirstWork'}
                            </h2>
                            <p className="text-xs text-slate-500 tabular-nums">
                              {selectedItem.profile?.email ?? selectedItem.request.userId} · Nộp lúc:{' '}
                              {formatDateTime(
                                selectedItem.request.submittedAt ?? selectedItem.request.updatedAt,
                              )}
                            </p>
                          </div>
                        </div>

                        {selectedItem.request.targetTier !== 3 && selectedItem.identityVerification && (
                          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                            <div className="font-semibold text-slate-900">
                              Thông tin định danh (Đã mask theo NĐ 13)
                            </div>
                            <div className="grid grid-cols-2 gap-y-1.5 text-slate-600">
                              <span>Họ và tên:</span>
                              <span className="font-semibold text-slate-900">
                                {String(selectedItem.identityVerification.fullName ?? '—')}
                              </span>
                              <span>Loại & Số giấy tờ:</span>
                              <span className="font-mono text-slate-900">
                                {String(selectedItem.identityVerification.documentType ?? '')}{' '}
                                {String(selectedItem.identityVerification.maskedIdNumber ?? '')}
                              </span>
                              <span>Ngày sinh (masked):</span>
                              <span className="font-mono text-slate-900">
                                {String(selectedItem.identityVerification.dateOfBirthMasked ?? '—')}
                              </span>
                              <span>Quốc tịch:</span>
                              <span className="text-slate-900">
                                {String(selectedItem.identityVerification.nationality ?? '—')}
                              </span>
                            </div>
                          </div>
                        )}

                        {selectedItem.request.targetTier === 3 && selectedItem.businessVerification && (
                          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                            <div className="font-semibold text-slate-900">
                              Thông tin Doanh nghiệp / Cửa hàng
                            </div>
                            <div className="grid grid-cols-2 gap-y-1.5 text-slate-600">
                              <span>Tên cơ sở:</span>
                              <span className="font-semibold text-slate-900">
                                {String(selectedItem.businessVerification.businessName ?? '—')}
                              </span>
                              <span>Loại hình & Vai trò:</span>
                              <span className="text-slate-900">
                                {String(selectedItem.businessVerification.entityType ?? '')} ·{' '}
                                {String(selectedItem.businessVerification.submitterRole ?? '')}
                              </span>
                              <span>Ngành nghề:</span>
                              <span className="text-slate-900">
                                {String(selectedItem.businessVerification.industryCategory ?? '—')}
                              </span>
                              <span>Địa chỉ công khai:</span>
                              <span className="text-slate-900">
                                {String(selectedItem.businessLocation?.publicAddress ?? '—')}
                              </span>
                              <span>Địa chỉ nội bộ:</span>
                              <span className="text-slate-900">
                                {String(selectedItem.businessLocation?.internalFullAddress ?? '—')}
                              </span>
                            </div>
                          </div>
                        )}

                        {selectedItem.request.rejectionReason && (
                          <div className="text-xs text-orange-900 bg-orange-50 border border-orange-200 rounded-lg px-3.5 py-2.5">
                            Ghi chú yêu cầu trước đó: {selectedItem.request.rejectionReason}
                          </div>
                        )}

                        {/* Review Decision Form */}
                        <div className="pt-2 border-t border-slate-100 space-y-4">
                          <div className="text-xs font-semibold text-slate-800">
                            Quyết định kiểm duyệt
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            {(
                              [
                                { id: 'APPROVE', label: 'Phê duyệt', activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                                { id: 'REQUEST_INFO', label: 'Bổ sung', activeCls: 'bg-orange-600 text-white border-orange-600' },
                                { id: 'REJECT', label: 'Từ chối', activeCls: 'bg-red-600 text-white border-red-600' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setReviewAction(opt.id)}
                                className={`py-2 px-3 text-xs font-semibold rounded-lg border transition-colors min-h-[40px] ${
                                  reviewAction === opt.id
                                    ? opt.activeCls
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>

                          {reviewAction === 'REQUEST_INFO' && (
                            <div className="space-y-2">
                              <div className="text-xs font-medium text-slate-700">
                                Chọn chính xác mục yêu cầu bổ sung (bắt buộc):
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {(selectedItem.request.targetTier === 3
                                  ? TIER3_ACTION_FIELDS
                                  : TIER2_ACTION_FIELDS
                                ).map((field) => {
                                  const checked = reviewFields.includes(field.key);
                                  return (
                                    <label
                                      key={field.key}
                                      className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) => {
                                          if (e.target.checked) {
                                            setReviewFields((prev) => [...prev, field.key]);
                                          } else {
                                            setReviewFields((prev) =>
                                              prev.filter((k) => k !== field.key),
                                            );
                                          }
                                        }}
                                      />
                                      <span>{field.label}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <label className="space-y-1 block">
                            <span className="text-xs font-medium text-slate-700">
                              Lý do phản hồi người dùng{' '}
                              {reviewAction === 'APPROVE' ? '(tùy chọn)' : '(bắt buộc ≥ 5 ký tự)'}
                            </span>
                            <input
                              type="text"
                              value={reviewReason}
                              onChange={(e) => setReviewReason(e.target.value)}
                              placeholder="Ví dụ: Ảnh mặt trước bị lóa, vui lòng chụp lại rõ góc cạnh."
                              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg min-h-[40px]"
                            />
                          </label>

                          <label className="space-y-1 block">
                            <span className="text-xs font-medium text-slate-700">
                              Ghi chú nội bộ Moderation Log (tùy chọn)
                            </span>
                            <input
                              type="text"
                              value={reviewNotes}
                              onChange={(e) => setReviewNotes(e.target.value)}
                              placeholder="Lưu vết kiểm duyệt nội bộ"
                              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg min-h-[40px]"
                            />
                          </label>

                          <button
                            type="button"
                            disabled={reviewSubmitting}
                            onClick={() =>
                              void handleSubmitVerificationReview(selectedItem.request.requestId)
                            }
                            className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg transition-colors min-h-[44px]"
                          >
                            {reviewSubmitting
                              ? 'Đang xử lý...'
                              : `Xác nhận ${reviewAction}${
                                  reviewAction !== 'REQUEST_INFO' ? ' & Xóa ảnh gốc' : ''
                                }`}
                          </button>
                        </div>
                      </section>

                      {/* RIGHT PANEL: Signed URL 5-Minute Private Document Viewer */}
                      <section className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                          <div>
                            <h3 className="text-sm font-bold text-slate-900">
                              Tài liệu riêng tư & Signed URL (5 phút)
                            </h3>
                            <p className="text-xs text-slate-500">
                              Bấm "Mở xem (5 phút)" để ký URL tạm thời và ghi audit log truy cập.
                            </p>
                          </div>
                          <span className="text-[11px] font-mono text-slate-500">
                            {selectedItem.documents.length} tệp
                          </span>
                        </div>

                        {selectedItem.documents.length === 0 ? (
                          <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-6 text-center">
                            Không có tệp đính kèm trong hồ sơ này.
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {selectedItem.documents.map((docItem) => (
                              <div
                                key={docItem.documentId}
                                className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-mono font-semibold text-slate-900 truncate">
                                    {docItem.documentKind}
                                  </div>
                                  <div className="text-[11px] text-slate-500 tabular-nums">
                                    {docItem.mimeType} · {(docItem.fileSizeBytes / 1024).toFixed(1)} KB ·{' '}
                                    {docItem.purgeStatus}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  disabled={
                                    signedLoadingDocId === docItem.documentId ||
                                    docItem.purgeStatus === 'PURGED'
                                  }
                                  onClick={() =>
                                    void handleOpenSignedDocument(
                                      selectedItem.request.requestId,
                                      docItem,
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-40 border border-blue-200 rounded-lg whitespace-nowrap shrink-0"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  {signedLoadingDocId === docItem.documentId
                                    ? 'Đang ký...'
                                    : docItem.purgeStatus === 'PURGED'
                                      ? 'Đã xóa'
                                      : 'Mở xem (5 phút)'}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {signedPreview ? (
                          <div className="border border-emerald-200 bg-emerald-50/40 rounded-xl p-3.5 space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-0.5">
                                <div className="text-[11px] font-mono font-semibold text-emerald-800">
                                  SIGNED URL HIỆU LỰC 5 PHÚT · AUDIT: {signedPreview.auditLogId}
                                </div>
                                <div className="text-xs text-slate-600 tabular-nums">
                                  {signedPreview.documentKind} · Hết hạn:{' '}
                                  {formatDateTime(signedPreview.expiresAt)}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setSignedPreview(null)}
                                className="p-1 text-slate-500 hover:text-slate-900 rounded"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>

                            {signedPreview.signedUrl.startsWith('https://') ? (
                              signedPreview.mimeType.startsWith('image/') ? (
                                <div className="bg-slate-900/5 border border-slate-200 rounded-lg p-2 flex items-center justify-center max-h-[420px] overflow-auto">
                                  <img
                                    src={signedPreview.signedUrl}
                                    alt={signedPreview.documentKind}
                                    className="max-h-[390px] w-auto object-contain rounded"
                                  />
                                </div>
                              ) : (
                                <a
                                  href={signedPreview.signedUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                                >
                                  Mở tài liệu trong tab mới
                                </a>
                              )
                            ) : (
                              <div className="text-xs text-red-700">
                                URL tài liệu không đạt chuẩn https:// an toàn.
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
                            Chọn một tài liệu phía trên và bấm <strong>"Mở xem (5 phút)"</strong> để đối chiếu trực tiếp tại đây.
                          </div>
                        )}
                      </section>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* TAB 2: HIGH-RISK JOBS MODERATION (/admin/jobs-moderation) */}
          {subtab === 'jobs-moderation' && (
            <section className="space-y-5">
              {riskAlerts.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Cảnh báo tự động từ Risk Engine & Cộng đồng ({riskAlerts.length})
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {riskAlerts.slice(0, 6).map((alert) => (
                      <div
                        key={alert.alertId}
                        className="border border-slate-200 bg-slate-50 rounded-xl p-3.5 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-red-700">
                            {alert.severity} · {alert.alertType}
                          </span>
                          <VerificationBadge
                            variant={mapStatusToVariant(alert.status)}
                            label={alert.status}
                          />
                        </div>
                        <p className="text-slate-700">{alert.summary}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {riskLoading ? (
                <TableRowSkeleton rows={4} />
              ) : riskJobs.length === 0 ? (
                <EmptyState
                  icon={<AlertTriangle className="w-6 h-6" />}
                  title="Không có tin tuyển dụng rủi ro cao"
                  description="Tất cả tin tuyển dụng có điểm rủi ro > 25 hoặc bị cộng đồng báo cáo đã được xử lý xong."
                  actionLabel="Làm mới hàng đợi"
                  onAction={() => void loadRiskQueue()}
                />
              ) : (
                <div className="space-y-4">
                  {riskJobs.map((job) => {
                    const triggeredRules = job.riskAssessment?.triggeredRules ?? [];
                    return (
                      <article
                        key={job.jobId}
                        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <VerificationBadge
                                variant={mapStatusToVariant(job.status)}
                                label={job.status}
                              />
                              <span className="px-2.5 py-0.5 text-[11px] font-mono font-semibold bg-red-50 text-red-700 border border-red-200 rounded-md tabular-nums">
                                Risk Score: {job.riskScore ?? 0}/100
                              </span>
                              <span className="text-xs text-slate-500 tabular-nums">
                                Báo cáo: {job.distinctReporterCount}/3
                              </span>
                            </div>
                            <h3 className="text-base font-bold text-slate-900">{job.title}</h3>
                            <p className="text-xs text-slate-500">
                              {job.jobCategory} · {job.workplaceType} ·{' '}
                              <span className="font-mono font-semibold text-slate-800 tabular-nums">
                                {job.hourlyWageVnd.toLocaleString('vi-VN')} đ/giờ
                              </span>
                            </p>
                          </div>
                          <span className="text-xs font-mono text-slate-400">{job.jobId}</span>
                        </div>

                        <p className="text-sm text-slate-700 leading-relaxed">{job.description}</p>

                        {triggeredRules.length > 0 && (
                          <div className="bg-orange-50 border border-orange-200 rounded-xl p-3.5 space-y-2">
                            <div className="text-xs font-semibold text-orange-900">
                              Các quy tắc rủi ro kích hoạt ({triggeredRules.length})
                            </div>
                            <ul className="space-y-1 text-xs text-orange-950">
                              {triggeredRules.map((rule) => (
                                <li key={rule.ruleCode} className="flex items-start gap-2">
                                  <span className="font-mono font-semibold shrink-0 tabular-nums">
                                    +{rule.points}đ [{rule.ruleCode}]
                                  </span>
                                  <span>{rule.reason}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2 border-t border-slate-100">
                          <input
                            type="text"
                            value={jobModNotes[job.jobId] ?? ''}
                            onChange={(e) =>
                              setJobModNotes((prev) => ({ ...prev, [job.jobId]: e.target.value }))
                            }
                            placeholder="Ghi chú quyết định kiểm duyệt (tùy chọn, ≥ 5 ký tự nếu nhập)"
                            className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg min-h-[40px]"
                          />
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={moderatingJobId === job.jobId}
                              onClick={() => void handleModerateJob(job.jobId, 'APPROVE')}
                              className="flex-1 sm:flex-none px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg min-h-[40px]"
                            >
                              Duyệt hiển thị
                            </button>
                            <button
                              type="button"
                              disabled={moderatingJobId === job.jobId}
                              onClick={() => void handleModerateJob(job.jobId, 'REJECT')}
                              className="flex-1 sm:flex-none px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg min-h-[40px]"
                            >
                              Từ chối bài
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* TAB 3: USERS & CASCADE REVOCATION (/admin/users) */}
          {subtab === 'users' && (
            <section className="space-y-4">
              {usersLoading ? (
                <TableRowSkeleton rows={5} />
              ) : usersList.length === 0 ? (
                <EmptyState
                  icon={<ShieldOff className="w-6 h-6" />}
                  title="Chưa có hồ sơ người dùng"
                  description="Danh sách tài khoản người dùng trên hệ thống sẽ xuất hiện tại đây."
                />
              ) : (
                <>
                  {/* Desktop Table (>= lg) */}
                  <div className="hidden lg:block bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                          <th className="py-3.5 px-4">Tài khoản</th>
                          <th className="py-3.5 px-4">Tier</th>
                          <th className="py-3.5 px-4">Trạng thái</th>
                          <th className="py-3.5 px-4">Tin PUBLISHED</th>
                          <th className="py-3.5 px-4 text-right">Hành động & Cascade</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {usersList.map((u) => {
                          const isSelf = u.userId === user?.uid;
                          const isExpanded = revokeTargetUid === u.userId;
                          return (
                            <tr key={u.userId} className="align-top hover:bg-slate-50/70">
                              <td className="py-3.5 px-4">
                                <div className="font-semibold text-slate-900">{u.displayName}</div>
                                <div className="text-xs text-slate-500">{u.email}</div>
                                <div className="text-[11px] font-mono text-slate-400">{u.userId}</div>
                              </td>
                              <td className="py-3.5 px-4 font-mono text-xs font-semibold tabular-nums">
                                Cấp {u.verificationTier}
                              </td>
                              <td className="py-3.5 px-4 space-y-1">
                                <VerificationBadge
                                  variant={mapStatusToVariant(u.overallStatus)}
                                  label={u.overallStatus}
                                />
                                {u.suspensionReason && (
                                  <div className="text-xs text-red-700 max-w-xs">
                                    {u.suspensionReason}
                                  </div>
                                )}
                              </td>
                              <td className="py-3.5 px-4 font-mono text-xs tabular-nums">
                                {u.publishedJobCount} tin
                              </td>
                              <td className="py-3.5 px-4 text-right space-y-2">
                                <div className="flex justify-end flex-wrap gap-2">
                                  {u.isSuspended ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRevokeTargetUid(isExpanded ? null : u.userId);
                                        setRevokeAction('UNSUSPEND');
                                        setRevokeReason('');
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg"
                                    >
                                      <UserCheck className="w-3.5 h-3.5" />
                                      Mở khóa
                                    </button>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isSelf}
                                        onClick={() => {
                                          setRevokeTargetUid(isExpanded ? null : u.userId);
                                          setRevokeAction('REVERIFY_REQUIRED');
                                          setRevokeReason('');
                                        }}
                                        className="px-2.5 py-1.5 text-xs font-medium text-orange-800 bg-orange-50 border border-orange-200 hover:bg-orange-100 disabled:opacity-40 rounded-lg"
                                      >
                                        Yêu cầu xác minh lại
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isSelf}
                                        onClick={() => {
                                          setRevokeTargetUid(isExpanded ? null : u.userId);
                                          setRevokeAction('SUSPEND');
                                          setRevokeReason('');
                                        }}
                                        className="px-2.5 py-1.5 text-xs font-medium text-red-800 bg-red-50 border border-red-200 hover:bg-red-100 disabled:opacity-40 rounded-lg"
                                      >
                                        Tạm khóa
                                      </button>
                                    </>
                                  )}
                                </div>

                                {isExpanded && (
                                  <div className="text-left bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2 max-w-md ml-auto">
                                    <div className="text-xs font-semibold text-slate-800">
                                      {revokeAction === 'SUSPEND'
                                        ? `Tạm khóa & Cascade ${u.publishedJobCount} tin PUBLISHED -> SUSPENDED`
                                        : revokeAction === 'REVERIFY_REQUIRED'
                                          ? `Hạ cấp về Cấp 1 & Cascade ${u.publishedJobCount} tin PUBLISHED -> SUSPENDED`
                                          : 'Mở khóa tài khoản'}
                                    </div>
                                    <input
                                      type="text"
                                      value={revokeReason}
                                      onChange={(e) => setRevokeReason(e.target.value)}
                                      placeholder="Nhập lý do bắt buộc (≥ 5 ký tự)"
                                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                                    />
                                    <div className="flex justify-end gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setRevokeTargetUid(null)}
                                        className="px-2.5 py-1 text-xs text-slate-600"
                                      >
                                        Hủy
                                      </button>
                                      <button
                                        type="button"
                                        disabled={revokeSubmitting || revokeReason.trim().length < 5}
                                        onClick={() => void handleSubmitUserRevoke(u.userId)}
                                        className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md"
                                      >
                                        {revokeSubmitting ? 'Đang thực thi...' : 'Xác nhận'}
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Stacked Cards (< lg) */}
                  <div className="lg:hidden space-y-3">
                    {usersList.map((u) => {
                      const isSelf = u.userId === user?.uid;
                      const isExpanded = revokeTargetUid === u.userId;
                      return (
                        <article
                          key={u.userId}
                          className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-sm text-slate-900 truncate">
                                {u.displayName}
                              </div>
                              <div className="text-xs text-slate-500 truncate">{u.email}</div>
                            </div>
                            <VerificationBadge
                              variant={mapStatusToVariant(u.overallStatus)}
                              label={`Cấp ${u.verificationTier}`}
                            />
                          </div>
                          <div className="text-xs text-slate-600 tabular-nums">
                            Trạng thái: <strong>{u.overallStatus}</strong> · Tin đang hiển thị:{' '}
                            <strong>{u.publishedJobCount}</strong>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {u.isSuspended ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setRevokeTargetUid(isExpanded ? null : u.userId);
                                  setRevokeAction('UNSUSPEND');
                                  setRevokeReason('');
                                }}
                                className="flex-1 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg min-h-[40px]"
                              >
                                Mở khóa tài khoản
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={isSelf}
                                  onClick={() => {
                                    setRevokeTargetUid(isExpanded ? null : u.userId);
                                    setRevokeAction('REVERIFY_REQUIRED');
                                    setRevokeReason('');
                                  }}
                                  className="flex-1 py-2 text-xs font-medium text-orange-800 bg-orange-50 border border-orange-200 rounded-lg disabled:opacity-40 min-h-[40px]"
                                >
                                  Xác minh lại
                                </button>
                                <button
                                  type="button"
                                  disabled={isSelf}
                                  onClick={() => {
                                    setRevokeTargetUid(isExpanded ? null : u.userId);
                                    setRevokeAction('SUSPEND');
                                    setRevokeReason('');
                                  }}
                                  className="flex-1 py-2 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-lg disabled:opacity-40 min-h-[40px]"
                                >
                                  Tạm khóa
                                </button>
                              </>
                            )}
                          </div>
                          {isExpanded && (
                            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                              <input
                                type="text"
                                value={revokeReason}
                                onChange={(e) => setRevokeReason(e.target.value)}
                                placeholder="Lý do bắt buộc (≥ 5 ký tự)"
                                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg min-h-[40px]"
                              />
                              <button
                                type="button"
                                disabled={revokeSubmitting || revokeReason.trim().length < 5}
                                onClick={() => void handleSubmitUserRevoke(u.userId)}
                                className="w-full py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg min-h-[40px]"
                              >
                                {revokeSubmitting ? 'Đang thực thi...' : `Xác nhận ${revokeAction}`}
                              </button>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </>
              )}
            </section>
          )}

          {/* TAB 4: READ-ONLY AUDIT LOGS (/admin/audit-logs) */}
          {subtab === 'audit-logs' && (
            <section className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadAuditLogs();
                }}
                className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
              >
                <label className="space-y-1 block">
                  <span className="text-xs font-medium text-slate-600">Actor ID</span>
                  <input
                    type="text"
                    value={filterActorId}
                    onChange={(e) => setFilterActorId(e.target.value)}
                    placeholder="Lọc theo UID"
                    className="w-full px-2.5 py-2 text-xs font-mono border border-slate-200 rounded-lg min-h-[40px]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs font-medium text-slate-600">Target User ID</span>
                  <input
                    type="text"
                    value={filterTargetUserId}
                    onChange={(e) => setFilterTargetUserId(e.target.value)}
                    placeholder="Lọc theo UID"
                    className="w-full px-2.5 py-2 text-xs font-mono border border-slate-200 rounded-lg min-h-[40px]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs font-medium text-slate-600">Hành động</span>
                  <select
                    value={filterActionType}
                    onChange={(e) => setFilterActionType(e.target.value as '' | AuditActionType)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white min-h-[40px]"
                  >
                    <option value="">Tất cả</option>
                    {AuditActionTypeSchema.options.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs font-medium text-slate-600">Từ ngày</span>
                  <input
                    type="date"
                    value={filterFromDate}
                    onChange={(e) => setFilterFromDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg min-h-[40px]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs font-medium text-slate-600">Đến ngày</span>
                  <input
                    type="date"
                    value={filterToDate}
                    onChange={(e) => setFilterToDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg min-h-[40px]"
                  />
                </label>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg min-h-[40px]"
                >
                  <Search className="w-3.5 h-3.5" />
                  Lọc nhật ký
                </button>
              </form>

              {auditLoading ? (
                <TableRowSkeleton rows={5} />
              ) : auditLogs.length === 0 ? (
                <EmptyState
                  icon={<ShieldAlert className="w-6 h-6" />}
                  title="Không tìm thấy bản ghi Audit Log"
                  description="Thử thay đổi bộ lọc Actor ID, loại hành động hoặc khoảng thời gian để tra cứu lại."
                  actionLabel="Tải lại toàn bộ"
                  onAction={() => {
                    setFilterActorId('');
                    setFilterTargetUserId('');
                    setFilterActionType('');
                    setFilterFromDate('');
                    setFilterToDate('');
                  }}
                />
              ) : (
                <>
                  {/* Desktop Audit Table */}
                  <div className="hidden lg:block bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                          <th className="py-3.5 px-4">Thời gian</th>
                          <th className="py-3.5 px-4">Hành động</th>
                          <th className="py-3.5 px-4">Actor</th>
                          <th className="py-3.5 px-4">Target User</th>
                          <th className="py-3.5 px-4">Chi tiết bất biến</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {auditLogs.map((log) => (
                          <tr key={log.logId} className="hover:bg-slate-50/70 align-top">
                            <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                              {formatDateTime(log.createdAt)}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className="px-2 py-0.5 font-mono font-semibold bg-slate-100 border border-slate-200 rounded text-slate-800">
                                {log.actionType}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-700">
                              <div>{log.actorId}</div>
                              <div className="text-[11px] text-slate-400">{log.actorRole}</div>
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-700">
                              {log.targetUserId}
                            </td>
                            <td className="py-3 px-4 space-y-1">
                              <div className="text-slate-900 font-medium">{log.summary}</div>
                              <div className="font-mono text-[11px] text-slate-500">
                                {log.targetResourcePath}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Stacked Cards */}
                  <div className="lg:hidden space-y-3">
                    {auditLogs.map((log) => (
                      <article
                        key={log.logId}
                        className="bg-white border border-slate-200 rounded-xl p-4 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 font-mono font-semibold bg-slate-100 border border-slate-200 rounded text-slate-800">
                            {log.actionType}
                          </span>
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            {formatDateTime(log.createdAt)}
                          </span>
                        </div>
                        <p className="text-slate-900 font-medium">{log.summary}</p>
                        <div className="text-[11px] font-mono text-slate-500 break-all">
                          Actor: {log.actorId} · Target: {log.targetUserId}
                        </div>
                      </article>
                    ))}
                  </div>
                </>
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
