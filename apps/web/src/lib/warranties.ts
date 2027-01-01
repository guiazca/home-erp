import { api, ApiError } from './api';

/** Garantias de produtos: formas devolvidas pela API. Os valores vêm calculados; o ecrã só apresenta. */

export const WARRANTY_KINDS = ['LEGAL', 'MANUFACTURER', 'EXTENDED'] as const;
export type WarrantyKind = (typeof WARRANTY_KINDS)[number];
export type WarrantyStatus = 'ACTIVE' | 'ENDING' | 'ENDED';

export interface WarrantyView {
  id: string;
  kind: WarrantyKind;
  startDate: string;
  endDate: string;
  notes: string | null;
  status: WarrantyStatus;
}

export interface WarrantyProductView {
  id: string;
  name: string;
  brand: string | null;
  model: string | null;
  storeName: string | null;
  purchaseDate: string | null;
  deliveryDate: string | null;
  notes: string | null;
  hasInvoice: boolean;
  expense: { id: string; date: string; description: string } | null;
  warranties: WarrantyView[];
}

export interface WarrantyList {
  today: string;
  products: WarrantyProductView[];
}

/** A garantia a mostrar: em vigor com fim mais próximo ou, se todas acabaram, a última a acabar (ordem da API). */
export const nearestWarranty = (product: WarrantyProductView): WarrantyView | null => product.warranties[0] ?? null;

/** Pesquisa simples no nome, na marca e na loja. Sem acentos nem maiúsculas. */
export function matchesSearch(product: WarrantyProductView, query: string): boolean {
  const needle = normalize(query.trim());
  if (!needle) return true;
  return [product.name, product.brand ?? '', product.storeName ?? ''].some((field) => normalize(field).includes(needle));
}

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Os mesmos limites do servidor (attachment-types.ts), que volta a verificar. Aqui é só para responder cedo e em claro. */
export const INVOICE_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
const INVOICE_MAX_MEGABYTES = 10;

/** Porque é que este ficheiro não serve, ou null se serve. */
export function invoiceRefusal(file: File): ApiError | null {
  const refuse = (status: number, messageCode: string, messageParams?: Record<string, number>) =>
    new ApiError({ type: 'about:blank', title: messageCode, status, messageCode, messageParams }, status);
  if (!INVOICE_TYPES.includes(file.type)) return refuse(415, 'ATTACHMENT_TYPE_NOT_ALLOWED');
  if (file.size > INVOICE_MAX_MEGABYTES * 1024 * 1024) return refuse(413, 'ATTACHMENT_TOO_LARGE', { megabytes: INVOICE_MAX_MEGABYTES });
  return null;
}

/** Envia a nota ou o recibo (PDF, PNG ou JPEG) de um produto. */
export async function uploadWarrantyInvoice(productId: string, file: File): Promise<void> {
  const refusal = invoiceRefusal(file);
  if (refusal) throw refusal;
  await api.upload(`/finance/warranties/products/${productId}/invoice`, file);
}
