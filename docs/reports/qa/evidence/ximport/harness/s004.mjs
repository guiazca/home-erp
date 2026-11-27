// IMP-004: silent drops in Banco do Brasil / Bradesco layouts.
import { world, short, log, must } from './lib.mjs';
const w = await world('i004', { currency: 'BRL' });
const BBH = 'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento';
const run = async (label, text, expected) => {
  const r = await w.upload(text);
  log(`--- ${label}: HTTP ${r.status}; movements written in file = ${expected}`);
  if (r.status >= 400) return log(r.json.detail);
  log('read', r.json.records.length, r.json.detectedBank?.code, short(r.json.records).map((x) => `${x.date} ${x.amount} ${x.desc} err=${x.errors}`), 'warnings:', r.json.warnings);
};
await run('BB bad date formats, no balances', [BBH,
  '02/10/2026,Compra,LOJA A,1,"-10,00",Saída',
  '03/10/26,Compra,LOJA DOIS DIGITOS,2,"-20,00",Saída',
  '2026-10-04,Compra,LOJA ISO,3,"-30,00",Saída',
  '31/09/2026,Compra,LOJA DATA IMPOSSIVEL,4,"-40,00",Saída',
  '05-10-2026,Compra,LOJA HIFEN,5,"-50,00",Saída'].join('\n'), 5);
await run('BB label starting Saldo', [BBH,
  '02/10/2026,Compra,LOJA A,1,"-10,00",Saída',
  '03/10/2026,Saldo devedor - juros,ENCARGOS QA,2,"-25,00",Saída',
  '04/10/2026,Saldo Devedor,JUROS QA,3,"-5,00",Saída'].join('\n'), 3);
await run('BB same drop WITH balances', [BBH,
  '01/10/2026,Saldo Anterior,,0,"1.000,00",',
  '02/10/2026,Compra,LOJA A,1,"-10,00",Saída',
  '03/10/26,Compra,LOJA DOIS DIGITOS,2,"-20,00",Saída',
  '03/10/2026,S A L D O,,0,"970,00",'].join('\n'), 2);
const BRH = 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)';
await run('Bradesco rows after Total', [BRH,
  '02/10/2026;COMPRA ANTES;1;;10,00;990,00',
  'Total;;;0,00;10,00;',
  '03/10/2026;COMPRA DEPOIS DO TOTAL;2;;20,00;970,00'].join('\n'), 2);
await run('Bradesco continuation lines and short dates', [BRH,
  '02/10/2026;PIX ENVIADO;1;;10,00;990,00',
  ';DESTINATARIO FICTICIO;;;;',
  '03/10/2026;PIX ENVIADO;1;;10,00;980,00',
  ';OUTRO DESTINATARIO;;;;',
  '04/10/26;COMPRA ANO CURTO;3;;7,00;'].join('\n'), 3);
await run('Bradesco row with amount but no date', [BRH,
  '02/10/2026;COMPRA A;1;;10,00;990,00',
  ';SEGUNDO MOVIMENTO SEM DATA REPETIDA;2;;33,00;957,00'].join('\n'), 2);
