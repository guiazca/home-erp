# Auditoria funcional por utilização real — 13/12/2026

- Commit testado: `339dde1` (origin/main no início da sessão, 17:40 WET)
- Ambiente: worktree `.worktrees/audit-20261213`, PostgreSQL 17 em contentor
  `home-erp-postgres-audit-20261213` (porta 5440, base vazia, só migrations),
  API em 127.0.0.1:3361, web (Vite) em 127.0.0.1:5201. Sem seeds.
- Início da exploração: 17:43. Fim da exploração: 18:16. Relatório consolidado às 18:17.
- Agente de backup: imagem construída a partir de `deploy/Dockerfile.backup-agent`
  deste commit, contentor `home-erp-backup-agent-audit-20261213` na rede da
  sessão, destino `.audit-run/backups`.
- Browser: Chromium próprio do servidor browser-use (perfil temporário), não o
  Chrome do proprietário. Uma única conta (rita.audit@example.test) em toda a
  sessão; a base nunca foi reiniciada (só o restauro de backup previsto no teste).

## Resumo executivo

Uma pessoa consegue, a partir de uma instalação vazia, montar e gerir a vida
financeira corrente em Portugal e no Brasil: contas EUR/BRL, cartões com
faturas e parcelas, cartão refeição, importação de extratos com deteção de
duplicados, conciliação de transferências (incluindo entre moedas),
orçamentos, compromissos, relatórios mensais e anuais, exportação e
backup/restauro. **Todos os valores verificados à mão (mais de 40 contas)
coincidiram com o sistema.** Não encontrei nenhum erro de cálculo.

Os problemas encontrados são de **coerência de apresentação de saldos** e de
**ciclo de vida de compromissos**, não de aritmética:

| ID | Gravidade | Funcionalidade | Resumo |
| --- | --- | --- | --- |
| FIN-A1 | P2 | Dashboard / Contas | O saldo das contas e o "Saldo total" do dashboard incluem movimentos com data futura (ex.: salário de janeiro/2027); o relatório mensal corta no fim do mês. Dois saldos diferentes para o mesmo dia, e o dashboard mostra como disponível dinheiro que ainda não entrou (1090 € a mais neste ensaio). |
| FIN-A2 | P2 | Contas de serviços / Calendário | Uma fatura de serviço registada para um fornecedor sem contrato nunca pode ser marcada como paga nem cancelada: fica "Vencido" para sempre no calendário. |
| UX-A1 | P3 | Formulários com categoria | Lista de ~48 categorias de despesa sem ordenação (despesa, parcelado, cartão alimentação, regras, importação). |
| UX-A2 | P3 | Mensagens de validação | Valores no formato da API em mensagens ao utilizador: "O pagamento (80.00) excede… (70.00)", "(9.80 EUR)", "taxa efetiva 0.15873015873". |
| UX-A3 | P3 | Orçamento | Percentagens "110.0%", "136.4%" sem formato pt-PT (resto de UI-020). |
| UX-A4 | P3 | Transações | Pagamento de fatura apresentado como "Visa CGD → CGD Ordenado": a seta sugere o sentido inverso ao do dinheiro. |
| UX-A5 | P3 | Backups | Após "Fazer backup agora", a lista "Backups no destino" não se atualiza até recarregar; tamanho diferente entre as duas tabelas; "Verificação" fica "Por verificar" depois de um ensaio concluído. |

Nenhum P0/P1 encontrado. Nenhum defeito de isolamento, autenticação ou perda
de dados observado.

## Defeitos confirmados (detalhe)

### FIN-A1 — Saldo atual inclui movimentos com data futura (P2)

- **Funcionalidade:** Contas (coluna Saldo), Dashboard ("Saldo total EUR/BRL").
- **Passos:** 1) Conta CGD com saldo inicial 2500,50 €. 2) Registar receitas e
  despesas até hoje (13/12/2026) e, como faz quem planeia, o salário de
  28/01/2027 (+1900), a renda de 01/01/2027 (−750) e gasolina de 10/01/2027
  (−60). 3) Abrir Dashboard (período 01/12–31/12) e Contas.
- **Esperado:** o saldo "atual" reflete o dinheiro existente hoje (ou, pelo
  menos, distingue saldo atual de saldo previsto), coerente com o relatório
  mensal.
