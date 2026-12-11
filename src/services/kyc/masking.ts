import { FIELD_LIMITS, PATTERNS } from '../../types/verification.ts';

export const ALLOWED_KYC_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedKycImageMime = (typeof ALLOWED_KYC_IMAGE_MIME_TYPES)[number];

/**
 * Normalizes Vietnamese phone numbers to E.164 format (+84...).
 */
export function normalizeVietnamPhone(rawPhone: string): string {
  const cleaned = rawPhone.replace(/[\s\-().]/g, '');
  if (/^\+84[35789][0-9]{8}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^84[35789][0-9]{8}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^0[35789][0-9]{8}$/.test(cleaned)) {
    return `+84${cleaned.slice(1)}`;
  }
  if (/^\+[1-9][0-9]{7,14}$/.test(cleaned)) {
    return cleaned;
  }
  throw new Error('Số điện thoại không đúng định dạng (ví dụ: 0901234567 hoặc +84901234567).');
}

/**
 * Masks sensitive ID numbers per Decree 13/2023/ND-CP, keeping only the final 3 characters.
 */
export function maskIdNumber(rawIdNumber: string): string {
  const normalized = rawIdNumber.trim().replace(/\s+/g, '');
  if (!/^[a-zA-Z0-9]{6,20}$/.test(normalized)) {
    throw new Error('Số giấy tờ phải gồm 6–20 ký tự chữ hoặc số, không chứa ký tự đặc biệt.');
  }
  const suffix = normalized.slice(-3);
  const masked = `***${suffix}`;
  if (!PATTERNS.MASKED_ID.test(masked)) {
    throw new Error('Không thể chuẩn hóa mã giấy tờ đã che.');
  }
  return masked;
}

/**
 * Masks date of birth into masked day/MM/YYYY format from either DD/MM/YYYY or YYYY-MM-DD.
 */
export function maskDateOfBirth(rawDob: string): string {
  const trimmed = rawDob.trim();
  let month = '';
  let year = '';

  const dmyMatch = /^([0-3][0-9])\/(0[1-9]|1[0-2])\/((?:19|20)[0-9]{2})$/.exec(trimmed);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    if (day < 1 || day > 31) {
      throw new Error('Ngày sinh không hợp lệ.');
    }
    month = dmyMatch[2];
    year = dmyMatch[3];
  } else {
    const isoMatch = /^((?:19|20)[0-9]{2})-(0[1-9]|1[0-2])-([0-3][0-9])$/.exec(trimmed);
    if (isoMatch) {
      const day = Number(isoMatch[3]);
      if (day < 1 || day > 31) {
        throw new Error('Ngày sinh không hợp lệ.');
      }
      year = isoMatch[1];
      month = isoMatch[2];
    } else {
      throw new Error('Ngày sinh phải theo định dạng DD/MM/YYYY hoặc YYYY-MM-DD (từ năm 1900).');
    }
  }

  const masked = `**/${month}/${year}`;
  if (!PATTERNS.MASKED_DOB.test(masked)) {
    throw new Error('Định dạng ngày sinh đã che không hợp lệ.');
  }
  return masked;
}

/**
 * Masks phone number keeping only the final 4 digits.
 */
export function maskPhoneNumber(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, '');
  if (digits.length < 7) {
    return '***0000';
  }
  return `***${digits.slice(-4)}`;
}

/**
 * Validates KYC image files before upload.
 */
export function validateKycImageFile(file: File | null | undefined): string | null {
  if (!file) {
    return 'Vui lòng chọn tệp ảnh hợp lệ.';
  }
  if (!ALLOWED_KYC_IMAGE_MIME_TYPES.includes(file.type as AllowedKycImageMime)) {
    return 'Chỉ hỗ trợ ảnh định dạng JPG, PNG hoặc WEBP.';
  }
  if (file.size <= 0 || file.size > FIELD_LIMITS.MAX_KYC_FILE_BYTES) {
    return 'Dung lượng ảnh phải nhỏ hơn 5MB.';
  }
  return null;
}

/**
 * Computes SHA-256 hex digest in the browser using Web Crypto API.
 */
export async function computeFileSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(hashBuffer);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getExtensionForMime(mimeType: AllowedKycImageMime): string {
  switch (mimeType) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/jpeg':
    default:
      return 'jpg';
  }
}

export interface CompressedKycImageResult {
  file: File;
  originalBytes: number;
  compressedBytes: number;
  wasCompressed: boolean;
}

/**
 * Compresses mobile camera photos client-side before Firebase Storage upload
 * while preserving aspect ratio and legibility of CCCD/business signage text.
 */
export async function compressKycImage(
  file: File,
  options?: { maxDimension?: number; targetMaxBytes?: number },
): Promise<CompressedKycImageResult> {
  const originalBytes = file.size;
  const maxDimension = options?.maxDimension ?? 1600;
  const targetMaxBytes = options?.targetMaxBytes ?? 900 * 1024;

  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    !ALLOWED_KYC_IMAGE_MIME_TYPES.includes(file.type as AllowedKycImageMime)
  ) {
    return { file, originalBytes, compressedBytes: originalBytes, wasCompressed: false };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh.'));
      el.src = objectUrl;
    });

    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;
    if (!srcWidth || !srcHeight) {
      return { file, originalBytes, compressedBytes: originalBytes, wasCompressed: false };
    }

    const largestSide = Math.max(srcWidth, srcHeight);
    const scale = largestSide > maxDimension ? maxDimension / largestSide : 1;
    const targetWidth = Math.max(1, Math.round(srcWidth * scale));
    const targetHeight = Math.max(1, Math.round(srcHeight * scale));

    if (scale === 1 && originalBytes <= targetMaxBytes) {
      return { file, originalBytes, compressedBytes: originalBytes, wasCompressed: false };
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { file, originalBytes, compressedBytes: originalBytes, wasCompressed: false };
    }
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const outMime: AllowedKycImageMime = file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const qualities = [0.84, 0.72, 0.6];
    let bestBlob: Blob | null = null;

    for (const quality of qualities) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, outMime, quality),
      );
      if (!blob) continue;
      bestBlob = blob;
      if (blob.size <= targetMaxBytes) {
        break;
      }
    }

    if (!bestBlob || (bestBlob.size >= originalBytes && originalBytes <= FIELD_LIMITS.MAX_KYC_FILE_BYTES)) {
      return { file, originalBytes, compressedBytes: originalBytes, wasCompressed: false };
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'kyc_photo';
    const compressedFile = new File([bestBlob], `${baseName}.${getExtensionForMime(outMime)}`, {
      type: outMime,
      lastModified: Date.now(),
    });

    return {
      file: compressedFile,
      originalBytes,
      compressedBytes: compressedFile.size,
      wasCompressed: true,
    };
  } catch {
    return { file, originalBytes, compressedBytes: originalBytes, wasCompressed: false };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

