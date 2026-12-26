# 16 — Plano de remediação

Referência: `origin/main` em `0f8d6547`. Identificadores `FIN-nnn` em
[15-ISSUES-BACKLOG.md](15-ISSUES-BACKLOG.md). **Nada deste plano foi executado.** A implementação
aguarda autorização do proprietário, como a missão determina.

Regras do projeto que condicionam o plano: um bug crítico recebe primeiro o teste de regressão e só
depois a correção; alterações de schema, de contratos da API e de autorização exigem aprovação
explícita; migrations já aplicadas não se alteram.

Esforço: S (horas), M (um a dois dias), L (vários dias).

## Etapa 1 — Defeitos que duplicam dinheiro ou derrubam a aplicação (P1)

Condição para instalar em produção.

| Ordem | Issue | Correção | Esforço | Precisa de aprovação |
| --- | --- | --- | --- | --- |
| 1 | FIN-002 | `idempotencyKey` na compra a prestações, no DTO e no formulário, com o mesmo tratamento de resultado incerto dos outros formulários | S | contrato da API (campo novo) |
| 2 | FIN-001 | `correct` transporta as ligações da linha importada para o movimento novo (`carryImportedLines`), na mesma transação | S | não |
| 3 | FIN-046 | tirar `toApiDecimal` do render no formulário de recorrências; `ErrorBoundary` e `errorElement` na raiz | S | não |

Critério de saída: os três testes de regressão de [17](17-TEST-PLAN.md), secção 1, falham antes e
passam depois; suites completas verdes.

