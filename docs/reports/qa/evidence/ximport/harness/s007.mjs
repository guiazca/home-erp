// IMP-007: "D" suffix in Banco do Brasil layout.
import { world, short, log, must } from './lib.mjs';
const w = await world('i007', { currency: 'BRL' });
const H = 'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento';
for (const [label, kind1, kind2] of [['D suffix, type Saída', 'Saída', 'Saída'], ['D suffix, type empty', '', '']]) {
  const t = [H, '01/10/2026,Saldo Anterior,,0,"1.000,00",', `02/10/2026,Compra,LOJA QA,1,"60,00 D",${kind1}`, `02/10/2026,Compra,LOJA QB,2,"40,00 D",${kind2}`, '02/10/2026,S A L D O,,0,"900,00",'].join('\n');
  const p = await w.preview(t);
  log(label, p.records.map((r) => r.amount), p.warnings);
}
