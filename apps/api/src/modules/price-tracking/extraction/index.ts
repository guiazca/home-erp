// Entrada pública da extração. Outras partes da aplicação só importam daqui.
export { normalizePrice } from './price';
export { mapAvailability, type Availability } from './availability';
export { extractProduct, type ProductData } from './structured-data';
export { isPathAllowed } from './robots';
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
  checkRobots,
  RobotsCache,
  fetchTransport,
  MAX_BODY_BYTES,
  MAX_REDIRECTS,
  type FetchDeps,
  type FetchResult,
  type FetchFailureReason,
  type RobotsVerdict,
  type Transport,
  type Resolve,
  type RawResponse,
} from './fetcher';