**Estado em 26/12/2026:** as três correções estão no PR
[#690](https://github.com/guiazca/home-erp/pull/690), aberto e por integrar. O critério de saída foi
cumprido na branch. Duas diferenças face à tabela: na FIN-002 a chave ficou guardada no movimento da
primeira parcela, sem migration; na FIN-046 o `ErrorBoundary` e o `errorElement` não foram feitos.
O detalhe está em [15](15-ISSUES-BACKLOG.md), «Estado das correções».

## Etapa 2 — Integridade e erros visíveis (P2)

| Issue | Correção | Esforço | Precisa de aprovação |
| --- | --- | --- | --- |
| FIN-003 | `validityOfBalance` tolera saldo creditado negativo; decidir a regra do saldo inicial | S | decisão de produto |
| FIN-006 | linha igual com outro identificador exige declaração antes de confirmar | S | não |
| FIN-007 | aprovar documento procura movimento igual e propõe ligação | M | decisão de produto |
| FIN-008 | abrir as três rotas de leitura à credencial, ou retirar as ferramentas; teste de contrato MCP | S | autorização (rotas permitidas) |
| FIN-004 | anular e corrigir fatura de serviço; aviso de duplicado na criação | M | migration aditiva; contrato da API |
| FIN-047, FIN-048 | mostrar a mensagem do servidor; mensagem em falha de rede | S | não |
| FIN-050 | corrigir o texto ou ligar o desemparelhamento ao ecrã | S | não |
| FIN-049 | módulo único de invalidação por efeito | M | não |
| FIN-005 | trigger diferido de soma zero e de imutabilidade dos lançamentos | M | **migration e ADR** |

**Estado em 26/12/2026:** as dez issues desta tabela estão corrigidas em `fix/fin-audit-stage-2`,
por integrar, com as decisões indicadas aprovadas pelo proprietário nesse dia. Na FIN-004 a
correção também permite editar a fatura, incluindo o valor.

## Etapa 3 — Idempotência e concorrência

| Issue | Correção | Esforço | Precisa de aprovação |
| --- | --- | --- | --- |
| FIN-009 | chave obrigatória nas rotas de dinheiro; resumo canónico do pedido; um só mecanismo partilhado | M | **contrato da API** |
| FIN-017 | reler o estado depois do lock em `recategorize` e `pair` | S | não |
| FIN-019 | recusar o cancelamento direto de um pagamento vindo de par | S | não |
| FIN-018 | verificar contas e gravar evento por original ao desemparelhar | S | não |
| FIN-015 | recusar a reclamação de um lote já confirmado | S | não |
| FIN-014 | identificador fiável exige proximidade de data | S | não |
| FIN-057 | reutilizar o bloqueio depois de resultado incerto | S | não |

## Etapa 4 — Validação e regras

| Issue | Correção | Esforço | Precisa de aprovação |
| --- | --- | --- | --- |
| FIN-013 | recusar ou assinalar montantes com mais casas do que a moeda | S | não |
| FIN-022 | índice único parcial para raízes e validações em falta | S | migration |
| FIN-024 | tabela de combinações válidas de conta | S | não |
| FIN-025 | CHECKs de sinal, depois de contar linhas inválidas | S | migration |
| FIN-032, FIN-044, FIN-040, FIN-043 | correções pontuais | S cada | não |
| FIN-012 | «realizado» pelo valor do movimento | S | decisão de produto |
| FIN-020 | validar a taxa contra os montantes; decidir o destino das estruturas | S a M | migration se houver remoção |
| FIN-027 | corrigir o comentário; anulação do plano | M | não |
| FIN-026 | validar `NODE_ENV` contra lista fechada | S | não |
| FIN-016 | metadados reais por formato; PDF documentado como experimental | S | não |

## Etapa 5 — Relatórios, auditoria e contrato

| Issue | Correção | Esforço | Precisa de aprovação |
| --- | --- | --- | --- |
| FIN-010, FIN-011 | uma só definição de receita, despesa e saldo, ou a diferença explicada no ecrã | M | decisão de produto |
| FIN-021 | valores antes e depois, id do pedido, trigger de proteção | M | migration |
| FIN-023 | objetos de apresentação em contas, categorias, cancelar e corrigir | S | contrato da API |
| FIN-038, FIN-037, FIN-036, FIN-039 | eventos em falta e pormenores | S cada | não |
| FIN-058 | tipos gerados do OpenAPI ou teste de contrato por rota | L | dependência estrutural, se for gerador |

## Etapa 6 — Frontend e apresentação

FIN-051, FIN-052, FIN-053, FIN-054, FIN-055, FIN-056, FIN-059, FIN-041, FIN-042. Todas S, sem
aprovação, agrupáveis por ecrã.

## Etapa 7 — Manutenção, testes e desempenho

| Issue | Correção | Esforço |
| --- | --- | --- |
| FIN-045 | pôr `pnpm lint` a passar na raiz; atualizar o lockfile | S |
| FIN-028 | testes de [17](17-TEST-PLAN.md) que não acompanham uma correção; remover o teste tautológico; trocar `Number()` por comparação decimal | M |
| FIN-030 | remover código, estados e estruturas sem uso | S a M (migration se houver colunas) |
| FIN-031, FIN-060 | separar ficheiros grandes quando forem tocados | M |
| FIN-033 | alinhar I13 com a prática; documentar os pressupostos das migrations históricas | S |
| FIN-034, FIN-035 | documentar instância única; corrigir o seed | S |
| FIN-029 | medir com volume sintético antes de qualquer otimização | M |

## Dependências entre issues

- FIN-002 antes de FIN-009 e de FIN-027.
- FIN-010 e FIN-011 em conjunto.
- FIN-006 antes de FIN-014.
- FIN-046 antes de FIN-051.
- FIN-050 antes ou com FIN-019.
- FIN-005, FIN-021, FIN-022 e FIN-025 podem partilhar uma migration, se o proprietário o autorizar.

## Decisões que o plano pede ao proprietário

Listadas em [14-MISSING-FEATURES.md](14-MISSING-FEATURES.md), secção 3. As que bloqueiam correções:
dúvidas 2, 3, 4, 6, 18 e 21.

## Riscos do próprio plano

- Tornar a chave de idempotência obrigatória (FIN-009) quebra clientes de API que não a enviem.
- Os triggers de FIN-005 e FIN-021 têm de admitir os caminhos legítimos de escrita (cancelar,
  recategorizar, repor ao desemparelhar) e o seed; um trigger mal desenhado bloqueia a aplicação.
- As migrations de FIN-022 e FIN-025 falham se já existirem linhas inválidas; contar primeiro.
- FIN-010 e FIN-011 mudam números que o utilizador já viu.
