import { ref, uploadBytes } from 'firebase/storage';
import { z } from 'zod';
import { storage } from '../../lib/firebase/client.ts';
import { getApiErrorMessage, safeFetchJson } from '../../lib/http.ts';
import { FIELD_LIMITS, SafeIdSchema } from '../../types/verification.ts';
import {
  computeFileSha256,
  getExtensionForMime,
  maskDateOfBirth,
  maskIdNumber,
  validateKycImageFile,
  type AllowedKycImageMime,
} from './masking.ts';
import type {
  IKycProvider,
  KycStatusCheckResult,
  KycSubmitIdentityInput,
  KycSubmitIdentityResult,
  KycUploadedDocumentDescriptor,
  KycWebhookResult,
} from './types.ts';

const SubmitIdentityFieldsSchema = z
  .object({
    userId: SafeIdSchema,
    requestId: SafeIdSchema,
    fullName: z
      .string()
      .trim()
      .min(FIELD_LIMITS.FULL_NAME_MIN, 'Họ tên phải có ít nhất 2 ký tự.')
      .max(FIELD_LIMITS.FULL_NAME_MAX, 'Họ tên tối đa 120 ký tự.'),
    rawIdNumber: z.string().trim().min(6).max(20),
    rawDateOfBirth: z.string().trim().min(8).max(16),
    documentType: z.enum(['CCCD', 'PASSPORT', 'CMND']),
    nationality: z.string().trim().min(2).max(FIELD_LIMITS.NATIONALITY_MAX),
    idToken: z.string().min(10),
  })
  .strict();

export class ManualReviewKycProvider implements IKycProvider {
  public readonly providerName = 'MANUAL_CONTROLLED' as const;

  public async submitIdentity(input: KycSubmitIdentityInput): Promise<KycSubmitIdentityResult> {
    const validatedFields = SubmitIdentityFieldsSchema.parse({
      userId: input.userId,
      requestId: input.requestId,
      fullName: input.fullName,
      rawIdNumber: input.rawIdNumber,
      rawDateOfBirth: input.rawDateOfBirth,
      documentType: input.documentType,
      nationality: input.nationality,
      idToken: input.idToken,
    });

    const filesToUpload: Array<{
      kind: KycUploadedDocumentDescriptor['documentKind'];
      file: File;
      label: string;
    }> = [
      { kind: 'CCCD_FRONT', file: input.frontImage, label: 'Ảnh mặt trước giấy tờ' },
      { kind: 'CCCD_BACK', file: input.backImage, label: 'Ảnh mặt sau giấy tờ' },
      { kind: 'SELFIE_LIVENESS', file: input.selfieImage, label: 'Ảnh chân dung xác thực' },
    ];

    for (const item of filesToUpload) {
      const fileError = validateKycImageFile(item.file);
      if (fileError) {
        throw new Error(`${item.label}: ${fileError}`);
      }
    }

    // Mask sensitive fields immediately; raw values never reach Firestore
    const maskedIdNumber = maskIdNumber(validatedFields.rawIdNumber);
    const dateOfBirthMasked = maskDateOfBirth(validatedFields.rawDateOfBirth);

    const uploadedDocuments: KycUploadedDocumentDescriptor[] = [];
    const uploadTimestamp = Date.now();

    for (const item of filesToUpload) {
      const mimeType = item.file.type as AllowedKycImageMime;
      const ext = getExtensionForMime(mimeType);
      const storagePath = `kyc-private/${validatedFields.userId}/${validatedFields.requestId}/${item.kind.toLowerCase()}_${uploadTimestamp}.${ext}`;
      const sha256Checksum = await computeFileSha256(item.file);

      const storageRef = ref(storage, storagePath);
      await uploadBytes(storageRef, item.file, {
        contentType: mimeType,
        customMetadata: {
          documentKind: item.kind,
          requestId: validatedFields.requestId,
          providerName: this.providerName,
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

    const response = await safeFetchJson<{
      providerTransactionId?: string;
      status?: KycSubmitIdentityResult['status'];
      notice?: string;
      estimatedReviewHours?: number;
    }>('/api/verification/tier2/submit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${validatedFields.idToken}`,
      },
      body: JSON.stringify({
        requestId: validatedFields.requestId,
        fullName: validatedFields.fullName,
        dateOfBirthMasked,
        documentType: validatedFields.documentType,
        maskedIdNumber,
        nationality: validatedFields.nationality,
        providerName: this.providerName,
        documents: uploadedDocuments,
      }),
    });

    if (!response.ok || !response.data?.providerTransactionId) {
      throw new Error(
        getApiErrorMessage(response, 'Không thể gửi hồ sơ xác minh lên máy chủ.'),
      );
    }

    return {
      providerName: this.providerName,
      providerTransactionId: response.data.providerTransactionId,
      requestId: validatedFields.requestId,
      status: response.data.status ?? 'PENDING',
      reviewMode: 'MANUAL_CONTROLLED',
      notice: response.data.notice ?? 'Đang kiểm duyệt thủ công',
      estimatedReviewHours: response.data.estimatedReviewHours ?? 24,
      maskedIdNumber,
      dateOfBirthMasked,
      uploadedDocuments,
    };
  }

  public async checkStatus(
    providerTransactionId: string,
    idToken: string,
  ): Promise<KycStatusCheckResult> {
    const response = await safeFetchJson<KycStatusCheckResult>(
      `/api/verification/tier2/status?tx=${encodeURIComponent(providerTransactionId)}`,
      {
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      },
    );

    if (!response.ok || !response.data) {
      throw new Error(
        getApiErrorMessage(response, 'Không thể kiểm tra trạng thái xác minh.'),
      );
    }
    return response.data;
  }

  public async handleWebhook(_payload: unknown, _signature?: string): Promise<KycWebhookResult> {
    return {
      accepted: false,
      providerName: this.providerName,
      message:
        'Chế độ kiểm duyệt thủ công có kiểm soát không sử dụng webhook bên thứ 3; kết quả được duyệt trực tiếp qua hệ thống quản trị nội bộ.',
    };
  }
}
