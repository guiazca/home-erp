/** The draft of the contract form, and the choice of its lock-in preset. */
export interface ContractDraft {
  providerId: string;
  name: string;
  categoryId: string;
  holderPersonId: string;
  responsiblePersonId: string;
  priceType: string;
  contractedAmount: string;
  currency: string;
  frequency: string;
  startDate: string;
  endDate: string;
  lockInUntil: string;
  noticePeriodDays: string;
  autoRenew: boolean;
  documentUrl: string;
  discountAmount: string;
  promoEndsOn: string;
  toleranceAmount: string;
  customerRef: string;
  isActive: boolean;
}

export type LockPreset = 'NONE' | '6' | '12' | '24' | 'CUSTOM';
