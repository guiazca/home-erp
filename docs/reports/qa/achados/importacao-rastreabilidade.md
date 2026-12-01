# Achados — rastreabilidade das importações, linha a linha (TRC)

**Relatório FINAL do bloco** (27/11, antes das 00:15; o parcial era de 26/11). Commit
`71db752`; API e PostgreSQL 17 próprios; dados sintéticos; sementes 20261126 e
424242; **parte web executada** num Chrome sem interface com a rede de fundo
desativada (10 processos, ligações só ao loopback). **[Revisão cruzada](#revisão-cruzada-xci-2711)
feita (27/11) para os principais; não repetida pela coordenação.** Os **22** achados têm reprodução
(22/22 saíram com 1, cada uma em base nova; a saída 0 não está verificada, por
não haver código corrigido). Instrumentos em
[`evidence/imptrace/`](../evidence/imptrace/) (**45 ficheiros ficaram fora do
git** pelo secret scan, sem alterações; estão na cópia local,
[lista](../evidence/README.md)).

## Critérios obrigatórios do proprietário

| Critério | Veredicto | Porquê |
| --- | --- | --- |
| C1 — rastreabilidade de **cada** linha | **NÃO CUMPRE** | Linhas físicas nunca reportadas (em branco, só separadores, preâmbulo, descartadas nos layouts BR); números de linha diferentes dos do ficheiro; a API não diz se uma linha foi importada, com que movimento, nem porque não; o motivo não é guardado. **Positivo:** nas linhas importadas, a **base** mantém a ligação e ela resiste a anulação, recategorização, emparelhamento e arquivo |
| C2 — sem perda silenciosa | **NÃO CUMPRE** | TRC-002, 003, 004, 005, 007, 011 |
| C3 — duplicações impedidas | **NÃO CUMPRE** | TRC-001 (5/5 em paralelo e também em sequência); ver 006 e 013. **Passaram:** mesmo lote em concorrência 15/15; dois lotes com a mesma linha 50/50 (exceto pagamentos); reimportar após emparelhar |
| C4 — pré-visualização = confirmação | **NÃO CUMPRE** | TRC-001, 004, 005, 009, 012, 013, 014, 021. **Positivo:** nos caminhos de criação, **0 diferenças em 2090 movimentos** (data, valor, moeda, descrição, conta, categoria escolhida, tipo, proveniência) |

## Demonstrado no ecrã (27/11)

Os quatro critérios **não são cumpridos também usando só a aplicação web**.

| Achado | No ecrã |
| --- | --- |
| **TRC-004** | Duas linhas iguais: marcadas de cima para baixo, entram 2; **de baixo para cima, entra 1** («Importadas: 1. Ignoradas: 1.»). Com uma regra que pré-seleciona uma linha, **desmarcar e voltar a marcar** também faz perder uma (2/2 nas ordens invertidas). A importação de cartão alimentação **não** é afetada |
| TRC-005 | 3 linhas «Novo» marcadas → 1 movimento |
| **TRC-001** | Segundo pagamento criado **com a caixa «não é um movimento já registado» visível e por marcar** |
| **TRC-006** | **Um único visto** numa linha «Duplicado» envia a declaração de «outro movimento» sem a mostrar: **2 rendas de 700**, com auditoria de uma declaração que a pessoa não leu |
| TRC-002 | «Linhas lidas 3, Com erro 0» para 6 linhas de dados |
| TRC-008 | O histórico não é clicável; um lote pendente não se reabre |
| TRC-017 | Com um ficheiro UTF-16, **o ecrã mostra texto interno do Prisma com o caminho no servidor** (em desenvolvimento; produção não executada) |
| TRC-018 | O ecrã oferece as colunas e depois diz que não existem |
| **TRC-022 (novo, P3)** | Depois de «Recomeçar», o campo do identificador mostra «Nenhuma» mas **envia a coluna anterior** |

Não demonstrado no ecrã: TRC-003, 010, 011, 013, 014, 015, 016, 019, o passo
«extrato reconhecido» e a variante de sobreposição do TRC-006.

**Novidades face ao parcial:** `SIGKILL` real a meio de 3 000 linhas (107
movimentos gravados, lote «0 importadas», sem auditoria; repetir completa
3 000 sem duplicar) · TRC-001 também em BRL, com pagamento ligado e depois
reimportado, e por `allowExcess` · o contorno do TRC-014 (recarregar) funciona ·
limites de 5 001 linhas (400) e de tamanho (413) respeitados · Windows-1252 e
UTF-8 com BOM corretos no ecrã.

## Reconciliação (oráculo próprio, micro-unidades)

- 48 ficheiros por semente (banco, cartão, refeição; EUR e BRL). Linhas físicas
  = cabeçalhos + registos + não cobertas: 1524 = 48 + 1390 + 86; 1571 = 48 +
  1430 + 93. A equação **só fecha por contagem externa**: o produto não informa o
  destino das linhas.
- Por ordem do ficheiro, selecionado = livro, **diferença 0** em EUR e BRL.
- **Por ordem inversa, há perda:** EUR −2 693,75 e BRL −3 355,12 (semente 1);
  EUR −625,45 e BRL −3 575,94 (semente 2); 17 linhas ignoradas por semente
  (TRC-004).
- Com linhas em branco e multilinha: 328/361 e 321/366 registos com **número de
  linha errado**.

## P1 segundo este bloco

| ID | Defeito | Observado | Igual a |
| --- | --- | --- | --- |
| TRC-001 | A mesma linha de pagamento de cartão cria dois pagamentos | 2 débitos de 100; dívida 300 → 100; sem pedir decisão nem auditar. Contradiz ADR-0021 | **IMP-008** (P1) |
| TRC-002 | Aspas num campo sem aspas juntam linhas (`Monitor 27"`) | 6 linhas → 3 registos; um fica com a data de uma linha e o valor **−9,00 em vez de −199,00**, sem aviso | **IMP-003** (P1) |
| **TRC-003** | Um `CR` isolado funde duas linhas | É contabilizado **−2,102026 em vez de −2,10** e outro movimento desaparece | **Novo.** Gatilho (fins de linha mistos) provavelmente raro; não validado com extratos reais |
| **TRC-004** | A **ordem da seleção** apaga uma linha legítima | Dois cafés iguais, confirmados por ordem inversa: 1 importado, 1 ignorado, `errors: []`, lote fechado. A web envia pela ordem em que se marcou (**leitura de código**) | **Novo** |
| TRC-005 | Identificador do banco repetido no ficheiro | 3 «Novo», 1 gravada, 2 ignoradas sem motivo; ao reimportar aparecem como já importadas | IMP-002 — **gravidade em divergência** (P2 na revisão anterior) |
| TRC-007 | Linhas selecionadas ignoradas sem motivo, com o lote fechado | Vários motivos; confirmação vazia também fecha o lote | IMP-011 — **divergência** (P3 antes) |
| TRC-011 | Leitores BB e Bradesco descartam linhas sem registo | BB: 1 registo de 4 linhas, 0 avisos; fixtures sintéticas | IMP-004 — **divergência** (P2 parcial antes) |

## P2 e P3

| ID | G | Defeito | Igual a |
| --- | --- | --- | --- |
| TRC-006 | P2 | Sobreposição 2 → 3: as três «Duplicado»; o pedido que a web monta fica com 5 | IMP-001 — **divergência** (**P1** antes) |
| TRC-008 | P2 | O destino de uma linha não se descobre pela API; a lista mostra só 50 lotes; o ficheiro guardado não tem rota de descarga | Novo (C1) |
| TRC-009 | P2 | Erros perdem-se ao recarregar e a linha com erro é confirmável | IMP-018 (P3) |
| TRC-010 | P2 | Números de linha diferentes dos do ficheiro | Novo (C1) |
| TRC-012 | P2 | Chaves de «mesma linha» diferentes entre as fases; texto não latino colide | IMP-012 (P3) |
| TRC-013 | P2 | Registo manual depois da pré-visualização: duplica sem aviso. **Regra D9 aprovada (1/12/2026):** recusar com declaração explícita auditada, para movimentos criados depois da pré-visualização; a implementação em `main` corresponde à decisão | Novo |
| TRC-014 | P2 | O mesmo pagamento é proposto a duas linhas | Relacionado com IMP-011 |
| TRC-015 | P2 | Falha a meio: movimentos gravados que o lote e a auditoria não contam; repetir completa sem duplicar (falha **injetada**, não `SIGKILL`) | IMP-014 (P3); ver também CON (`kill -9`, 23/30 parciais) |
| TRC-016 | P2 | Células ambíguas aceites (`;` a mais → 123 em vez de −45; `12abc34` → 1234; `1e3` → 13); a linha «original» não é preservada | IMP-006 e IMP-005 |
| TRC-018 | P2 | Ficheiro com `;` e muitas vírgulas é recusado | Novo |
| TRC-019 | P2 | A ligação aceita qualquer data e **uma linha BRL ligada a um movimento EUR** (só pela API) | Parte nova (moeda); a data estava registada como limitação |
| TRC-017 | P3 | Um valor inaceitável dá 500 ao ficheiro inteiro | IMP-016 |
| TRC-020 | P3 | Contador desatualizado; coluna mapeada inexistente aceite (uma linha BRL fica em **EUR**) | Novo |
| TRC-021 | P3 | Pagamento novo grava outra descrição | Novo; reproduzida (a nota «sem reprodução», do relatório parcial, estava desatualizada) |

**Contagem final do bloco:** 22 achados (7 P1, 11 P2, **4 P3**, com o TRC-022).
**Não somar aos IMP:** a tabela marca as correspondências.

## Revisão cruzada (XCI, 27/11)

Outro revisor, só com as afirmações, ficheiros sintéticos e reproduções próprias
([`evidence/xci/`](../evidence/xci/)), cada uma em base nova, com controlo.
**Não refutou nenhuma.** A web foi analisada só por leitura de código.

| Afirmação | Aqui | Veredicto | Gravidade do revisor | O que acrescenta |
| --- | --- | --- | --- | --- |
| T1 | TRC-001, IMP-008 | Confirmado | **P1** | 5/5 em paralelo. Com a fatura paga por inteiro, repetir na mesma fatura é recusado; com «Antecipado» e excedente, duplica |
| T2 | TRC-002, IMP-003 | Confirmado | **P1** | **O aviso depende do leitor:** genérico e a 1.ª linha do Millennium sem aviso; 513,49 passam a 209,99 |
| T3 | TRC-003 | Confirmado | **P1**, gatilho pouco provável | **Sem casas decimais**, `-10` passa a **−1 011 102 026**; um ficheiro só com CR é recusado |
| T4 | TRC-004 | Confirmado | **P1** | 5/5, também com o pedido que a web enviaria; recarregar e marcar a linha repõe |
| T5 | TRC-005, IMP-002 | Confirmado | **P1** | Pré-visualização: 3 novas; gravada 1 |
| T6 | TRC-007, IMP-011 | Confirmado, parte só pela API | **P2** | Recarregar o ficheiro recupera. **Suspeita por código:** a web não consegue forçar uma 2.ª devolução legítima e idêntica |
| T7 | TRC-011, IMP-004 | Confirmado | **P2**; P1 se um extrato real tiver essas formas | 8 variantes sem registo nem aviso; o controlo de saldos apanha só parte |

**Extensão da IMP-005 (não contada como achado novo):** nos leitores BB e
Bradesco o separador decimal é fixo. Um valor `-300.00` é aceite como
**−30 000,00**, sem erro nem aviso, e a conferência de saldos **desliga-se**.
**A coordenação confirmou com o código compilado:** `parseAmount` com vírgula dá
`-30000` para `-300.00` e `-1050` para `-10.50`; `brlToCents` rejeita ambos. A
pré-visualização **mostra** o valor errado. **Não se sabe** se algum banco real
exporta com ponto (o modelo sintético do repositório usa vírgula).

## Gravidades a decidir na consolidação

**Proposta da coordenação, atualizada com a revisão:** TRC-005/IMP-002 **P1**
(duas das três avaliações); TRC-007/IMP-011 **P2** (a perda alcançável pela web
já está na TRC-004 e na TRC-005, que são P1); TRC-011/IMP-004 **P2 condicionado**
a um extrato real.

Texto anterior à revisão: onde o resultado é a perda de um
movimento legítimo sem motivo, aplicar o P1 do mandato (TRC-005/IMP-002 e
TRC-007/IMP-011, com a pré-condição escrita); manter IMP-001 em P1, porque o
pedido que a própria web monta duplica; TRC-011/IMP-004 fica condicionado a um
extrato real.

## Por fazer fora deste bloco

Extratos bancários reais (não usar dados reais: precisa de decisão sobre como
validar os layouts BB, Bradesco e Millennium) · revisão cruzada destes achados ·
repetição pela coordenação dos P1 novos (TRC-003 e TRC-004). Os instrumentos e
os comandos estão na pasta do bloco.

## Conduta do auditor

Sem recusas. Declarou: em 26/11, um ciclo síncrono de consulta à base que ficou
preso cerca de 3 minutos (**contra a regra**, I-20); em 27/11, **consultas
repetidas em primeiro plano** enquanto esperava (*polling*, I-24). Limpeza
**verificada pela coordenação**: sem contentores, volumes, portas, processos nem
Chrome.
