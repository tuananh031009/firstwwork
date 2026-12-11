export interface SafeJsonResult<T> {
  ok: boolean;
  status: number;
  isHtmlOrNonJson: boolean;
  data: T | null;
  error: string | null;
  code: string | null;
}

/**
 * Safely parses JSON from fetch responses so HTML error pages (401/403/404/502 proxies)
 * never throw SyntaxError: Unexpected token '<', "<html>..." is not valid JSON.
 */
export async function safeFetchJson<T = Record<string, unknown>>(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<SafeJsonResult<T>> {
  const res = await fetch(input, init);
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (!trimmed) {
    return {
      ok: res.ok,
      status: res.status,
      isHtmlOrNonJson: false,
      data: null,
      error: res.ok ? null : `Máy chủ phản hồi rỗng (HTTP ${res.status}).`,
      code: res.ok ? null : 'EMPTY_RESPONSE',
    };
  }

  if (trimmed.startsWith('<')) {
    return {
      ok: false,
      status: res.status,
      isHtmlOrNonJson: true,
      data: null,
      error: null,
      code: 'NON_JSON_RESPONSE',
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const obj =
      parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const error = obj && typeof obj.error === 'string' ? obj.error : null;
    const code = obj && typeof obj.code === 'string' ? obj.code : null;

    return {
      ok: res.ok,
      status: res.status,
      isHtmlOrNonJson: false,
      data: parsed as T,
      error,
      code,
    };
  } catch {
    return {
      ok: false,
      status: res.status,
      isHtmlOrNonJson: true,
      data: null,
      error: null,
      code: 'NON_JSON_RESPONSE',
    };
  }
}

export function getApiErrorMessage(
  result: Pick<SafeJsonResult<unknown>, 'status' | 'isHtmlOrNonJson' | 'error'>,
  fallback: string,
): string {
  if (result.isHtmlOrNonJson) {
    if (result.status === 401 || result.status === 403) {
      return `Phiên truy cập máy chủ API bị từ chối hoặc yêu cầu xác thực (HTTP ${result.status}). Vui lòng tải lại trang hoặc đăng nhập lại.`;
    }
    return `Máy chủ phản hồi không đúng định dạng JSON (HTTP ${result.status}). Vui lòng thử lại sau.`;
  }
  return result.error || fallback;
}
