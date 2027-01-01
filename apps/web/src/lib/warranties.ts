import { api } from './api';

/** Garantias de produtos: formas devolvidas pela API. Os valores vêm calculados; o ecrã só apresenta. */

export type WarrantyKind = 'LEGAL' | 'MANUFACTURER' | 'EXTENDED';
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

/** Envia a nota ou o recibo (PDF, PNG ou JPEG) de um produto. */
export const uploadWarrantyInvoice = (productId: string, file: File) =>
  api.upload<WarrantyProductView>(`/finance/warranties/products/${productId}/invoice`, file);
