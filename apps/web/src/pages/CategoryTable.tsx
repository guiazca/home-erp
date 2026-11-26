import type { CategoryTotal } from '../lib/api';
import { DataTable } from '../ui';

/** Expenses by category: gross, refunds and net, as computed by the API. */
export function CategoryTable({ caption, rows, money }: { caption: string; rows: CategoryTotal[]; money: (v: string) => string }) {
  if (rows.length === 0) return null;
  return (
    <DataTable<CategoryTotal>
      caption={caption}
      rows={rows}
      rowKey={(c) => c.categoryId}
      columns={[
        { header: 'Categoria', cell: (c) => c.name },
        { header: 'Brutas', numeric: true, cell: (c) => money(c.gross) },
        { header: 'Reembolsos', numeric: true, cell: (c) => money(c.refunds) },
        { header: 'Líquidas', numeric: true, cell: (c) => money(c.total) },
      ]}
    />
  );
}
