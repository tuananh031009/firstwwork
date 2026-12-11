import { getApiErrorMessage, safeFetchJson } from '../../lib/http.ts';
import { PublicEmployerBadgeSchema, SafeIdSchema, type PublicEmployerBadge } from '../../types/verification.ts';

/**
 * Fetches safe public employer badge details for job listings without exposing any private PII.
 */
export async function getPublicEmployerBadge(userId: string): Promise<PublicEmployerBadge | null> {
  const safeUid = SafeIdSchema.parse(userId);
  const res = await safeFetchJson<unknown>(`/api/verification/public-badge/${encodeURIComponent(safeUid)}`);
  if (res.status === 404 || res.isHtmlOrNonJson || res.code === 'ADMIN_IAM_REQUIRED') {
    return null;
  }
  if (!res.ok || !res.data) {
    throw new Error(getApiErrorMessage(res, 'Không thể tải huy hiệu nhà tuyển dụng.'));
  }
  return PublicEmployerBadgeSchema.parse(res.data);
}