- **Observado:** Dashboard "Saldo total EUR 16 385,48 €" e CGD 5550,77 €
  (na altura), contra 15 295,48 € / 4460,77 € reais à data; o Relatório de
  dezembro mostra "Saldos por moeda (até ao fim do mês)" 15 084,71 € (antes da
  conciliação). Diferença = +1090 € dos movimentos de janeiro.
- **Impacto:** o utilizador vê dinheiro disponível que ainda não recebeu e
  dois números diferentes para "quanto tenho"; risco de decisões de gasto
  erradas. A data futura é aceite sem aviso.
- **Evidência:** cálculos na secção "Orçamento, recorrências…" abaixo;
  capturas de texto da sessão.
- **Causa provável:** `apps/api/src/dashboard/dashboard.controller.ts:43`
  usa `accounts.listWithBalances(householdId)` sem corte por data; a lista de
  Contas usa o mesmo saldo de livro. Não encontrado em ADR nem no catálogo.

### FIN-A2 — Fatura de serviço sem contrato fica vencida para sempre (P2)

- **Funcionalidade:** Contas de serviços, Calendário, Contratos.
- **Passos:** 1) Contratos › Fornecedores: criar "EDP Comercial" sem contrato.
  2) Registar a despesa "EDP luz novembro" 42,30 € (20/11). 3) Contas de
  serviços › EDP › Registar fatura 15/10–14/11, 42,30 €, vencimento
  30/11/2026. 4) Abrir Calendário.
- **Esperado:** poder indicar que a fatura foi paga pela despesa existente, ou
  cancelá-la.
- **Observado:** "Vencimentos por resolver: EDP Comercial 30/11/2026 · Fatura
  de serviço · Vencido · 42,30 €". O painel do evento só tem "Ir para a
  origem"; a lista de faturas não tem ações; criando depois um contrato EDP,
  "Conferir cobranças" diz "Sem faturas neste contrato" e não há forma de
  associar a fatura antiga.
- **Impacto:** o calendário e os totais "por pagar" passam a conter dívida
  inexistente sem saída (ADR-0033 §6 exige liquidação ou cancelamento
  explícito, e nenhum está disponível).
- **Causa provável:** `apps/api/src/calendar/calendar.service.ts:209-210`
  considera pagos só os débitos ligados (`bill.payments`); a ligação só existe
  no ecrã de um contrato; o formulário de fatura de fornecedor sem contrato
  não oferece contrato e não há edição de faturas.

### UX-A1 a UX-A5 (P3)

Descritos no resumo e no registo progressivo, com causa quando identificada:
UX-A3 em `apps/web/src/pages/BudgetPage.tsx:190,192`; UX-A4 em
`apps/web/src/pages/TransactionsPage.tsx:338` (ordem de `t.accounts` vinda de
`apps/api/src/transactions/transactions.service.ts:1160`). UX-A2 não se aplica
à mensagem de divergência de contrato ("Contratado 39.99 EUR…"), cujo formato
está especificado em `docs/operations/16-contratos-e-auditoria.md`.

## Divergências financeiras

- Nenhuma divergência de cálculo. Verificados à mão, entre outros: saldos de
  6 contas após cada bloco de operações; 4 faturas Visa (incluindo parcelas
  1000/3 com cêntimo na última); 3 faturas Nubank com devolução no ciclo
  seguinte; pagamentos parcial, total, anulado e a mais (saldo a favor 30 €);
  orçamentos (4 categorias, 2 moedas); conversão BRL→EUR com 2 taxas;
  relatórios dez/2026, nov/2026, jan/2027 e anual 2026 (moeda própria e
  base); saldos de fim de mês (EUR 15 713,96 €, BRL 16 606,72 R$ em jan/2027);
  cartão alimentação (6 movimentos, saldo negativo e recuperação); extrato
  de 146 linhas (somas por awk).
- Divergência de **apresentação** de saldo: FIN-A1.
- Divergência de **compromissos**: FIN-A2 (42,30 € por pagar inexistente).

## Limitações observadas (não reportadas como defeito)

- Sem ecrã de gestão de categorias: não se criam (fora da importação),
  renomeiam nem arquivam categorias pela interface (a API tem `POST`/`PATCH`).
- Orçamentos não transitam de mês; não há "copiar mês anterior".
- Transações: só pesquisa por texto e filtro por tipo; sem filtro por conta,
  cartão, categoria ou período.
