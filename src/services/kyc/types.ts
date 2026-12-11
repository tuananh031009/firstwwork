import type {
  FaceMatchConfidenceBand,
  IdentityDocumentType,
  KycProviderName,
  VerificationDocumentKind,
  VerificationRequestStatus,
} from '../../types/verification.ts';

export interface KycSubmitIdentityInput {
  userId: string;
  requestId: string;
  fullName: string;
  rawIdNumber: string;
  rawDateOfBirth: string; // DD/MM/YYYY or YYYY-MM-DD
  documentType: IdentityDocumentType;
  nationality: string;
  frontImage: File;
  backImage: File;
  selfieImage: File;
  idToken: string;
}

export interface KycUploadedDocumentDescriptor {
  documentKind: Extract<
    VerificationDocumentKind,
    'CCCD_FRONT' | 'CCCD_BACK' | 'SELFIE_LIVENESS'
  >;
  storagePath: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  fileSizeBytes: number;
  sha256Checksum: string;
}

export interface KycSubmitIdentityResult {
  providerName: KycProviderName;
  providerTransactionId: string;
  requestId: string;
  status: VerificationRequestStatus;
  reviewMode: 'MANUAL_CONTROLLED' | 'AUTOMATED';
  notice: string;
  estimatedReviewHours: number;
  maskedIdNumber: string;
  dateOfBirthMasked: string;
  uploadedDocuments: KycUploadedDocumentDescriptor[];
}

export interface KycStatusCheckResult {
  providerName: KycProviderName;
  providerTransactionId: string;
  requestId: string;
  status: VerificationRequestStatus;
  reviewMode: 'MANUAL_CONTROLLED' | 'AUTOMATED';
  livenessPassed: boolean | null;
  faceMatchScoreMasked: FaceMatchConfidenceBand | null;
  notice: string;
  estimatedReviewHours: number;
  updatedAt: string | null;
}

export interface KycWebhookResult {
  accepted: boolean;
  providerName: KycProviderName;
  providerTransactionId?: string;
  mappedStatus?: VerificationRequestStatus;
  message: string;
}

export interface IKycProvider {
  readonly providerName: KycProviderName;
  submitIdentity(input: KycSubmitIdentityInput): Promise<KycSubmitIdentityResult>;
  checkStatus(providerTransactionId: string, idToken: string): Promise<KycStatusCheckResult>;
  handleWebhook(payload: unknown, signature?: string): Promise<KycWebhookResult>;
}
