// Assembles report.md from the finding data below (keeps every finding with all required fields).
import { writeFileSync, readFileSync, existsSync } from 'node:fs';

const COMMON = { commit: '71db752', env: 'API `dist` em 127.0.0.1:3343 (NODE_ENV=development), PostgreSQL 17 descartável em 127.0.0.1:5443, base nova por reprodução; Node 24' };
const rep = (id) => `repro/${id}.mjs`;
const freq = (id) => {
  const f = new URL(`../evidence/repro/${id}.txt`, import.meta.url);
  if (!existsSync(f)) return 'reprodução não executada';
  return readFileSync(f, 'utf8').trim().split('\n').at(-1);
};

const F = [];
const add = (o) => F.push(o);

add({ id: 'IMP-001', sev: 'P1', area: 'Deduplicação / pré-visualização web', title: 'Segunda compra legítima igual, num extrato posterior (ou no mesmo ficheiro), aparece como «Duplicado»; marcar as duas duplica',
  pre: 'Conta de dinheiro, cartão de crédito ou cartão alimentação; uma linha já importada.',
  data: '`2026-10-06;MERCADO EXEMPLO;-15.00` (dia 1: uma vez; dia 2: duas vezes). Mês sintético com repetições.', seed: '20261126 e 4242 (cenário A); 99 (cartão/benefício com créditos)',
  steps: '1) Importar o ficheiro com 1 linha e confirmar. 2) Pré-visualizar o ficheiro com 2 linhas iguais. 3) Aceitar o que o ecrã pré-seleciona; em alternativa, marcar as duas.',
  expected: 'Uma linha reconhecida como já importada e a outra como segunda ocorrência por decidir (ADR-0017 / docs 15: a conta nunca fica com mais cópias do que um ficheiro mostrou; é a regra que a confirmação aplica). A pessoa consegue decidir sabendo quantas são novas.',
  observed: 'As DUAS linhas vêm `EXACT` «Movimento idêntico já importado», com o mesmo `duplicateOfId`; nenhuma vem marcada; «Novas 0, Duplicados 2», botão «Importar 0». Predefinições web: 1 movimento / 985,00 em vez de 2 / 970,00. Marcar as duas (o ecrã envia `separateMovement:true` em toda a linha EXACT, ImportPage.tsx 189-196): 3 movimentos / 955,00. Marcar exatamente uma funciona (2 / 970,00), mas nada no ecrã diz que é isso. No mesmo ficheiro, a 2.ª linha igual vem «Linha repetida dentro do próprio ficheiro», desmarcada. A coluna de saldo corrente (genérico, Millennium, Bradesco), que distingue as linhas, não é usada. A confirmação do servidor está certa: enviar todas sem `separateMovement` importa só a nova.',
  evidence: 'evidence/ui/ui1-second-identical-both-duplicate.png, evidence/ui.txt, evidence/scenarioC-E.txt (C1-C7b), evidence/scenarioA-summary-20261126.txt, evidence/scenarioA-extra-seeds.txt, evidence/scenarioB-D.txt (D ui)',
  req: 'POST /imports -> records[0..1].verdict="EXACT", duplicateReason="Movimento idêntico já importado…", duplicateOfId igual.', logs: 'Nenhum erro; HTTP 201.',
  fimp: 'Importações sobrepostas (o uso previsto pelo proprietário) perdem compras repetidas legítimas.',
  fin: 'Mês de 76 movimentos, com as predefinições: faltam 8 (39,80), nos 6 formatos. Quem também marca todos os «Talvez duplicado» (nunca «Duplicado») perde 4 (35,00): são exatamente os casos desta falha. Os outros 4 são «Talvez duplicado» em dias consecutivos: sugestão visível que funciona quando marcada.',
  rule: 'ADR-0017; docs/operations/15 («A conta nunca fica com mais cópias…»); comentário de buildPreview («Nunca exclui em silêncio… o humano decide»); congelamento, interpretação 4 (nunca descarta sozinho). A linha é visível, mas a informação é falsa.',
  rec: 'A pré-visualização deve usar a mesma contagem por posição de `alreadyOnAccount` (k-ésima linha igual é «já importada» só se existirem >= k cópias ativas); a restante deve dizer «o ficheiro mostra N, a conta tem M» e ter uma escolha explícita. A web só deve enviar `separateMovement` após declaração explícita (como a caixa do cartão alimentação).',
  test: 'Integração: importar [A]; pré-visualizar [A,A] -> verdicts [EXACT, não EXACT]; teste web do corpo enviado por ImportPage.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-002', sev: 'P1', area: 'Deduplicação por identificador', title: 'Identificador repetido no mesmo ficheiro: linhas «Novo», pré-selecionadas, e o servidor descarta-as sem motivo',
  pre: 'Mapeamento genérico com «Identificador do banco» apontado a uma coluna não única (ex.: nº de documento 000).', data: '3 movimentos diferentes, todos com id `000`.', seed: 'n/a (determinístico)',
  steps: '1) Pré-visualizar com externalId=ref. 2) Confirmar as linhas pré-selecionadas.', expected: '3 movimentos, ou pré-visualização a avisar que o identificador não é único e a pedir decisão.',
  observed: 'Pré-visualização: 3x NEW, 3 pré-selecionadas. Resposta: `{imported:1, skipped:2, errors:[]}`. Saldo 990,00 em vez de 940,00. Variante: um extrato posterior com o MESMO id para um movimento totalmente diferente (data, texto, valor) dá EXACT «Identificador já importado» sem comparar nada; por API simples é saltado sem erro (na web fica desmarcado e pode ser marcado).',
  evidence: 'evidence/scenarioC-E.txt (E), evidence/repro/IMP-002.txt', req: 'confirm -> {"imported":1,"skipped":2,"errors":[]}', logs: 'Sem registo do motivo.',
  fimp: 'O ecrã promete 3 lançamentos e grava 1; só o contador «Ignoradas: 2» o denuncia.', fin: 'Perda de movimentos legítimos; saldo errado.',
  rule: 'ADR-0021 / congelamento interp. 4: a deteção de duplicados nunca descarta sozinha. A dica do ecrã apresenta o identificador como «o sinal mais forte».',
  rec: 'Detetar identificadores repetidos no lote (não decidir só pelo id quando data/valor/texto diferem), mostrar o motivo e devolver cada linha saltada em `errors`.', test: 'Ficheiro com id repetido e valores diferentes: nunca `imported < selecionadas` sem erro por linha.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-003', sev: 'P1', area: 'Leitor CSV', title: 'Aspas soltas no meio de um campo (ex.: polegadas) engolem linhas inteiras sem erro nem aviso',
  pre: 'Campo não citado que contém `"`.', data: '4 linhas; a 1.ª e a 3.ª com `55"` e `27"` na última coluna.', seed: 'n/a',
  steps: '1) Pré-visualizar. 2) Confirmar as predefinições.', expected: '4 linhas, ou recusa/aviso. RFC 4180: aspas só abrem um campo citado no início do campo.',
  observed: '«Linhas lidas 2, Novas 2, Com erro 0», sem avisos; a 1.ª «descrição» contém as linhas 2 e 3 inteiras. Importados 2 de 4; saldo 950,00 em vez de 900,00. Com uma só aspa, o resto do ficheiro funde-se numa linha (nesse caso com erro «montante inválido» se o montante vier depois; BB: idem, uma linha com erro e as seguintes desaparecem).',
  evidence: 'evidence/ui/ui3-quotes-rows-merged.png, evidence/scenarioF.txt (twoStrayQuotesLastCol, unterminatedQuote, BB unterminated quote)', req: 'POST /imports -> summary.total=2, withErrors=0, warnings=[]', logs: 'nenhum',
  fimp: 'Movimentos desaparecem da pré-visualização; o total «Linhas lidas» confirma o número errado.', fin: 'Perda silenciosa; saldo errado.', rule: 'Pipeline de importação (data-flow §2): revisão humana de todos os registos.',
  rec: 'Só tratar `"` como abertura no início do campo; recusar ficheiro com campo citado não fechado ou com texto após a aspa de fecho; comparar linhas físicas com registos e reportar.', test: 'Fixtures com aspa solta, par de aspas soltas e aspa não terminada.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-004', sev: 'P1', area: 'Adaptadores Banco do Brasil e Bradesco', title: 'Linhas de movimento são descartadas sem qualquer relatório nos extratos BB e Bradesco',
  pre: 'Extrato reconhecido como BB ou Bradesco, em conta BRL.', data: 'Data com ano de 2 dígitos (ex.: ficheiro regravado numa folha de cálculo), data ISO, 31/09, rótulo BB começado por «Saldo», linhas depois de «Total», linha sem crédito nem débito, linhas de continuação do Bradesco.', seed: 'n/a',
  steps: 'Pré-visualizar cada ficheiro e comparar linhas do ficheiro com linhas mostradas.', expected: 'linhas no ficheiro = mostradas + explicitamente reportadas como ignoradas.',
  observed: 'BB: 4 movimentos -> 1 mostrado; «Saldo Devedor - juros» -> descartado. Bradesco: 3 -> 1; secção «Últimos Lançamentos» depois de «Total» -> 2 movimentos fora; linhas de continuação (favorecido) descartadas, ficando dois PIX com descrição genérica. 0 erros, 0 avisos em todos. O texto do ecrã só fala em «saldos, totais e rodapés».',
  evidence: 'evidence/scenarioF.txt («bank layouts»)', req: 'summary.total inferior, warnings=[]', logs: 'nenhum', fimp: 'A pessoa não tem como saber que faltam linhas (o aviso de saldo só existe se houver saldos suficientes).',
  fin: 'Perda silenciosa. Limite da prova: não tenho extratos reais, por isso não afirmo que o banco emite estes casos (em especial a secção após «Total» e o rótulo «Saldo…»); o comportamento do código está provado.',
  rule: 'Brief/pipeline: nenhuma linha desaparece sem ser reportada.', rec: 'Contar e devolver todas as linhas não interpretadas (número, texto, motivo); linha com data não reconhecida e valor preenchido deve ser erro visível; «saldo» só por rótulos exatos conhecidos.', test: 'Para cada adaptador, asserção «linhas = registos + ignoradas reportadas».', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-005', sev: 'P1', area: 'Interpretação de montantes', title: 'Separador decimal errado multiplica por 100 sem erro; o predefinido da web é a vírgula',
  pre: 'Mapeamento genérico.', data: '`-12.50` com separador «,» (predefinido) e `-3,20` com «.».', seed: 'n/a', steps: '1) Na web, escolher colunas sem tocar no separador. 2) Analisar um ficheiro com ponto decimal. 3) Confirmar.',
  expected: 'Linha com erro (`12.50` não é um agrupamento de milhares válido) ou aviso.', observed: '`-12.50` -> `-1250.000000`, «Novo», sem erro, pré-selecionado se houver regra; `1234.56` -> 123456; com «.», `-3,20` -> -320; `1 234,56` -> 123456; `1.234,56` -> 1.23456.',
  evidence: 'evidence/ui/ui4-decimal-default-x100.png, evidence/scenarioF.txt (amounts)', req: 'records[0].amount="-1250.000000", errors=[]', logs: 'nenhum', fimp: 'Única defesa: a pessoa reparar no valor na tabela.', fin: 'Saldo e relatórios errados por um fator de 100 (ou 1000).',
  rule: 'AGENTS.md (integridade monetária); parseAmount diz devolver string decimal fiável.', rec: 'Validar a gramática completa (grupos de 3 dígitos) conforme o separador e recusar o resto; detetar separador incoerente no ficheiro.', test: 'Matriz de formatos com resultado esperado ou erro.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-006', sev: 'P1', area: 'Interpretação de montantes / colunas', title: 'O leitor apaga caracteres desconhecidos: inverte sinais e fabrica valores a partir de texto',
  pre: 'Mapeamento genérico, Millennium ou qualquer coluna de valor.', data: '`−12,50` (U+2212), `–12,50`, `12,50 D`, `1.5e3`, `12,50 (2x)`, `REF 123`, `=1+2`, linha com `;` não citado na descrição, cabeçalho `amount` repetido.', seed: 'n/a',
  steps: 'Pré-visualizar cada valor.', expected: 'Valor correto ou linha com erro.', observed: 'Menos unicode/travessão -> POSITIVO; `12,50 D` -> positivo; `1.5e3` -> 1.53; `12,50 (2x)` -> 12.502; `REF 123` -> 123; `;` extra na descrição desloca colunas e importa +123 em vez de -45,00; com cabeçalho repetido é lida a ÚLTIMA coluna; colunas a mais são ignoradas sem aviso. Em débito/crédito, ambas preenchidas -> o crédito é ignorado sem aviso.',
  evidence: 'evidence/scenarioF.txt', req: 'errors=[] em todos', logs: 'nenhum', fimp: 'Linhas corrompidas apresentadas como válidas.', fin: 'Sinal invertido e valores inventados.', rule: 'AGENTS.md (dinheiro exato); parser sem validação do texto original.',
  rec: 'Lista fechada de símbolos/códigos aceites (início/fim); tratar sinais unicode e sufixos D/C explicitamente; erro para o resto, para número de células diferente do cabeçalho e para cabeçalhos repetidos.', test: 'Testes de tabela em parseAmount e toRows.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-007', sev: 'P1', area: 'Adaptador Banco do Brasil', title: 'Valor BB com sufixo «D» é importado como entrada, e a conferência de saldos passa',
  pre: 'Conta BRL; extrato BB com `"60,00 D"` (formato que o próprio código diz que «some exports write»).', data: 'Saldo anterior 1.000,00; compra `60,00 D`; saldo final 940,00.', seed: 'n/a', steps: 'Pré-visualizar e confirmar.',
  expected: '-60,00 e saldo 940,00.', observed: '+60.000000, warnings=[] (brlToCents lê D como débito e o saldo «confere»; parseAmount, usado para importar, deita fora o D). A linha é oferecida como receita; confirmada com categoria de receita, o saldo fica 1.060,00. Com «Tipo=Saída» acrescenta-se «-» e fica negativo.',
  evidence: 'evidence/scenarioF.txt (BB D/C suffix)', req: 'records[0].amount="60.000000", warnings=[]', logs: 'nenhum', fimp: 'A salvaguarda de saldos dá falsa confiança.', fin: 'Erro de 2x o valor por linha. Não verificado se exportações BB reais usam o sufixo; o código trata-o como suportado.',
  rule: 'Contradição interna brands-banks.ts (brlToCents vs montante entregue ao normalizador).', rec: 'Entregar ao normalizador o valor já convertido por brlToCents (string) e fazer a conferência sobre o mesmo valor que é importado.', test: 'BB com D/C: montante importado == montante da conferência.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-008', sev: 'P1', area: 'Importação de cartão de crédito', title: 'Linha de pagamento já importada cria SEGUNDO pagamento (extrato sobreposto ou dois separadores)',
  pre: 'Cartão com fatura em dívida; linha positiva de pagamento no extrato.', data: 'Compra 1000,00; `PAGAMENTO RECEBIDO;300.00`.', seed: 'n/a',
  steps: 'A) Importar o pagamento; carregar o extrato seguinte (a mesma linha vem «Duplicado»), escolher «Pagamento da fatura», conta e fatura; confirmar. B) Dois separadores com o mesmo ficheiro, confirmar ambos (em série ou em paralelo).',
  expected: 'Recusa ou «já importada» como em todas as outras linhas (1 pagamento; banco 4700,00; cartão -700,00). Só criar com declaração «é outro movimento».',
  observed: '`{imported:1, errors:[]}` sem `separateMovement`: 2 pagamentos, banco 4400,00, cartão -400,00. Em série 1/1; paralelo 10/10. Na mesma pré-visualização, o servidor ainda sugere «pagamento» pela descrição e `existingPayment=null` (o pagamento que já tem a linha é excluído). Também após conciliação banco+cartão (H7). `importCardPayment` não chama `alreadyOnAccount` nem usa o bloqueio `import:<conta>`; `cardPaymentsFrom` exclui `holdsLineOf`. A verificação de duplicado só vê pagamentos AINDA SEM linha do cartão.',
  evidence: 'evidence/scenarioCard.txt (K1, K2, H7)', req: 'confirm {cardLine:"PAYMENT",paymentFromAccountId,statementId} -> {"imported":1,"skipped":0,"errors":[]}', logs: 'Sem audit `import.duplicate_overridden`.',
  fimp: 'Na web, o caso A exige escolher o tipo numa linha com selo «Duplicado»; o caso B não tem selo nenhum.', fin: 'Dinheiro sai duas vezes do banco; dívida e fatura erradas. Reversível anulando um pagamento. Limitado pela dívida em aberto, salvo «excedente».',
  rule: 'ADR-0021 C9 §3 («O mesmo dinheiro não entra duas vezes»; criar outro só se a pessoa disser que é outro); ADR-0024 D16 §4; changelog.', rec: 'No ramo PAYMENT: bloqueio `import:<conta>` + `alreadyOnAccount` dentro da transação, salvo `separateMovement` auditado.', test: 'Integração: extrato sobreposto e duas pré-visualizações com cardLine PAYMENT.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-009', sev: 'P2', area: 'Concorrência banco/cartão', title: 'Confirmar ao mesmo tempo a linha do banco (despesa) e a do cartão (pagamento) tira o dinheiro duas vezes',
  pre: 'Nenhum pagamento registado; duas pré-visualizações abertas.', data: '-300,00 no banco; +300,00 no cartão, mesmo dia.', seed: 'n/a', steps: 'POST dos dois confirm em paralelo.', expected: 'Um deles recusado com «Possível duplicado» (como acontece em série).',
  observed: '201/201, imported 1+1, banco com 2 saídas: 20 de 20. Em série (K4, K5, K6b) a recusa funciona. Os dois caminhos usam bloqueios diferentes (`import:<conta banco>` vs bloqueio do cartão).', evidence: 'evidence/scenarioCard.txt (K6)', req: 'ambos {"imported":1,"errors":[]}', logs: 'nenhum',
  fimp: 'Exige duas confirmações quase simultâneas (dois separadores/dois membros): raro, por isso P2 apesar de o efeito ser duplicação.', fin: 'Saída duplicada, reversível por anulação.', rule: 'ADR-0021 C9 §3.', rec: 'Os dois caminhos devem bloquear a conta bancária de origem na mesma ordem antes de verificar.', test: 'Integração concorrente banco x cartão.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-010', sev: 'P2', area: 'UI de importação / conciliação com manuais', title: 'A web não permite ligar uma linha importada a um movimento manual: só ignorar ou duplicar',
  pre: 'Movimento manual de 40,00; extrato com a mesma compra.', data: '`LOJA EXEMPLO;-40.00`.', seed: 'n/a', steps: 'Importar na web.', expected: 'A sugestão «ligar» que a API devolve (`linkCandidate`) é apresentada.',
  observed: 'Só selo «Talvez duplicado»; nenhum controlo «Ligar» (a palavra não aparece; `linkCandidate` não existe em apps/web/src nem no bundle). Marcar -> 2 movimentos, 920,00. Não marcar -> a linha volta em todos os extratos seguintes e o movimento nunca fica com proveniência. Ligar só por API funciona (960,00, depois EXACT). O ecrã de cartão alimentação também não liga.',
  evidence: 'evidence/ui/ui2-manual-no-link-control.png, evidence/scenarioG-H.txt (G1)', req: 'records[0].linkCandidate={transactionId,daysApart:0}', logs: 'nenhum', fimp: 'Fluxo manual->importação sem conciliação.', fin: 'Risco de duplicação por decisão induzida; contorno: deixar desmarcada.',
  rule: 'docs/operations/01-current-state (a importação «só sugere ligação»): na web nem a sugestão aparece. Se o proprietário considerar que é funcionalidade nova (congelamento), reclassificar como limitação e documentar.', rec: 'Apresentar a escolha ignorar/ligar/outro movimento (como já existe para pagamentos de cartão).', test: 'Teste web de ImportPage com linkCandidate.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-011', sev: 'P2', area: 'Resposta da confirmação', title: 'Linhas escolhidas que o servidor não importa contam só em «Ignoradas», sem linha nem motivo',
  pre: 'Linha marcada que colide com a contagem de cópias, ligação recusada ou escolha incompleta.', data: 'Mesma linha com valor `-40` em vez de `-40.00`; ligação sugerida a movimento que já tem linha desta conta.', seed: 'n/a',
  steps: 'Marcar e confirmar.', expected: '`errors` com linha e motivo.', observed: '`{imported:0, skipped:1, errors:[]}` nos dois casos; o 1.º vem «Talvez duplicado» na pré-visualização mas é recusado como cópia exata; o 2.º é uma sugestão (`linkCandidate`) do próprio servidor que ele recusa sempre. Com o lote sem erros passa a «Confirmada».',
  evidence: 'evidence/scenarioC-E.txt (E amount -15), evidence/scenarioG-H.txt (G1b, G1c)', req: '{"imported":0,"skipped":1,"errors":[]}', logs: 'nenhum', fimp: 'Impossível saber o que ficou de fora; é o que torna IMP-002 silencioso.', fin: 'Indireto.',
  rule: 'Comentário do próprio serviço («a refused line is reported»).', rec: 'Devolver todas as linhas não importadas com motivo; não sugerir ligação a movimentos que já têm linha da conta.', test: 'skipped == errors/ignoradas explicadas.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-013', sev: 'P2', area: 'Desempenho / limites', title: 'Ficheiros dentro do limite anunciado (5000 linhas, 1 MB) falham com 500 (P2028) e a análise demora dezenas de segundos',
  pre: 'Base quase vazia.', data: 'CSV genérico de 100 a 5000 linhas.', seed: 'n/a', steps: 'POST /imports.', expected: 'Análise concluída em tempo razoável, ou limite honesto.',
  observed: '100 linhas 1,0 s; 1000 6,3 s; 2000 16 s; 3000 22 s; 4000 -> 500 `P2028` aos 5 s; 5000 -> 34 s num ensaio e 500 noutro. Confirmar 1000: 21 s; 2000: 53 s. 5001 -> 400 correto; >1 MB -> 413 correto. O 500 vem da transação interativa (timeout 5 s) com um INSERT por linha; não deixou lotes órfãos (11 file_objects = 11 batches).',
  evidence: 'evidence/scenarioPerf.txt, evidence/repro/IMP-013.txt', req: '500 {"detail":"Prisma P2028"} (dev)', logs: 'unhandled_error', fimp: 'Primeira carga de histórico falha de forma intermitente; confirmações longas aumentam a exposição a IMP-014.', fin: 'Sem corrupção.', rule: 'Limite 5000 em createBatch.',
  rec: 'createMany, consultas de pré-visualização em bloco, timeout explícito ou limite real.', test: 'Integração com 5000 linhas.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-014', sev: 'P2', area: 'Atomicidade / rastreabilidade', title: 'Confirmação interrompida: N movimentos gravados, mas o histórico diz «Por confirmar, 0 importadas» e não há auditoria do lote',
  pre: 'Lote de 600 linhas.', data: 'sintéticos', seed: 'n/a', steps: 'SIGKILL da API (ou `docker restart` do PostgreSQL próprio) com ~45 linhas gravadas; inspecionar; repetir.',
  expected: 'Tudo ou nada, ou estado parcial identificável e auditado.', observed: 'API morta: 45 movimentos; BD reiniciada: 46 e resposta 500. Lote PREVIEWED, importedRecords=0, confirmedAt=null, 0 eventos import.confirmed. POSITIVO: cada linha é atómica (0 flags sem movimento, 0 desequilíbrios, 0 sem auditoria/conciliação); repetir o mesmo lote importa só o resto (555/554) e confirmar também um novo carregamento importa 0; final 600/600, diferença 0. O mesmo vale para qualquer erro não-HTTP a meio (aborta o ciclo).',
  evidence: 'evidence/scenarioKill.txt', req: '500 após restart da BD', logs: 'unhandled_error (Prisma)', fimp: 'O histórico mente e a pessoa pode achar que nada entrou.', fin: 'Saldos parciais até repetir; sem duplicação.',
  rule: 'docs/operations/01-current-state fala em «confirmação atómica de importações»; o código define atomicidade por linha. Contradição a resolver.', rec: 'Registar início da confirmação e atualizar contador/auditoria por linha (ou estado PARTIAL); corrigir a documentação.', test: 'Integração com falha injetada na linha N.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-015', sev: 'P2', area: 'Moeda / Millennium', title: 'Extrato Millennium que declara EUR é aceite numa conta BRL (só aviso) e gravado 1:1 como BRL',
  pre: 'Conta BRL.', data: '`Moeda:;EUR`, compra -3.29.', seed: 'n/a', steps: 'Pré-visualizar e confirmar predefinições.', expected: 'Recusa, como no BB/Bradesco.', observed: 'Aviso «A moeda do extrato (EUR) difere…», linha pré-selecionada; grava 3,29 BRL. A moeda mostrada na pré-visualização é a da conta. Relacionado: a web não tem mapeamento de coluna de moeda, e sem esse mapeamento a moeda do ficheiro é ignorada (com ele, a confirmação recusa corretamente).',
  evidence: 'evidence/scenarioF.txt', req: 'warnings=[…EUR…BRL]', logs: 'nenhum', fimp: 'Depende de a pessoa ler o aviso.', fin: 'Conversão silenciosa 1:1.', rule: 'Comentário em createBatch: «booking reais as euros would be a silent conversion at 1:1»; BRL e EUR nunca se somam.', rec: 'Recusar também quando o bloco de metadados indica outra moeda.', test: 'Millennium EUR em conta BRL -> 400.', state: 'Confirmado e reproduzido' });