- Dashboard sem navegação de meses (sempre o mês corrente).
- Cartão BRL só pode ser pago a partir de contas BRL.
- Importação: uma linha não pode ser marcada como transferência para conta
  própria (ex.: levantamento ATM → Carteira); só via emparelhamento posterior.
- Despesa manual idêntica a outra (mesma data, valor, descrição, conta)
  gravada sem aviso (a deteção de duplicados existe só na importação).
- "Precisa de atenção" não mostra faturas de cartão vencidas (estão no
  Calendário e no quadro Cartões do dashboard).
- Ligação de cobranças recorrentes a movimentos é manual; a lista de
  candidatos inclui receitas e parcelas de outros cartões.
- Exportação contabilística sem identificador de transação por linha.
- Fatura de cartão vazia (0,00 €) após anular a última parcela fica "Em aberto".
- Investimentos: só cadastro de carteiras e ativos (declarado no ecrã).
- Despesa de 99 999 999 999,99 € aceite sem aviso.
- Mensagem "Uma linha não pode ter montante zero." usa jargão contabilístico.

## Decisões de produto respeitadas (não reportadas)

ADR-0017/ADR-0033 §2 (saldo negativo no cartão alimentação); ADR-0021 (dívida
do cartão inclui parcelas futuras; parcelas lançadas no vencimento); ADR-0033
§3 (limite informativo); ADR-0019 (devoluções ligadas à compra); dia de fecho
e moeda do cartão não editáveis; anulação de compra parcelada prestação a
prestação; formulário de devolução descarta a compra escolhida que deixa de
estar visível; formato da mensagem de divergência de contrato.

## Funcionalidades não testadas

- Convites, segundo utilizador, papel "Só leitura" (a missão pedia uma única conta).
- Deteção automática Millennium BCP e Bradesco (só Banco do Brasil).
- Backups automáticos (diários/semanais), retenção, `recover.sh`.
- Cobrança recorrente em falta (precisa de o tempo passar a tolerância; o
  ADR-0033 §1 impede cobranças retroativas).
- Pausar recorrência (DOM-002 já integrado), expiração de sessão por
  inatividade, acessibilidade com leitor de ecrã, OFX/outros formatos.
- FIN-016 (pagamento de fatura após importar a saída bancária) — já no
  catálogo, em branch; não reproduzido.
- Arquivar/reativar contratos e eventos manuais; editar/eliminar regras.

## Avaliação global

**A experiência é boa e confiável nos números.** Os ecrãs explicam o que
fazem e o que não fazem, os bloqueios (pagamento a mais, estorno a mais,
duplicados, registo fechado, restauro) são claros e o percurso móvel funciona
sem transbordo em 19 páginas. A importação (deteção de duplicados, regras,
categoria criada no momento, extratos BB, extrato de benefício, linhas
positivas do cartão) é o ponto mais forte.

O que mais atrapalharia uma pessoa real no dia a dia: o saldo "atual" que
inclui o futuro (FIN-A1), compromissos que não se conseguem fechar (FIN-A2),
a falta de gestão de categorias e de filtros por conta/período em Transações,
e pequenos deslizes de formatação numérica. Nenhum impede gerir a vida
financeira, mas FIN-A1 e FIN-A2 deviam ser resolvidos ou explicitamente
aceites antes da 1.0.0 Stable.

## Operações realizadas (contagem aproximada)

1 registo; 4 alterações de perfil/palavra-passe; 7 contas bancárias (1 arquivada);
2 cartões de crédito; 1 cartão alimentação;
~30 receitas/despesas manuais; 3 transferências manuais; 2 compras
parceladas; 5 pagamentos de fatura (1 anulado, 1 com saldo a favor);
2 devoluções de cartão; 1 identificação de reembolso; 1 estorno de
benefício; 9 importações (~165 linhas) incluindo 1 reimportação; 2
emparelhamentos (1 entre moedas); 2 taxas de câmbio; 4 orçamentos (1
editado, 1 eliminado); 2 recorrências (1 editada); 2 ligações de cobrança;
3 fornecedores (1 arquivado e reativado); 2 contratos; 2 faturas de serviço;
1 evento manual; 1 carteira e 1 ativo; 6 regras; 1 pessoa; 4 anulações
deliberadas; 2 exportações CSV + 1 CSV anual; 2 backups, 2 ensaios, 1
restauro; 2 saídas/entradas de sessão; percurso em 390×844.

