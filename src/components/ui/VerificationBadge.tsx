import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Shield,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import type { PublicEmployerBadge, VerificationTier } from '../../types/verification.ts';

export type VerificationBadgeVariant =
  | 'UNVERIFIED'
  | 'PENDING'
  | 'ACTION_REQUIRED'
  | 'TIER2'
  | 'TIER3'
  | 'SUSPENDED';

interface VerificationBadgeProps {
  variant: VerificationBadgeVariant;
  label?: string;
  size?: 'sm' | 'md';
}

const VARIANT_CONFIG: Record<
  VerificationBadgeVariant,
  { defaultLabel: string; className: string; Icon: typeof Shield }
> = {
  UNVERIFIED: {
    defaultLabel: 'Chưa xác minh danh tính',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
    Icon: Shield,
  },
  PENDING: {
    defaultLabel: 'Đang chờ duyệt',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
    Icon: Clock,
  },
  ACTION_REQUIRED: {
    defaultLabel: 'Cần bổ sung hồ sơ',
    className: 'bg-orange-50 text-orange-700 border-orange-200',
    Icon: AlertTriangle,
  },
  TIER2: {
    defaultLabel: 'Cá nhân đã xác minh - Cấp 2',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
    Icon: ShieldCheck,
  },
  TIER3: {
    defaultLabel: 'Đã xác minh Doanh nghiệp - Cấp 3',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Icon: Building2,
  },
  SUSPENDED: {
    defaultLabel: 'Từ chối / Đang giới hạn',
    className: 'bg-red-50 text-red-700 border-red-200',
    Icon: ShieldOff,
  },
};

export function VerificationBadge({ variant, label, size = 'sm' }: VerificationBadgeProps) {
  const cfg = VARIANT_CONFIG[variant];
  const Icon = cfg.Icon;
  const paddingClass = size === 'md' ? 'px-3 py-1 text-xs' : 'px-2.5 py-0.5 text-[11px]';

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-medium rounded-md border whitespace-nowrap ${paddingClass} ${cfg.className}`}
    >
      <Icon className={size === 'md' ? 'w-3.5 h-3.5 shrink-0' : 'w-3 h-3 shrink-0'} />
      <span>{label ?? cfg.defaultLabel}</span>
    </span>
  );
}

export function EmployerTrustPill({
  badge,
  authorTier,
}: {
  badge?: PublicEmployerBadge | null;
  authorTier?: VerificationTier | number;
}) {
  const effectiveTier = badge?.verificationTier ?? authorTier ?? 0;
  if (effectiveTier >= 3) {
    return (
      <VerificationBadge
        variant="TIER3"
        label={badge?.isVerifiedBusiness ? 'Đã xác minh Doanh nghiệp - Cấp 3' : 'Doanh nghiệp Cấp 3'}
      />
    );
  }
  if (effectiveTier === 2) {
    return <VerificationBadge variant="TIER2" label="Cá nhân đã xác minh - Cấp 2" />;
  }
  return <VerificationBadge variant="UNVERIFIED" label="Tài khoản cơ bản" />;
}

export function JobStatusBadge({ status }: { status: string }) {
  if (status === 'PUBLISHED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium rounded-md border bg-emerald-50 text-emerald-700 border-emerald-200 whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        Đang hiển thị
      </span>
    );
  }
  if (status === 'PENDING_APPROVAL' || status === 'PENDING_MODERATION') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium rounded-md border bg-amber-50 text-amber-700 border-amber-200 whitespace-nowrap">
        <Clock className="w-3 h-3 shrink-0" />
        {status === 'PENDING_MODERATION' ? 'Chờ Admin duyệt' : 'Chờ xử lý'}
      </span>
    );
  }
  if (status === 'HIDDEN_UNDER_REVIEW' || status === 'SUSPENDED' || status === 'REJECTED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium rounded-md border bg-red-50 text-red-700 border-red-200 whitespace-nowrap">
        <ShieldOff className="w-3 h-3 shrink-0" />
        {status === 'HIDDEN_UNDER_REVIEW'
          ? 'Tạm ẩn kiểm tra'
          : status === 'SUSPENDED'
            ? 'Tạm dừng'
            : 'Từ chối'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium rounded-md border bg-slate-100 text-slate-700 border-slate-200 whitespace-nowrap">
      Bản nháp
    </span>
  );
}
