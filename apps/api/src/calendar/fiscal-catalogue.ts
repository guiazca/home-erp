/**
 * Catálogo de obrigações fiscais anuais, por país (BR e PT). Dados de referência,
 * sem regra de cálculo: o calendário só mostra um aviso que o utilizador ativa e
 * depois edita.
 *
 * Quando `approxMonth` é nulo, não há mês verificado: o utilizador escolhe a data.
 * A data que a app propõe é sempre aproximada; o utilizador pode alterá-la.
 */
export const FISCAL_COUNTRIES = ['BR', 'PT'] as const;
export type FiscalCountry = (typeof FISCAL_COUNTRIES)[number];

export interface FiscalObligation {
  /** Estável, usado na chave de idempotência. Só minúsculas, dígitos e hífen. */
  id: string;
  country: FiscalCountry;
  name: string;
  /** Quem define a obrigação: a União, o estado ou o município. */
  scope: 'NATIONAL' | 'STATE' | 'MUNICIPAL';
  /** Mês aproximado (1–12), ou nulo quando não há mês verificado. */
  approxMonth: number | null;
  /** Texto para o utilizador: o que se sabe e o que falta confirmar. */
  note: string;
  /** Página oficial onde confirmar a data, quando existe. */
  sourceUrl: string | null;
  /** Data em que a informação foi comparada com a fonte (AAAA-MM-DD). */
  checkedOn: string;
}

const CHECKED_ON = '2026-12-23';

export const FISCAL_CATALOGUE: readonly FiscalObligation[] = [
  {
    id: 'br-irpf',
    country: 'BR',
    name: 'IRPF (Imposto de Renda Pessoa Física)',
    scope: 'NATIONAL',
    approxMonth: 3,
    note: 'A entrega de 2026 abriu a 23/03 e fechou a 29/05. O calendário de 2027 ainda não foi publicado; confirme na Receita Federal.',
    sourceUrl:
      'https://agenciagov.ebc.com.br/noticias/202603/receita-federal-anuncia-regras-para-declaracao-do-imposto-de-renda-da-pessoa-fisica-2026',
    checkedOn: CHECKED_ON,
  },
  {
    id: 'br-ipva',
    country: 'BR',
    name: 'IPVA',
    scope: 'STATE',
    approxMonth: 1,
    note: 'Cada estado define o calendário, e em alguns depende do final da placa. Confirme na Secretaria da Fazenda do seu estado.',
    sourceUrl: null,
    checkedOn: CHECKED_ON,
  },
  {
    id: 'br-iptu',
    country: 'BR',
    name: 'IPTU',
    scope: 'MUNICIPAL',
    approxMonth: 1,
    note: 'Cada município define o calendário. Confirme no carnê ou na prefeitura.',
    sourceUrl: null,
    checkedOn: CHECKED_ON,
  },
  {
    id: 'pt-irs',
    country: 'PT',
    name: 'IRS (declaração Modelo 3)',
    scope: 'NATIONAL',
    approxMonth: null,
    note: 'Prazo da entrega a confirmar no Portal das Finanças.',
    sourceUrl: 'https://info.portaldasfinancas.gov.pt/pt/apoio_contribuinte/calendario_fiscal/Pages/Quadro_res_Pag_2026.aspx',
    checkedOn: CHECKED_ON,
  },
  {
    id: 'pt-imi',
    country: 'PT',
    name: 'IMI',
    scope: 'NATIONAL',
    approxMonth: 5,
    note: 'Pagamento em maio. Acima de 100 € pode ser em duas ou três prestações (até novembro), conforme o valor do imposto anual. Confirme no Portal das Finanças.',
    sourceUrl: 'https://info.portaldasfinancas.gov.pt/pt/apoio_contribuinte/calendario_fiscal/Pages/Quadro_res_Pag_2026.aspx',
    checkedOn: CHECKED_ON,
  },
  {
    id: 'pt-iuc',
    country: 'PT',
    name: 'IUC (imposto sobre veículos)',
    scope: 'NATIONAL',
    approxMonth: null,
    note: 'Data a confirmar no Portal das Finanças.',
    sourceUrl: 'https://info.portaldasfinancas.gov.pt/pt/apoio_contribuinte/calendario_fiscal/Pages/Quadro_res_Pag_2026.aspx',
    checkedOn: CHECKED_ON,
  },
];