## Registo progressivo

### 17:43–17:47 Registo, perfil, contas, receitas, despesas, transferências — OK
- Registo pelo browser (rita.audit@example.test); palavra-passe curta rejeitada.
- Perfil: país, moeda, fuso, página inicial guardados e persistidos após recarregar.
- Contas: CGD (EUR, 2.500,50), Poupança Millennium (EUR 10 000), Carteira (EUR 150),
  Nubank (BRL 3000), Itaú (BRL 1200,75); moeda inválida "XYZ" rejeitada; saldo
  inicial negativo aceite; arquivar/reativar com confirmação OK.
- 5 receitas (out/26–jan/27) e 11 despesas em EUR/BRL; transferência EUR→EUR
  500 € e EUR→BRL 200 € / 1260 R$.
- Saldos calculados à mão = apresentados: CGD 5938,81 €, Poupança 10 500,00 €,
  Carteira 131,50 €, Nubank 8350,10 R$. ✔
- Observações (não defeitos confirmados):
  - O saldo da conta inclui movimentos com data futura (jan/2027), sem
    distinção entre saldo atual e previsto.
  - Mensagem de erro de formulário genérica ("Um ou mais campos são inválidos")
    sem indicar o campo (registo e criação de conta com moeda XYZ).
  - Não há tipos de conta de passivo/ativo patrimonial (empréstimo, crédito
    habitação, imóvel): só corrente, poupança, dinheiro, digital, carteira.
- **UX-A1 (menor)**: a lista de categorias de despesa no formulário "Nova
  despesa" não está ordenada (começa em "Seguros / Automóvel", "Transporte /
  Combustível", "Saúde / Consultas"…), ao contrário da de receitas. Dificulta
  encontrar a categoria entre ~48 opções.

### Cartões de crédito, parcelados, faturas, devoluções, câmbio, anulação — OK
- Visa CGD (EUR, fecho 20, vence 5, limite 3000) e Nubank Roxinho (BRL, fecho 3,
  vence 10, limite 8000). 6 compras no cartão e 1 parcelada 1000 € em 3x.
- Faturas Visa verificadas à mão: 20/11 = 120,00; 20/12 = 45,60+200+333,33 =
  578,93; 20/01 = 30+333,33 = 363,33; 20/02 = 333,34 (cêntimo na última). ✔
- Pagamento parcial (50 €) e total (70 €) da fatura vencida: estados
  "Vencida" → "Paga", dívida e disponível atualizados. Pagamento de 80 € sobre
  70 € em aberto bloqueado sem o consentimento de saldo a favor. ✔
- Devolução no cartão ligada a compra (Nubank, 30 R$): fatura e relatório
  (coluna Reembolsos) atualizados. Devolução sem ligação fica receita por
  identificar e pode ser associada depois em Transações › Reembolso… ✔
- Câmbio manual BRL→EUR: conversão no resumo em moeda base correta
  (519,90 R$ × 0,16 = 83,18 €; reembolso 30 × 0,16 = 4,80). ✔
- Anulação com motivo obrigatório: saldo Nubank 8350,10 → 8440,00 R$. ✔
- Parcelas são lançadas como despesa na data de vencimento da fatura
  (05/01, 05/02, 05/03), enquanto compras simples no cartão contam na data da
  compra; a "Dívida atual" do cartão inclui as parcelas futuras (ADR-0021). O
  saldo de fim de mês no relatório de dezembro não inclui as parcelas futuras.
  Tratado como decisão de produto (ADR-0021/ADR-0019), não como defeito.
- **UX-A2 (menor)**: a mensagem de pagamento excessivo mostra valores no formato
  da API: "O pagamento (80.00) excede o valor em dívida da fatura (70.00)",
  em vez de 80,00 € / 70,00 €.
- Nota de método: uma primeira devolução (Zara) ficou sem ligação porque a
  automação alterou a data e escolheu a compra antes de a lista recarregar; o
  formulário descarta a seleção que deixa de estar visível (comportamento
  intencional, comentado no código). Não reportado como defeito.