add({ id: 'IMP-012', sev: 'P3', area: 'Consistência pré-visualização/confirmação', title: 'Duas regras de igualdade diferentes (impressão digital vs confirmação)',
  pre: '—', data: '`CAFE CENTRAL, LDA` vs `CAFE CENTRAL LDA`; `Ψωμί` vs `東京ラーメン`.', seed: 'n/a', steps: 'Ver repro.', expected: 'O mesmo critério nos dois passos.',
  observed: 'Só pontuação: pré-visualização EXACT, mas confirmar sem `separateMovement` importa de novo (2 movimentos). A web envia sempre a flag em EXACT, logo o impacto direto é da API. Descrições sem letras latinas normalizam para vazio: duas lojas diferentes -> 2.ª «Linha repetida». Id alterado com resto igual: EXACT na pré-visualização, importado pela confirmação. Valor `-15` vs `-15.00`: impressão digital diferente (cai em «Talvez»).',
  evidence: 'evidence/scenarioC-E.txt (C9, E)', req: '—', logs: '—', fimp: 'Vereditos que não antecipam o que o servidor fará.', fin: 'Duplicação possível por API.', rule: 'Comentário «same rule as the confirmation».', rec: 'Uma única função de igualdade; não apagar letras não latinas.', test: 'Propriedade: EXACT <=> confirmação simples recusa.', state: 'Confirmado e reproduzido' });

