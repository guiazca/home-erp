import { useState } from 'react';

/**
 * Estado de paginação por cursor (DE-12, issue #173).
 *
 * O cursor fica associado à chave dos filtros: ao mudar pesquisa ou filtro, a
 * chave muda e o cursor volta a `null` na mesma renderização, sem pedir a
 * página antiga com filtros novos. A chave deve incluir tudo o que altera o
 * conjunto de linhas (pesquisa, datas, conta, moeda, tipo).
 */
export function useCursorPaging(filterKey: string) {
  const [state, setState] = useState<{ key: string; cursor: string | null }>({ key: filterKey, cursor: null });
  const cursor = state.key === filterKey ? state.cursor : null;
  return {
    cursor,
    goTo: (next: string | null) => setState({ key: filterKey, cursor: next }),
    reset: () => setState({ key: filterKey, cursor: null }),
  };
}
