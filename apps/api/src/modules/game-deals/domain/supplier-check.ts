/** `no-offers`: the store answered and listed no free game. `internal`: the read broke on our side. */
export type SupplierCheckFailure = 'network' | 'invalid-payload' | 'no-offers' | 'internal';

/** Last read of one supplier. `lastFailure` is null when the last read succeeded. */
export interface SupplierCheck {
  supplier: string;
  lastAttemptAt: Date;
  lastSuccessAt: Date | null;
  lastFailure: SupplierCheckFailure | null;
}

/** Public data, like the catalogue: no household. */
export interface SupplierCheckStore {
  find(supplier: string): Promise<SupplierCheck | null>;
  /** A failure keeps the moment of the last successful read. */
  record(supplier: string, at: Date, failure: SupplierCheckFailure | null): Promise<void>;
}