const small = (id, area, title, observed, extra) => add({ id, sev: 'P3', area, title, pre: '—', data: 'sintéticos (ver repro)', seed: 'n/a', steps: `Ver ${rep(id)}.`, observed, req: 'ver evidence/repro', logs: '—', state: 'Confirmado e reproduzido', ...extra });

small('IMP-016', 'Validação', 'NUL, montante gigante ou surrogate isolado dão HTTP 500', 'Os três -> 500 (em desenvolvimento o detalhe inclui caminho e consulta Prisma; em produção a mensagem é genérica, por leitura de código). Nada é gravado, mas um só carácter impede o ficheiro todo.', { expected: 'Linha com erro ou 400.', fimp: 'Ficheiro inimportável sem indicar a linha.', fin: 'nenhum', rule: 'I7/I10', rec: 'Validar por linha antes do INSERT.', test: 'Fixtures hostis -> 201 com erro por linha ou 400.', evidence: 'evidence/scenarioF.txt' });
small('IMP-017', 'Rastreabilidade', 'O «registo original» guardado não é o original (BB/Bradesco reconstruído; colunas repetidas/extra perdidas)', 'rawData BB = {Data, Montante, Descrição, Referência}: sem Tipo, colunas originais ou saldo. Cabeçalho repetido colapsa; células extra perdem-se. O ficheiro é guardado como a string recebida re-codificada em UTF-8 (sha256 confere com o conteúdo enviado, não necessariamente com os bytes do banco se a web descodificou Windows-1252: por leitura de código). Vereditos mostrados não são persistidos (isDuplicate/duplicateOfId nunca escritos). A imutabilidade de rawData é só da aplicação (a BD aceita UPDATE).', { expected: 'Linha original integral (schema: «preservada integralmente. Imutável»).', fimp: 'Reconstrução só pelo ficheiro.', fin: 'nenhum direto', rule: 'I8; schema.prisma; data-flow §2', rec: 'Guardar as células originais por posição e os bytes originais.', test: 'rawData == linha do ficheiro.', evidence: 'evidence/scenarioIso.txt' });
small('IMP-018', 'API de pré-visualização', 'GET /imports/:id/preview esquece os erros; a confirmação aceita linhas que a análise marcou com erro', 'POST: errors=["Descrição vazia."]; GET: errors=[] e NEW; confirmar importa como «Movimento importado». A web não usa o GET.', { expected: 'Mesmos erros; linha com erro não confirmável.', fimp: 'Clientes da API enganados.', fin: 'baixo', rule: 'contrato da pré-visualização', rec: 'Persistir erros ou recalcular a partir de rawData; validar na confirmação.', test: 'POST == GET.', evidence: 'evidence/scenarioF.txt' });
small('IMP-019', 'Datas', 'Datas malformadas aceites', '`01/01/202` -> ano 0202; `01/10/20261` e `01-10-2026 lixo` -> aceites; `01/10/0026` -> 2026. Bem recusadas: 31/02, 29/02/2026, 13/13, MDY impossível. Com formato «ISO», um valor dd/mm é lido como DMY sem aviso.', { expected: 'Erro na linha.', fimp: 'Movimento numa data errada, visível na tabela.', fin: 'período errado', rule: 'comentário de parseDate (não adivinhar)', rec: 'Ancorar as expressões e limitar o intervalo de anos; respeitar o formato declarado.', test: 'Tabela de datas.', evidence: 'evidence/scenarioF.txt' });
small('IMP-020', 'Emparelhamento', '/transfers/candidates só considera os 2000 movimentos mais recentes do período, sem o dizer', 'Com 1 par válido: 1 candidato; depois de 2000 movimentos mais recentes noutra conta: 0 candidatos e nenhum indicador de truncagem (`take: 2000`). Descoberto quando H1-H4 deram 0 candidatos na base partilhada do arnês.', { expected: 'Todos, paginação ou aviso.', fimp: 'Pares deixam de ser propostos; transferências continuam a contar como despesa+receita.', fin: 'Relatórios inflacionados em volumes altos.', rule: '—', rec: 'Pré-filtrar por par possível ou sinalizar truncagem.', test: '>2000 movimentos.', evidence: 'evidence/repro/IMP-020.txt' });
small('IMP-021', 'UI cartão alimentação', 'Importação do cartão alimentação lê sempre UTF-8: ficheiro Windows-1252 fica com «�»', 'Cabeçalho oferecido «Descri��o»; descrição «PADARIA S�O JO�O EXEMPLO» (BenefitImport usa `file.text()`; ImportPage tem recurso Windows-1252). A importação grava o texto corrompido; regras de categorização e a comparação com o mesmo extrato bem codificado deixam de coincidir (consequência na deduplicação não testada).', { expected: 'Mesmo comportamento da importação principal.', fimp: 'Texto corrompido permanente.', fin: 'Risco de duplicação entre codificações (não testado).', rule: '—', rec: 'Reutilizar decodeText.', test: 'Teste web com bytes latin1.', evidence: 'evidence/ui/ui5-benefit-latin1.png, evidence/ui5.txt' });
small('IMP-022', 'UI de mapeamento', 'Voltar uma coluna opcional a «Nenhuma» faz a análise falhar com «Um ou mais campos são inválidos»', 'A web envia `""` (ImportPage 612, 633, 652) e a API recusa com 400 (`mapping.externalId`/`debit`). A mensagem não diz qual campo. Confirmado por API com o mesmo corpo; clique no browser não executado.', { expected: '"" equivale a ausente.', fimp: 'Bloqueio confuso, p.ex. ficheiro só com débito; contorno: Recomeçar.', fin: 'nenhum', rule: '—', rec: 'Converter "" em undefined na web.', test: 'Teste web.', evidence: 'evidence/ui-empty-column.txt' });

