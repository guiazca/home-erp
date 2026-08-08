import type { CategoryType } from '@prisma/client';

/**
 * Categorias por omissão de um household novo.
 *
 * São um ponto de partida editável, não uma imposição — o mandato pede que as
 * categorias sejam configuráveis.
 */

export interface DefaultCategoryGroup {
  name: string;
  type: CategoryType;
  icon: string;
  sortOrder: number;
  children: string[];
}

export const DEFAULT_CATEGORIES: DefaultCategoryGroup[] = [
  {
    name: 'Moradia',
    type: 'EXPENSE',
    icon: 'home',
    sortOrder: 1,
    children: ['Renda', 'Prestação', 'Condomínio', 'Eletricidade', 'Água', 'Gás', 'Manutenção'],
  },
  {
    name: 'Alimentação',
    type: 'EXPENSE',
    icon: 'shopping-cart',
    sortOrder: 2,
    children: ['Supermercado', 'Restaurantes', 'Café', 'Take-away'],
  },
  {
    name: 'Transporte',
    type: 'EXPENSE',
    icon: 'car',
    sortOrder: 3,
    children: ['Combustível', 'Transportes públicos', 'Portagens', 'Estacionamento', 'Manutenção'],
  },
  {
    name: 'Saúde',
    type: 'EXPENSE',
    icon: 'heart',
    sortOrder: 4,
    children: ['Consultas', 'Farmácia', 'Seguro de saúde', 'Dentista'],
  },
  {
    name: 'Educação',
    type: 'EXPENSE',
    icon: 'book',
    sortOrder: 5,
    children: ['Escola', 'Creche', 'Livros', 'Formação'],
  },
  {
    name: 'Telecomunicações',
    type: 'EXPENSE',
    icon: 'wifi',
    sortOrder: 6,
    children: ['Internet', 'Telemóvel', 'Televisão'],
  },
  {
    name: 'Assinaturas',
    type: 'EXPENSE',
    icon: 'repeat',
    sortOrder: 7,
    children: ['Streaming', 'Software', 'Cloud', 'Ginásio'],
  },
  {
    name: 'Seguros',
    type: 'EXPENSE',
    icon: 'shield',
    sortOrder: 8,
    children: ['Automóvel', 'Habitação', 'Vida'],
  },
  {
    name: 'Lazer',
    type: 'EXPENSE',
    icon: 'smile',
    sortOrder: 9,
    children: ['Viagens', 'Cultura', 'Desporto', 'Hobbies'],
  },
  {
    name: 'Compras',
    type: 'EXPENSE',
    icon: 'bag',
    sortOrder: 10,
    children: ['Vestuário', 'Eletrónica', 'Casa', 'Presentes'],
  },
  {
    name: 'Impostos e taxas',
    type: 'EXPENSE',
    icon: 'file-text',
    sortOrder: 11,
    children: ['IRS', 'IMI', 'Taxas bancárias', 'Encargos de financiamento'],
  },
  {
    name: 'Outros',
    type: 'EXPENSE',
    icon: 'more-horizontal',
    sortOrder: 12,
    children: ['Diversos'],
  },
  {
    name: 'Rendimentos',
    type: 'INCOME',
    icon: 'trending-up',
    sortOrder: 1,
    children: ['Salário', 'Subsídios', 'Freelance', 'Reembolsos', 'Juros', 'Outros rendimentos'],
  },
];