### Cartão alimentação, importação, duplicados, conciliação — OK
- Edenred Refeição (saldo inicial 12,50 €, carregamento 160 €, compra 9,80 €,
  compra mista 200 € com 30 € de CGD): saldo 12,50+160−9,80−170 = −7,30 €.
  Saldo negativo aceite por decisão (ADR-0017/ADR-0033 §2) — não é defeito.
- Importação CSV CGD (DMY com hífen, vírgula decimal, 7 linhas): 2 possíveis
  duplicados detetados (±3 dias, mesmo valor) e ligados a movimentos
  existentes; categoria nova "Outros / MB Way amigos" criada no próprio ecrã
  de importação; 5 movimentos novos. Saldo CGD recalculado = 5800,77 €. ✔
- Reimportar o mesmo ficheiro: aviso "Este ficheiro já foi carregado" e 7/7
  duplicados. ✔
- Importação CSV no cartão Nubank (ISO, ponto decimal): duplicado ligado,
  2 novos; dívida 400 + 65,40 + 55,90 = 521,30 R$. ✔
- Emparelhamento: débito CGD −250 e crédito Poupança +250 (12/12) propostos;
  após confirmação, receitas e despesas de dezembro descem 250 € cada e saldos
  mantêm-se (CGD 5550,77 €, Poupança 10 753,21 €). ✔
- Totais de dezembro EUR verificados à mão: receitas 1973,21 € (salário 1850 +
  transferência Joana 120 + juros 3,21; devolução Zara identificada como
  reembolso não conta), despesas brutas 1525,73 € (12 despesas). ✔

### Orçamento, recorrências, calendário, contratos, serviços, investimentos, dashboard
- Orçamento dez/2026: Supermercado EUR 300 (gasto 85,40+123,99+200 = 409,39 ✔),
  Restaurantes 50 (18,50+9,80 = 28,30 ✔), Vestuário 100 (200−50 reembolso =
  150 ✔), Farmácia BRL 200 (250−30 = 220 ✔). Os limites não passam para
  janeiro (cada mês começa vazio; não há "copiar mês anterior") — limitação.
- **UX-A3 (menor, resto de UI-020)**: percentagens do orçamento com ponto e
  sem formatação pt-PT: "110.0% do total orçamentado", "136.4%". Causa:
  `apps/web/src/pages/BudgetPage.tsx:190` e `:192` imprimem `usedPercent` cru
  da API. UI-020 corrigiu só a caixa de entrada e os backups.
- Recorrências mensais (ginásio 29,90 dia 14; renda 750 dia 1) geram 6
  vencimentos; a ocorrência de 14/12 ligada no Calendário ao movimento
  importado "GINASIO FITNESS UP" desaparece dos pendentes. ✔ Observação: a
  ocorrência de renda de 01/01/2027 não se liga sozinha ao movimento "Renda
  janeiro" (mesmo valor, conta e categoria, mesma data) — a ligação é manual
  por desenho. A lista "Já foi pago? Escolha o movimento" mostra também
  receitas (salários) e parcelas de outro cartão.
- Calendário: faturas Nubank 10/12 = 250 R$ (Drogasil; devolução de 06/12 cai
  no ciclo seguinte) e 10/01 = 180+65,40+55,90−30 = 271,30 R$ ✔; parcela
  marcada "já contado noutra fatura" e fora do total ✔.
- Contratos: 3 fornecedores; contrato Vodafone 49,99 − 10,00 desconto até
  30/06/2027 = 39,99 €; débito importado "PAGAMENTO VODAFONE" 39,99 € →
  "Conforme" ✔.
- Contas de serviços EDP: 2 faturas com consumo; preço médio 42,30/155 =
  0,27 e 58,70/200 = 0,29 €/kWh ✔. A fatura de 30/12 entra nos próximos 30
  dias do dashboard.
- Investimentos: carteira e ativo (PETR4) criados; o módulo é só cadastro,
  como declarado no ecrã (sem operações, posições ou cotações).
- Dashboard dez/2026: receitas 1973,21 €, despesas líquidas 1475,73 €,
  resultado 497,48 €, BRL 521,30 R$ líquidas ✔; "Próximos 30 dias" 58,70 +
  750 + 528,93 = 1337,63 € ✔.
