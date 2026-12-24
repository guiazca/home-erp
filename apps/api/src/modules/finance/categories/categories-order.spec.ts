import { describe, expect, it } from 'vitest';
import { CategoriesService } from './categories.controller';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

// UI-029: the seed's sortOrder interleaves subcategories of different parents
// (every parent has a first child), so the flat list read as random.
const row = (id: string, name: string, parent: string | null, sortOrder: number) => ({
  id,
  name,
  type: 'EXPENSE',
  parentId: parent ? `p-${parent}` : null,
  parent: parent ? { name: parent } : null,
  sortOrder,
});

describe('CategoriesService.flat order (UI-029)', () => {
  it('lists categories alphabetically by parent, then by subcategory', async () => {
    const rows = [
      row('1', 'Automóvel', 'Seguros', 0),
      row('2', 'Combustível', 'Transporte', 0),
      row('3', 'Consultas', 'Saúde', 0),
      row('4', 'Supermercado', 'Alimentação', 0),
      row('5', 'Café', 'Alimentação', 2),
      row('6', 'Água', 'Moradia', 5),
      row('7', 'Renda', 'Moradia', 0),
      row('8', 'Outros', null, 9),
    ];
    const prisma = { category: { findMany: () => Promise.resolve(rows) } } as unknown as PrismaService;

    const paths = (await new CategoriesService(prisma).flat('h')).map((c) => c.path);

    expect(paths).toEqual([
      'Alimentação / Café',
      'Alimentação / Supermercado',
      'Moradia / Água',
      'Moradia / Renda',
      'Outros',
      'Saúde / Consultas',
      'Seguros / Automóvel',
      'Transporte / Combustível',
    ]);
  });
});
