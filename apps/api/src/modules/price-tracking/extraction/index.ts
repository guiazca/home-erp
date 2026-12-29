// Entrada pública da extração. Outras partes da aplicação só importam daqui.
export { normalizePrice } from './price';
export { mapAvailability, type Availability } from './availability';
export { extractProduct, type ProductData } from './structured-data';
export { isPrivateAddress, validateTargetUrl, type UrlCheck, type UrlRejection } from './safe-url';
export {
  decidePriceDrop,
  decideTargetAlert,
  type AlertDecision,
  type PriceDropAlertDecision,
  type PriceDropAlertInput,
  type TargetAlertInput,
} from './alert';
export {
  safeFetch,
  fetchTransport,
  MAX_BODY_BYTES,
  MAX_REDIRECTS,
  type FetchDeps,
  type FetchResult,
  type FetchFailureReason,
  type Transport,
  type Resolve,
  type RawResponse,
} from './fetcher';
export {
  STORE_ACTIVE,
  canReadStore,
  impedimentFor,
  nextStoreState,
  storeIdFor,
  storeStateAfterRetry,
  type StoreImpediment,
  type StoreState,
  type StoreStatus,
} from './store-adapter';
