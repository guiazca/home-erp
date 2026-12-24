// Entrada pública da extração. Outras partes da aplicação só importam daqui.
export { normalizePrice } from './price';
export { mapAvailability, type Availability } from './availability';
export { extractProduct, type ProductData } from './structured-data';
export { isPathAllowed } from './robots';
export { isPrivateAddress, validateTargetUrl, type UrlCheck, type UrlRejection } from './safe-url';
