# Auditoria funcional e de segurança — versão 0.1.0 (2026-11-21)

Âmbito: validação funcional e preparação para uso real. Executada num ambiente isolado (PostgreSQL em Docker local, dados inventados). **Nada foi publicado no Docker Hub e a instalação do OnPromise não foi tocada nem consultada** (o endereço `192.168.130.100:8091` não respondeu a partir da máquina de desenvolvimento durante a auditoria; ver «Não verificado»).

Reprodução: `node scripts/audit-functional.mjs [url]` (135 verificações) e `pnpm smoke` (7 smoke tests em bash + a auditoria).

## Funcionalidades aprovadas (comportamento verificado com dados fictícios)

| Módulo              | O que foi provado                                                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Autenticação        | 23 rotas devolvem 401 sem sessão; cookie HttpOnly + SameSite=Lax; mensagem igual para utilizador inexistente e palavra-passe errada; logout invalida a sessão; limite de tentativas falhadas (429)     |
| Contas e saldos     | criação, validação, edição de nome; saldo = abertura + movimentos na moeda da conta; transferências BRL↔EUR deixam os saldos corretos                                                                  |
| Receitas e despesas | validação de montante/data/descrição/categoria; efeito no saldo; anulação com motivo repõe o saldo e é idempotente; filtros por texto e tipo                                                           |
| Cartões e faturas   | alocação à fatura pelo dia de fecho (5/10 → fecha 10/10; 11/10 → fecha 10/11); dívida e limite disponível; pagamento parcial reduz a dívida e sai da conta; pagamento da fatura não conta como despesa |
| Parcelamentos       | 100/3 = 33,34 + 33,33 + 33,33 (soma exata); 0 e 121 parcelas recusadas; dívida do cartão inclui parcelas futuras                                                                                       |
| Recorrências        | criação, geração idempotente das cobranças esperadas                                                                                                                                                   |
| Contas de serviços  | fornecedor, faturas com consumo, histórico com preço médio por kWh, deteção de preço unitário a dobrar                                                                                                 |
| Orçamentos          | um orçamento por mês (atualização substitui), gasto = despesas ativas                                                                                                                                  |
| Caixa de entrada    | verificações, lista, contagem coerente, resolver, validação                                                                                                                                            |
| Categorias e regras | CRUD de regras, sugestão na importação, correção auditada, proposta só com confirmação                                                                                                                 |
| Importação          | Millennium, BB e Bradesco; duplicados; reimportação; saldos (ver smoke tests)                                                                                                                          |
| Reconciliação       | pares claros, ambíguos e BRL/EUR; confirmação cria uma transferência e cancela as originais                                                                                                            |
| Relatórios          | mensal e anual por moeda; conversão só com taxa válida; soma das categorias = despesas; líquido = receitas − despesas; dashboard = relatório                                                           |
| Câmbio              | taxas manuais auditáveis, política de 31 dias documentada                                                                                                                                              |
| CSV                 | tipo/anexo corretos, vírgulas e aspas escapadas, fórmulas neutralizadas, isolamento                                                                                                                    |
| Isolamento          | leituras, alterações, anulações e criações cruzadas entre households recusadas em todas as áreas testadas (contas, cartões, faturas, fornecedores, regras, recorrências, transações)                   |

## Problemas encontrados e corrigidos

