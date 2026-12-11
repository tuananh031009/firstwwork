import type { KycProviderName } from '../../types/verification.ts';
import { ManualReviewKycProvider } from './ManualReviewKycProvider.ts';
import type { IKycProvider } from './types.ts';

export * from './types.ts';
export * from './masking.ts';
export { ManualReviewKycProvider } from './ManualReviewKycProvider.ts';

export function getKycProvider(providerName: KycProviderName = 'MANUAL_CONTROLLED'): IKycProvider {
  switch (providerName) {
    case 'MANUAL_CONTROLLED':
      return new ManualReviewKycProvider();
    case 'VNPT_EKYC':
    case 'FPT_EKYC':
    case 'ZALO_EKYC':
      throw new Error(
        `Đối tác ${providerName} chưa được cấu hình API key trong môi trường hiện tại. Hệ thống đang vận hành ở chế độ kiểm duyệt thủ công.`,
      );
  }
}
