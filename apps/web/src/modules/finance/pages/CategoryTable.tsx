import { useTranslation } from 'react-i18next';
import type { CategoryTotal } from '../../../lib/api';
import { DataTable } from '../../../ui';

/** Expenses by category: gross, refunds and net, as computed by the API. */
export function CategoryTable({ caption, rows, money }: { caption: string; rows: CategoryTotal[]; money: (v: string) => string }) {
  const { t } = useTranslation('report');
  if (rows.length === 0) return null;
  return (
    <DataTable<CategoryTotal>
      caption={caption}
      rows={rows}
      rowKey={(c) => c.categoryId}
      columns={[
        { header: t('categoryTable.category'), cell: (c) => c.name },
        { header: t('categoryTable.gross'), numeric: true, cell: (c) => money(c.gross) },
        { header: t('categoryTable.refunds'), numeric: true, cell: (c) => money(c.refunds) },
        { header: t('categoryTable.net'), numeric: true, cell: (c) => money(c.total) },
      ]}
    />
  );
}