- **FIN-A1 (P2, divergência de saldo)**: o "Saldo total EUR" do dashboard
  (16 385,48 €) e o saldo da conta CGD em Contas (5550,77 €) incluem movimentos
  com data futura (salário 28/01/2027 +1900, renda 01/01/2027 −750, gasolina
  10/01/2027 −60). Hoje (13/12/2026) o dinheiro real é 1090 € menor
  (15 295,48 €; CGD 4460,77 €). O relatório mensal de dezembro, pelo
  contrário, corta no fim do mês (15 084,71 € antes da conciliação). O
  utilizador vê dois "saldos" diferentes para o mesmo dia sem explicação, e o
  dashboard mostra como disponível dinheiro que ainda não entrou.
  Passos: registar receita com data futura → Dashboard/Contas. Causa:
  `apps/api/src/dashboard/dashboard.controller.ts:43` usa
  `accounts.listWithBalances` sem corte por data. Não encontrado no catálogo
  nem em ADR.
- Observação: "Precisa de atenção" não mostra a fatura Nubank vencida a 10/12
  (250 R$ por pagar); só aparece no Calendário e no quadro Cartões do
  dashboard. A caixa cobre divergências, cobranças em falta e categorização,
  por desenho.

### Relatórios, exportação, regras, família, autenticação, telemóvel, backups
- Relatório anual 2026: nov EUR 750+42,30+120+45,60 = 957,90 ✔; moeda base
  5673,21 + 4500×0,17 = 6438,21 € ✔; despesas base 3233,63 + 54,40 + 88,21 =
  3376,24 € ✔. CSV anual e CSV de transações descarregados: anulada (Uber)
  excluída, par conciliado numa só linha TRANSFER ✔.
- Regras: regra "contém CONTINENTE" sugeriu Supermercado numa nova importação
  ✔; mudar categoria em Transações propõe regra ("Agora não" funciona) ✔.
- Família: pessoa sem acesso criada; "8 conta(s)" de titularidade correto.
- Registo fechado em Configurações › Utilizadores: novo registo bloqueado com
  mensagem clara ✔. Credenciais erradas → "Credenciais inválidas" ✔.
  Terminar sessão e voltar a entrar: dados persistem ✔. Mudar palavra-passe:
  antiga rejeitada, nova aceite ✔.
- Telemóvel 390×844: 19 páginas sem transbordo horizontal; menu, registo de
  despesa e calendário utilizáveis ✔.
- Pagamento total da fatura Nubank vencida (250 R$) a partir de Nubank Conta:
  dashboard BRL 9640,75 → 9390,75 R$ e calendário sem "por pagar" BRL ✔.
  Limitação: um cartão BRL só pode ser pago a partir de contas BRL (sem
  pagamento entre moedas).
- Backups (agente em contentor exclusivo `home-erp-backup-agent-audit-20261213`,
  rede da sessão, destino em `.audit-run/backups`): backup manual ✔; ensaio
  de restauro ✔; restauro com confirmação escrita e palavra-passe: modo
  manutenção, sessão terminada, despesa criada depois do backup (77,77 €)
  desaparece e a anterior (99,99 €) mantém-se; Carteira volta a 28,11 € ✔.
  - Primeiro ensaio recusado por eu ter dado ao agente a versão
    "audit-339dde1" (não SemVer) — artefacto do ambiente, não defeito.
  - **UX-A5 (menor)**: depois de "Fazer backup agora" terminar, o histórico
    mostra "Concluído" mas "Backups no destino" continua "Ainda não há
    backups" até recarregar a página. O tamanho difere entre as duas tabelas
    (348,3 KB no histórico, 347,6 KB na lista). Depois de um ensaio
    concluído, a coluna "Verificação" continua "Por verificar".
- **UX-A4 (menor/moderado)**: em Transações, os pagamentos de fatura mostram
  "Visa CGD → CGD Ordenado" e "Nubank Roxinho → Nubank Conta", ao contrário
  das transferências ("CGD Ordenado → Poupança Millennium"). A seta sugere que
  o dinheiro saiu do cartão para o banco. Causa:
  `apps/web/src/pages/TransactionsPage.tsx:338` junta `t.accounts` pela ordem
  de criação dos lançamentos (`transactions.service.ts:1160`), não pelo
  sentido do dinheiro.
- Importação: não há forma de marcar uma linha (ex.: "LEVANTAMENTO ATM") como
  transferência para outra conta própria; só como despesa/receita com
  categoria, ou emparelhando depois com um movimento da outra conta.

