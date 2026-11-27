// Observation outside the claims: value cell with a dot decimal in the Banco do Brasil layout (no quotes, no CR involved).
import { hardTimeout, base, setup, bankAccount, upload, brief, out, MAP, finish } from './h.mjs';
hardTimeout();
const { c } = await setup(base(), 'obs');
const acc = await bankAccount(c, 'Conta', 'BRL');
const p = await upload(c, acc, 'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento\n01/10/2026,Saldo Anterior,,0,1000.00,\n10/10/2026,Compra,LOJA,1,-300.00,Saída\n10/10/2026,S A L D O,,0,700.00,\n', MAP);
out('preview', brief(p.records)); out('warnings', p.warnings);
finish(false, 'observation only');
