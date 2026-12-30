/**
 * The texts of the store that a claim depends on. Pages open in English, but a signed-in account can
 * get them in its own language, so the checkout's own messages are added to these (see checkout.ts).
 */
const set = (...labels: string[]): ReadonlySet<string> => new Set(labels.map(normalize));

export function normalize(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export const GET = set('Get', 'Obter', 'Obtener', 'Obtenir', 'Holen', 'Ottieni');
export const OWNED = set(
  'In Library',
  'Na Biblioteca',
  'En la biblioteca',
  'En biblioteca',
  'Dans la bibliothèque',
  'In der Bibliothek',
  'In Bibliothek',
  'Nella libreria',
);
export const LOADING = set('Loading', 'Carregando', 'Cargando', 'Chargement', 'Wird geladen', 'Caricamento in corso');
export const CONTINUE = set('Continue', 'Continuar', 'Continuer', 'Weiter', 'Continua');
export const FREE_ORDER = set(
  'Add to library',
  'Adicionar à Biblioteca',
  'Añadir a la biblioteca',
  'Agregar a la biblioteca',
  'Ajouter à la bibliothèque',
  'Zur Bibliothek hinzufügen',
  'Aggiungi alla libreria',
);
export const CONSENT = set('I accept');

/** Never clicked. Also stops the claim when it shows after the free order was placed. */
const PAID_ORDER =
  /^(?:place (?:your )?order|complete order|(?:complete |confirm )?purchase|buy now|pay\b.*|subscribe\b.*|add funds\b.*|comprar\b.*|pagar\b.*)$/;
export const isPaidOrder = (label: string, extra?: string): boolean => PAID_ORDER.test(label) || (extra !== undefined && label === extra);

export const TOTAL = set('Total', 'Total:', 'Order total', 'Order total:');
export const DONE = ['thanks for your order', "it's all yours", 'it’s all yours', 'has been added to your library'];
export const NOT_SUPPORTED = [
  'not supported',
  'not compatible',
  'incompatível',
  'não é compatível',
  'no compatible',
  'non compatible',
  'nicht unterstützt',
  'nicht kompatibel',
  'non supportato',
  'non è compatibile',
];
export const REGION = [
  'unavailable in your platform or region',
  'unavailable in your region',
  'em sua plataforma ou região',
  'en tu plataforma o región',
  'dans votre région',
  'in deiner region',
  'nella tua regione',
];