### Integridade: anulações, cartões, benefícios, calendário, faturas de serviço
- Anular o pagamento de 70 € da fatura Visa 20/11: fatura volta a "Vencida"
  com 70 € em aberto, dívida 1225,60 → 1295,60 €, CGD +70 € ✔.
- Anular a prestação 3/3 da TV (o diálogo avisa que anula só essa prestação):
  dívida 1295,60 − 333,34 = 962,26 € ✔; a fatura de fev/2027 fica 0,00 €
  com estado "Em aberto" (cosmético).
- Editar cartão: fecho/vencimento e moeda não editáveis, com aviso claro
  (decisão de desenho) ✔. Conta arquivada não aparece nos formulários ✔.
- Cartão alimentação: estorno de 15 € sobre compra de 9,80 € bloqueado; estorno
  4,80 € aceite: saldo −7,30 + 4,80 = −2,50 € ✔. Mensagem de bloqueio
  "(9.80 EUR)" no formato da API — mesmo padrão de UX-A2.
- Calendário: evento manual anual "Seguro automóvel" 320 € confirmado em
  28/12; "Por pagar no mês EUR" 70 (Visa vencida) + 320 + 58,70 = 448,70 € ✔.
- **FIN-A2 (P2, compromissos) — fatura de serviço sem contrato nunca pode ser
  liquidada.** Passos: Contas de serviços › EDP Comercial (fornecedor sem
  contrato) › Registar fatura 15/10–14/11, total 42,30 €, vencimento
  30/11/2026; a despesa "EDP luz novembro" 42,30 € já estava registada em
  20/11. Esperado: poder indicar que a fatura foi paga por esse débito (ou
  cancelá-la). Observado: a fatura aparece no Calendário em "Vencimentos por
  resolver" como **Vencido 42,30 €**; o painel do evento só tem "Ir para a
  origem"; a lista de faturas em Contas de serviços não tem ações; depois de
  criar um contrato EDP, "Conferir cobranças" diz "Sem faturas neste
  contrato" (as faturas antigas não se associam e não há edição). Impacto:
  o calendário e os totais "por pagar" de novembro passam a conter uma
  dívida inexistente sem forma de a resolver (ADR-0033 §6: vencidas mantêm-se
  até serem liquidadas ou canceladas — aqui nenhuma das duas é possível).
  Causa: `apps/api/src/calendar/calendar.service.ts:209-210` só considera
  pagos os débitos ligados (`bill.payments`); a ligação só existe a partir de
  um contrato (`docs/operations/16-contratos-e-auditoria.md`), e o formulário
  de fatura de um fornecedor sem contrato não oferece contrato. Não está no
  catálogo.
- **Lacuna**: não há ecrã de gestão de categorias. As categorias por omissão
  vêm do registo; só se criam no ecrã de importação (e não ao registar uma
  despesa manual); não se renomeiam nem arquivam pela interface (a API tem
  `POST`/`PATCH /categories`).

### Volume, regras, divergências, moedas cruzadas, parcelado BRL, janeiro 2027
- 5 regras criadas; extrato Itaú sintético de 146 linhas (jan–dez/2026) com
  146/146 categorias sugeridas pelas regras; importação em ~5 s. Saldo Itaú
  1200,75 + 8117,27 = 9318,02 R$ ✔. Novembro BRL: receitas 4500 + 4193,81 =
  8693,81 R$; despesas 320 + 1014,70 = 1334,70 R$ ✔ (somas feitas com awk
  sobre o CSV).
- Transações com 191 movimentos: páginas de 100 + 91, sem sobreposição;
  "← Primeira página" ✔. Limitação: a lista só filtra por texto e tipo — não
  há filtro por conta, cartão, categoria ou período.
- Contrato Vodafone com débito de 45 € (contratado 39,99): "Divergente —
  diferença de 5.01 EUR" e item em "Precisa de atenção" com impacto 5,01 €;
  "Resolvido" fecha e "Verificar agora" não o reabre ✔.
- Emparelhamento entre moedas: Nubank −630 R$ (11/12) e CGD +100 € (12/12)
  proposto com "taxa efetiva 0.15873015873" (número cru, sem formato pt-PT);
  após confirmar, despesas BRL de dezembro −630 e receitas EUR −100 ✔.