const order = (a) => `${a.sev}-${a.id}`;
F.sort((a, b) => order(a).localeCompare(order(b)));

const block = (f) => `### ${f.id} — ${f.title}

- **Gravidade:** ${f.sev} · **Área:** ${f.area} · **Estado:** ${f.state}
- **Commit:** ${COMMON.commit} · **Ambiente:** ${COMMON.env}
- **Pré-condições:** ${f.pre}
- **Dados sintéticos:** ${f.data} · **Seed:** ${f.seed}
- **Passos exatos:** ${f.steps} Reprodução autónoma: \`${rep(f.id)}\`.
- **Esperado:** ${f.expected}
- **Observado:** ${f.observed}
- **Evidência:** ${f.evidence}
- **Pedido/resposta (sanitizados):** ${f.req}
- **Logs relevantes:** ${f.logs}
- **Impacto funcional:** ${f.fimp}
- **Impacto financeiro/segurança:** ${f.fin}
- **Frequência:** determinística salvo indicação no «Observado»; execução final da reprodução em base nova: \`${freq(f.id)}\`
- **Regra/ADR:** ${f.rule}
- **Recomendação:** ${f.rec}
- **Teste de regressão proposto:** ${f.test}
`;

const head = readFileSync(new URL('./report-head.md', import.meta.url), 'utf8');
const tail = readFileSync(new URL('./report-tail.md', import.meta.url), 'utf8');
const counts = ['P0', 'P1', 'P2', 'P3'].map((s) => `${s}: ${F.filter((f) => f.sev === s).length}`).join(' · ');
writeFileSync(new URL('../report.md', import.meta.url), `${head.replace('{{COUNTS}}', counts)}\n## c) Achados\n\n${F.map(block).join('\n')}\n${tail}`);
console.log(counts, F.length);
