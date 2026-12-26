import type { BenefitMovement } from '../../../lib/benefits';

export type Action = { type: 'topUp' | 'purchase' | 'edit' | 'import' } | { type: 'reverse'; movement: BenefitMovement } | null;