- Relatório dez/2026 com tudo acumulado: reembolsos EUR 54,80 = devolução
  Zara 50 + estorno no cartão alimentação 4,80 ✔; base EUR receitas
  1973,21 + 669,34×0,16 = 2080,30 €; despesas 1629,12 + 1018,72×0,16 =
  1792,12 € ✔.
- Parcelado BRL 1.200,00 R$ em 4x no Nubank com "Fatura da 1.ª parcela"
  2027-02: 4 faturas de 300 R$ (fev–mai/2027) ✔.
- Recorrência: valor esperado 750 → 780 propagado às ocorrências futuras ✔;
  ligar "Renda janeiro" (750) à ocorrência de 780: variação 3,8 % < 10 %, sem
  alerta ✔.
- Janeiro/2027 EUR: receitas 1900; despesas 750 + 333,33 + 64,20 + 60 + 45 =
  1252,53 € ✔. Saldo EUR fim de janeiro 15 713,96 € = ativos 16 342,89 −
  dívida Visa até janeiro 628,93 ✔; BRL 16 606,72 R$ = 7560 + 9318,02 −
  271,30 ✔.

### Validações, pessoas, extratos brasileiros, extrato de benefício
- Valor "10,555" → "EUR aceita no máximo 2 casas decimais."; "-5,00" →
  "Escreva um valor sem sinal negativo."; "abc" → "Não é possível ler este
  valor…" (inline, `aria-invalid`) ✔. "0,00" → erro da API "Uma linha não pode
  ter montante zero." (jargão contabilístico "linha", menor). Despesa de
  99 999 999 999,99 € numa carteira de dinheiro aceite sem aviso (anulada a
  seguir).
- Editar conta: nome e titular alteráveis; moeda e saldo inicial não
  (consistente com imutabilidade do livro). Relatório por pessoa: Pedro
  99,99 + 18,50 + 3,40 = 121,89 €; Rita + Pedro = despesas líquidas na base
  1732,52 € ✔.
- Extrato sintético formato Banco do Brasil: banco reconhecido sem mapeamento,
  3 linhas de saldo excluídas, saldo final da conta 2560,65 R$ = "S A L D O"
  do extrato ✔.
- Extrato CSV do cartão alimentação: linha positiva exige escolher
  carregamento/estorno ✔; saldo −2,50 + 160 − 12,50 − 35,20 = 109,80 € ✔;
  o "Carregamento previsto" de 28/12 desaparece do calendário ✔.

### Últimos percursos (18:10–18:16)
- Pagamento a mais com consentimento: 100 € sobre 70 € em aberto → fatura de
  novembro "Paga" com "A favor, a transitar: 30,00 €"; dezembro 528,93 − 30 =
  498,93 € "Parcialmente paga"; dívida 962,26 − 100 = 862,26 € ✔.
- Extrato CSV do cartão Visa: compra já registada detetada (ligada); linhas
  positivas pedem "Devolução" ou "Pagamento da fatura" com sugestão correta
  ("A descrição fala em devolução"; "Há um pagamento de fatura registado com o
  mesmo valor em datas próximas"); dívida 862,26 + 27,49 = 889,75 € ✔.
- Formato pessoal pt-BR: "R$ 7.560,00", "€ 5.511,57", datas "10 de mai. de
  2027" em Contas, Transações e Dashboard ✔; reposto o do agregado.
- Importar linha sem categoria: botão desativado com "Falta a categoria na
  linha 2." ✔.
- Despesa manual duplicada (Pingo Doce 123,99 € em 12/12) gravada sem aviso;
  anulada a seguir.
- Orçamento: editar limite 50 → 40 (estado "Perto do limite (80%)", 90.0%) e
  eliminar limite com confirmação ✔.
- Fornecedor com contrato ativo arquivado sem confirmação; reativado ✔.

## Estado do ambiente no fim

Contentores `home-erp-postgres-audit-20261213` (5440) e
`home-erp-backup-agent-audit-20261213` (4461), API (3361) e Vite (5201)
continuam a correr para inspeção. Ficheiros da sessão em `.audit-run/`
(registos, armazenamento, backups) e `compose.audit.yaml`, fora do Git.
Nenhum commit, push, merge, release ou deployment. Nenhum código alterado.