1. **Movimento numa moeda diferente da conta era aceite** (despesa em USD numa conta EUR) e deixava o saldo errado. O formulário de despesa/receita/parcelado enviava sempre a moeda base, por isso **uma despesa numa conta BRL gravava uma moeda errada**. Corrigido: a API valida (despesa, receita, transferência, pagamento de fatura, parcelado, compra no cartão) e o formulário usa a moeda da conta/cartão.
2. **Despesa com categoria de receita (e vice-versa)** era aceite. Corrigido.
3. **Pagamento de fatura acima da dívida** e **pagamento a partir de uma conta noutra moeda** eram aceites. Corrigido.
4. **Isolamento:** um cartão podia ser criado com a conta de pagamento (ou instituição) de outro household e uma recorrência com a conta de outro household. Corrigido (404).
5. **Recorrências:** com data de início a dia 1 e vencimento a dia 5, a cobrança de dia 5 era ignorada se hoje fosse dia 2–5 (comparava a data de início, não o vencimento). Corrigido, com testes.
6. **Payload de mais de 1 MB devolvia 500** em vez de 413. Corrigido.
7. **Sem proteção contra força bruta no login.** Corrigido: 8 falhas por (IP, email) em 10 minutos bloqueiam com 429 (em memória, instância única).
8. **`X-Powered-By: Express`** exposto. Removido.
9. **Cabeçalhos de segurança do nginx ausentes** em `/`, `/assets/` e `/api/` (o nginx não herda `add_header` quando o `location` define o seu). Corrigido num ficheiro incluído em cada `location`; verificado na stack Docker local.
10. **Campos de valor rejeitavam vírgula decimal em silêncio** (o browser bloqueava «12,50» sem mensagem). Corrigido em todos os formulários (aceita vírgula ou ponto).
11. Coluna de categoria truncada na lista de transações (select estreito). Alargado.

Testes de regressão: `transaction-validation.spec.ts`, `due-dates.spec.ts`, `problem-details-413.spec.ts`, `login-throttle.spec.ts`, mais as 135 verificações da auditoria.

## Funcionalidades incompletas

- **Sem ecrã** para recorrências, fornecedores/contas de serviços e comparação de consumo, nem botão de exportação CSV: só existem na API.
- **Sem edição/eliminação** de cartões, recorrências, fornecedores, orçamentos (só substituir) e transações (só anular e mudar categoria).
- Contas: só se edita o nome. Não há fecho/arquivo de conta.
- A exportação CSV tem **uma linha por lançamento** (cada transação aparece duas vezes: conta e categoria); serve de razão, não de lista simples.
- Nomes das pessoas só existem para membros com login.
- Relatório mensal sem filtro por categoria; sem gráficos.

## Decisões em aberto (resolvidas na 0.2.0: ver `08-regra-parcelamentos.md`)

- **1.ª parcela de uma compra parcelada:** hoje vai para a fatura _seguinte_ à da compra (a data da 1.ª parcela é o vencimento da fatura da compra, que cai na fatura posterior). Pelo uso comum no Brasil, a 1.ª parcela costuma ficar na fatura em que a compra cai. Precisa de decisão do proprietário antes de mudar, porque altera a dívida prevista.
- Pagamento de fatura sem `statementId` não tem teto (só se limita quando a fatura é indicada).

## Problemas pendentes / não verificados

- **Instalação no OnPromise:** não consegui alcançar o endereço interno do servidor de destino (`<IP-INTERNO>:<PORTA>`, omitido neste repositório) a partir desta máquina (timeouts); não foi verificada a exposição real (portas, cabeçalhos) nem a persistência no servidor. A verificação equivalente foi feita na stack Docker local.
- **Infisical** e **backups no OnPromise** continuam por validar (pendentes, conforme indicado).
- `COOKIE_SECURE=false` em HTTP na LAN: a sessão viaja sem TLS. Aceitável numa rede privada; HTTPS (Traefik) fica para a versão seguinte.
- Limite de login é por instância e em memória (reinicia com o contentor).
- Testes de browser automáticos não existem; a verificação visual foi manual (ecrãs principais e vista móvel 390 px sem overflow horizontal).
- Extratos reais continuam por testar.

## Prioridades para a próxima versão

1. Validar no servidor: Infisical, backup e restauro isolado, cabeçalhos e portas.
2. Decidir a regra da 1.ª parcela.
3. Ecrãs de recorrências e de contas de serviços (a API já existe) e botão de exportação.
4. Edição/arquivo de cartões, contas e recorrências.
5. HTTPS e testes de browser automatizados.
