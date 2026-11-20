# Registo diário do desenvolvimento autónomo

**Função deste ficheiro:** memória compacta do agente diário. É o **único**
documento que o agente lê por omissão em cada execução. Manter curto. Quando
o histórico passar de 30 linhas, mover as mais antigas para
[docs/history/](../history/).

**Objetivo:** módulo financeiro familiar completo, integrado e testado até
**2026-12-31**, para utilização pela família a partir de janeiro de 2027.
Requisitos detalhados: issue #1 do GitHub (`guiazca/home-erp`). Não reler
diariamente; só quando uma tarefa o exigir.

**Autorizações do proprietário (2026-11-03):** commits em branches isoladas e
**merge automático na `main`** depois de lint, typecheck e testes verdes.
Sem dados reais, sem operações destrutivas, sem dependências estruturais novas
sem registo prévio em «Dúvidas para o proprietário».

## Como verificar

```
pnpm install --frozen-lockfile && pnpm db:generate
pnpm lint && pnpm typecheck && pnpm test      # sem base de dados
pnpm smoke                                    # exige PostgreSQL em Docker; só localmente
```

## Estado resumido

**Existe e está verificado** (detalhe em [01-current-state.md](01-current-state.md)):
autenticação e sessões; isolamento por household; contas multimoeda; categorias
hierárquicas; receitas, despesas e transferências; cartões, ciclos e faturas;
parcelas; recorrências com cobranças esperadas; faturas de consumo com leituras
e decomposição de variação; divergências; Financial Inbox; dashboard;
importação CSV com pré-visualização e deduplicação (API e ecrã); relatório mensal e anual consolidados (API); orçamentos com
coluna de comprometido (API e ecrã); lint com regras de fronteira.

**Não existe:** titularidade por pessoa e consolidação sem dupla contagem;
importação OFX/PDF; conciliação de importados com lançamentos existentes;
preservação de documentos originais; CRUD de regras de categorização e
aprendizagem por correção; contratos e trilha contrato → fatura → banco;
alertas com pergunta ao utilizador; histórico de consumo mensal/anual
normalizado; gráficos; exportação; backup/restore; CI.

**Testes:** 198 unitários (API). O pacote web não tem testes.

## Autorização excecional de maior esforço — 20 e 21/11/2026

**Pedido expresso do proprietário (20/11):** nestes dois dias, o agente pode usar substancialmente mais tempo e tokens do que o habitual, até cerca de **5 horas por execução**, se os limites reais da plataforma o permitirem. O proprietário indicou aproximadamente 57% de quota restante; **isto não é quota verificada pelo agente nem autorização para gastar sem critério**. Não é necessário esgotar o limite: parar quando o trabalho útil estiver concluído, perante bloqueios, ou quando os testes falharem sem solução segura. **Esta exceção termina após 21/11/2026; não altera a rotina permanente.**

**Exceção temporária à regra de uma microtarefa/dia:** executar várias fatias completas e testáveis por sessão, preferindo (1) integração do Banco do Brasil e Bradesco no ecrã de importação, validação de saldos e testes com fixtures totalmente sintéticas; (2) fluxo ponta-a-ponta da importação, confirmação, conciliação e relatório mensal; (3) seletor por pessoa no relatório; (4) preparação de smoke test com PostgreSQL e estratégia de backup/restore. Priorizar utilidade em janeiro de 2027 sobre funcionalidades avançadas. Trabalhar em incrementos pequenos, com lint/typecheck/testes, commits rastreáveis e merge na main apenas após verificações verdes. Não inventar resultados de testes de integração ou execução em Docker. Não adicionar dados bancários reais ao GitHub, nem fazer operações destrutivas. Se a execução de 20/11 já tiver ocorrido quando esta nota for lida, **não assumir que houve uma segunda execução nesse dia**: aplicar o esforço extra na próxima execução disponível, sem criar uma agenda nova nem alterar o horário automaticamente.

## Pedido de sessões adicionais — 20 e 21/11/2026

**Pedido explícito do proprietário em 20/11 à noite:** além da execução diária habitual, realizar **mais uma sessão em 20/11** e **duas sessões em 21/11**, com esforço maior, dentro dos limites efetivamente disponíveis do Claude Code. Captura de ecrã do utilizador: Session (5hr) 1%, Weekly (7 day) 57%, Weekly Fable 17%; percentagens de uso apresentadas pela interface, **não uma garantia de tempo/tokens disponíveis para qualquer modelo**. A quota semanal reinicia em 22/11 às 18:59 conforme captura; a sessão reinicia às 23:59. Atenção: o painel mostra *utilização*, não saldo restante — 57% semanal é quota usada, não 57% restante.

**Importante — este ficheiro NÃO agenda nem inicia execuções:** o operador/serviço que invoca Claude Code tem de criar/disparar as sessões extra na plataforma onde o agente roda. Não declarar que estão agendadas até haver confirmação de configuração. Caso não seja possível iniciar a sessão extra de hoje, não inventar execução retroativa. Para cada sessão, trabalhar até ~5h apenas se útil e permitido, com tarefas incrementais, testes e paragem segura. Prioridades: parsers BB/Bradesco e interface, validação de saldos, fluxo ponta a ponta, relatório por pessoa, testes e backup. Manter commits isolados e não sacrificar qualidade para consumir quota.

## Decisão do proprietário — relatórios multimoeda (20/11/2026)

**Decisão após execução local intensiva:** o relatório mensal deve apresentar **totais separados por moeda original (EUR e BRL)** mesmo quando não há câmbio. Não somar moedas diferentes. A consolidação em EUR é **adicional**, só quando existir taxa de câmbio explícita, identificada por data/fonte e política de conversão; não inventar taxas nem apresentar total parcial como total completo. Indicar claramente valores não convertidos. Uma taxa efetiva de transferência internacional não deve ser aplicada automaticamente a despesas não relacionadas. Preferir implementação incremental: (1) API e ecrã com receitas/despesas/saldos por moeda, por categoria quando possível, testes; (2) modelo de taxas manuais auditáveis e consolidação convertida, com tratamento explícito de ausência de taxa. Preservar exclusão de transferências próprias, pagamentos de cartão e estornos das despesas.

**Relatório da sessão local recebido:** alterações de importação BB/Bradesco e smoke test PostgreSQL foram concluídos localmente com 209 testes unitários e 14/14 verificações de importação, mas commits `4a38db0`, `b58635c`, `6ec9252` estão **apenas na main local, três commits à frente de origin; ainda não houve push**. Não assumir que o agente remoto já os vê. Antes de trabalho remoto sobre estes ficheiros, sincronizar com segurança; evitar sobrescrever branches ou perder alterações. Os testes reportados não incluem verificação visual nem extratos reais.

## Entrega obrigatória de pacote Docker — 20/12/2026

**Decisão do proprietário (20/11):** entregar até **20/12/2026** um **pacote Docker de produção instalável e testado** para servidor doméstico Debian 13 linux/amd64; não apenas Dockerfiles. Antecipar trabalho em dezembro, em paralelo com MVP financeiro, e reservar 21–31/12 para instalação, validação e correções. Esta decisão substitui a regra antiga de dockerização apenas após todas as tarefas I.

**Aceitação:** Compose com web/API/PostgreSQL, DB sem porta externa, volumes persistentes para DB e documentos, healthchecks, ordem de arranque; Dockerfiles multi-stage compatíveis com CPU X99 sem AVX-512; frontend estático com proxy da API; .env.example e geração segura de segredos; Prisma migrate deploy sem reset; backups e restauro de DB + ficheiros testados em ambiente isolado; guia de instalação, atualização, rollback, logs e portas. Após configuração, arranque com `docker compose up -d --build` sem pnpm/Node no servidor. Smoke test real em Docker de login, importação CSV e relatório com dados sintéticos; não declarar pronto sem testes. Não publicar dados bancários reais ou segredos. O proprietário instala no servidor; o agente prepara e testa o pacote.

## Integração Docker com OnPromise / Infisical — decisão de arquitetura (20/11/2026)

O proprietário já possui homelab Proxmox/OnPromise e Infisical para gestão de segredos. No histórico OnPromise foi documentado o padrão **Infisical Agent dedicado → ficheiro .env root:root 0600 fora do Git → Docker Compose env_file**, com diretório em /srv/homelab/secrets/, agente com identidade de privilégio mínimo e serviços na rede Docker `proxy` quando necessário. **Adaptar ao Home ERP**, sem presumir que caminhos, domínios, redes ou agentes estejam ativos na máquina de destino: confirmar a configuração real antes da entrega.

Para o pacote de 20/12: fornecer Dockerfiles multi-stage de web/API e Compose de produção, mais integração **opcional** com o Infisical existente via identidade/agent específicos do Home ERP e ficheiro dedicado `/srv/homelab/secrets/home-erp/.env` (permissões restritas); documentar bootstrap e recuperação quando Infisical estiver indisponível. Segredos do próprio Infisical nunca são guardados no Infisical. API e PostgreSQL recebem apenas variáveis necessárias, frontend nunca recebe segredos, DB sem porta pública, não partilhar credenciais de outros serviços. Considerar rede proxy existente para acesso web, mas não assumir domínio/TLS já configurados. Nunca copiar valores secretos para logs, repositório, imagens ou comandos. **O utilizador quer um pacote completo, não apenas um Dockerfile.** Não alterar stacks existentes OnPromise sem autorização explícita.

## Regra de alternância

Tarefas de **mapeamento/pesquisa** (A1, E1, pesquisa de formatos) e de
**implementação** alternam: depois de um dia de mapeamento, o dia seguinte
implementa; nunca dois dias seguidos só de pesquisa. O resultado do
mapeamento fica em 10 linhas na própria tarefa, para a implementação do dia
seguinte não ter de reler código.

## Fila de microtarefas (executar por ordem; uma por dia; dividir se for grande)

### A — Titularidade e consolidação do casal
Modelo de uso: **a importação é separada por conta** (cada um importa o seu extrato); **o relatório é um só**, consolidado.
Situação real (2026-11-03): o casal tem **contas separadas**, cada pessoa com a sua; não há conta conjunta por agora. Cada conta tem um titular; o titular nulo (conta conjunta) fica suportado no modelo, mas não é o caso principal. O que mais importa: o total consolidado por categoria, independentemente de quem pagou. Gastos por pessoa são secundários e derivam do titular da conta. Reembolsos e transferências entre as contas de ambos não contam como despesa. Pressuposto até o proprietário dizer o contrário: ambos veem todas as contas do household; a vista por pessoa é um filtro, não uma restrição de acesso.
- [x] A1. (concluída 2026-11-04) Mapeamento do `schema.prisma`, resultado:
  1. `Household`: `baseCurrency` (moeda de consolidação, por omissão EUR), timezone, locale; relações para contas, transações, categorias, memberships, etc.
  2. `HouseholdMembership`: `householdId`, `userId`, `role` (string livre, por omissão OWNER); único por (household, user). É a única noção de «pessoa» no household.
  3. `FinancialAccount`: **não tem titular**. Tem `householdId`, `kind`, `type`, `currency`, `status`, `openingBalance`, `institutionId`. A2 acrescenta `ownerMembershipId` opcional + relação a `HouseholdMembership`.
  4. `Transaction`: `householdId`, `kind` (EXPENSE, INCOME, TRANSFER, CARD_PAYMENT, ADJUSTMENT, OPENING_BALANCE), `status`, `date`, `merchantId`, `provenance`; **sem** pagador, beneficiário nem pessoal/familiar.
  5. Montantes e conta vivem em `Posting` (`accountId`, `categoryId`, `amount` Decimal(20,6), `currency`, `baseAmount` opcional na moeda do household). A categoria está no posting, não na transação.
  6. Já excluídos por tipo: TRANSFER e CARD_PAYMENT «nunca receita nem despesa» (comentário no enum); isto sustenta A4 sem dupla contagem, sendo a lacuna só o emparelhamento de transferências importadas (A3b).
  7. Consequência para A4: «quem pagou» = titular da conta do posting (A2); consolidar com `baseAmount` quando existir, senão `amount` só se `currency` = `baseCurrency`.
  8. Não existe campo de pessoal/familiar nem pagador; A3 continua opcional.
- [x] A2. (concluída 2026-11-05) Titularidade da conta: `ownerMembershipId` opcional (nulo = conjunta); migration `20261105090000_account_owner` (escrita à mão, **não aplicada**); validação no serviço (membro tem de ser do mesmo household); teste de isolamento. Exposto em `POST/PATCH /accounts` e na listagem.
- [ ] A3. (opcional, baixa prioridade) Campos `paidByMembershipId` e `scope` (`PERSONAL` | `FAMILY`) nas transações. Só fazer depois de A4 e A5, e só se o proprietário sentir falta. Por omissão, «quem pagou» é o titular da conta (A2), sem campo novo.
- [ ] A4. (fatia 1 concluída 2026-11-06: `GET /reports/monthly` com receitas, despesas, líquido, despesas por categoria e por pessoa, sem dupla contagem, `reports/consolidated-report.ts`; fatia 2 concluída 2026-11-07: `GET /reports/balances` com saldo por conta, património na moeda base e contagem de candidatos a transferência por emparelhar, `reports/balances.ts`; fatia 3 concluída 2026-11-10: estornos explícitos (`refunds`) e fluxo diário com líquido acumulado (`dailyFlow`) no relatório mensal; **A4 concluída**) **Relatório consolidado (prioridade máxima do proprietário).** Endpoint mensal por household com: receitas e despesas totais; despesas por categoria; a **vista principal é por categoria, somando as contas de todos**: a luz é luz, pague quem pagar; como vista secundária, despesas por pessoa, derivadas do titular da conta (A2), sem campos novos; saldo e património somados das contas de ambos; fluxo do mês. Sem dupla contagem: transferências entre contas próprias, pagamentos de cartão e estornos não entram como despesa. Cenários de teste: a mesma categoria paga por um mês por um e no mês seguinte pelo outro (o total da categoria é igual, independentemente de quem pagou); reembolso entre cônjuges tratado como transferência entre contas próprias; pagamento de cartão e estorno; transferência entre as contas do casal; o total consolidado é igual à soma das partes por pessoa. O relatório mostra, de forma discreta, o número de movimentos candidatos a transferência ainda por emparelhar, porque afetam receitas e despesas (não o saldo total).
- [ ] A5. (fatia 1 concluída 2026-11-17: `GET /transactions?ownerMembershipId=` filtra por titular da conta, só como filtro de vista; fatia 2 concluída 2026-11-18: ecrã `/relatorio` com escolha de mês, resumo, categorias, vista por pessoa e fluxo diário; falta seletor de pessoa e vista no dashboard) Ecrã do relatório consolidado (mensal, com escolha de mês) e filtro por pessoa: filtro por pessoa nas transações e vista consolidada/por pessoa no dashboard.
- [ ] A6. (fatia 1 concluída 2026-11-14: `GET /reports/annual?year=` com totais por mês, acumulado do ano, por categoria e ano anterior, `reports/annual-report.ts`; falta a exportação CSV, depois de I1) Relatório consolidado anual: totais por mês e por categoria, acumulado do ano, comparação com o mesmo mês do ano anterior quando existir histórico; exportável (CSV) quando I1 existir.
- [ ] A3b. (baixa prioridade; decisão do proprietário em 2026-11-03: transferências entre os dois são raras e o saldo total não muda) **Emparelhar transferências entre contas do casal vindas de importações separadas.** Cada pessoa importa o extrato da sua conta (importação por conta, relatório único). Uma transferência de um para o outro aparece como débito num extrato e crédito no outro, e sem emparelhamento contaria como despesa e como receita no consolidado. Regra: na pré-visualização e depois da importação, propor emparelhar um débito e um crédito em contas diferentes do mesmo household com o mesmo montante, sinais opostos e datas a menos de 3 dias; **a ligação só se faz com confirmação humana** e passa a ser uma transferência (não entra em despesas nem receitas). Mesmo critério para reembolsos entre os dois. Testes: par claro, dois candidatos ambíguos (pede escolha), montante igual em household diferente (nunca emparelha), isolamento por household.

### B — Importação de extratos
O banco do proprietário exporta **CSV e PDF**, não OFX. O CSV é o caminho principal; o OFX (B1, B2) passa a baixa prioridade e só se faz quando o resto da fila o permitir.
- [ ] B0. (fatia 1 concluída 2026-11-08: `millennium-bcp.ts` localiza o cabeçalho, lê metadados e dá o mapeamento por omissão; fatia 2 concluída 2026-11-09: `checkStatement` avisa se a moeda difere ou se a soma dos movimentos não bate com o saldo, devolvido em `warnings` na pré-visualização; fatia 3 concluída 2026-11-11: ecrã deteta o cabeçalho Millennium, aplica o mapeamento por omissão e mostra os `warnings`; **B0 concluída**) Suportar o extrato Millennium BCP. Estrutura observada num exemplo do proprietário (2026-11-03; nada do conteúdo real foi copiado para o repositório): cerca de 11 linhas de metadados antes da tabela (título, conta, rede, moeda base, quatro saldos, período «Data de/até», linha em branco); cabeçalho `Data lançamento | Data valor | Descrição | Montante | Tipo | Saldo`; datas `dd-mm-aaaa`; montante com ponto decimal e sinal negativo para débitos (`-3.29`); `Tipo` = Débito/Crédito; `Saldo` por linha. **Lacuna do parser atual:** `toRows` assume o cabeçalho na primeira linha, por isso falha com o bloco de metadados. Fatia 1: localizar a linha de cabeçalho (primeira linha que contenha «Data lançamento» e «Montante»), ler o período e a moeda dos metadados, ignorar o resto acima; mapeamento por omissão para este banco; fixture **inventada** (nunca copiar números de conta nem descrições reais); testes. Fatia 2: usar o saldo da última linha para validar a soma dos movimentos. **Confirmado em 2026-11-03:** o ficheiro descarregado é CSV (`MOVS_0_AAAA.csv`), separador `;`, 12 linhas antes do cabeçalho (a 12.ª em branco), cabeçalho na linha 13, metadados no formato `Rótulo:;valor`. Não é preciso nenhuma dependência nova. O agente nunca lê o ficheiro real do proprietário; usa só esta descrição e fixtures inventadas.
- [ ] B1. (baixa prioridade) Parser OFX (SGML 1.x e XML 2.x) puro, sem dependências, em `apps/api/src/imports/ofx-parser.ts`, com a mesma forma de saída do `csv-parser.ts`; testes com ficheiros sintéticos.
- [ ] B2. (baixa prioridade) Ligar OFX ao fluxo preview/confirm existente (deteção por extensão e conteúdo); teste.
- [ ] B3. (fatia 1 concluída 2026-11-12: `reconciliation.ts` escolhe o candidato mais próximo (±2 dias) e a pré-visualização devolve `linkCandidate` com `ambiguous`; fatia 2 concluída 2026-11-13: `confirm` aceita `linkToTransactionId` em vez de `categoryId` e liga sem criar lançamento nem alterar valores; falta só o ecrã, em B5) Conciliação: na pré-visualização, procurar lançamento existente equivalente (mesma conta, mesmo montante, data ± 2 dias) e propor «ligar» em vez de «criar»; testes.
- [ ] B4. (fatia 1 concluída 2026-11-15: `StoragePort` + `FilesystemStorage` em `apps/api/src/storage/` e `createBatch` guarda o original, cria `FileObject` com SHA-256 e liga `ImportBatch.fileId`; sem migration, o schema já tinha os modelos; fatia 2 concluída 2026-11-19: aviso na pré-visualização quando o mesmo SHA-256 já foi importado para a conta; falta só o MIME detetado) Preservar o ficheiro original: hash SHA-256 e armazenamento pelo adaptador de ficheiros (ADR-0010), isolado por household; migration; testes.
- [ ] B5. Ecrã de importação: OFX e ação «ligar a existente».

### B-BR — Extratos brasileiros (prioridade para 01/01/2027)
Decisão do proprietário (2026-11-15): além do Millennium BCP (Portugal), **Banco do Brasil e Bradesco** são indispensáveis para começar a controlar as finanças familiares em janeiro de 2027. Importação por conta, mantendo BRL como moeda original e consolidação familiar em EUR somente com taxa de câmbio explícita/justificável; nunca somar BRL e EUR diretamente.
**Amostra de layout do Banco do Brasil confirmada pelo proprietário em 2026-11-19:** CSV com cabeçalho `Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento` (texto fornecido com mojibake, p.ex. `LanÁamento`, `N∞ documento`, `SaÌda`). Datas `dd/mm/aaaa`; BRL com milhares `.` e decimais `,`; montantes negativos e positivos; tipo `Entrada`/`Saída`; ignorar como movimentos `Saldo Anterior`, `Saldo do dia`, `S A L D O` (usar saldos para validação). Conservar referência documental e detalhes para conciliação; TED/Pix repetidos com mesmo valor mas datas/referências diferentes não são duplicados. Não incluir dados reais de contrapartes, documentos, saldos ou valores da amostra no repositório. Criar fixtures inteiramente sintéticas. Este layout é do Banco do Brasil; ainda falta exemplo do Bradesco. Implementar mapeamento BB com fixtures inteiramente sintéticas.

**Amostra de layout Bradesco confirmada pelo proprietário em 2026-11-19:** CSV delimitado por `;`, primeira linha informativa `Extrato de: Ag: ... | Conta: ...` (não é cabeçalho nem movimento); cabeçalho de movimentos `Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)`; datas `dd/mm/aaaa`, decimal `,`, milhares `.`, créditos e débitos em colunas separadas, débitos positivos convertidos em saída negativa, saldo usado para conferência. Ignorar linhas `;;;;;`, rodapé `Os dados acima têm como base ...`, secção `Lançamentos periódicos` e seu segundo cabeçalho, `Não há lançamentos disponíveis`, e `Total` (não importar como movimentos). Cabeçalho de movimentos pode ter menos colunas do que linhas vazias ou secções de rodapé; parser deve localizar e delimitar a tabela correta. Não copiar números de agência, conta, documentos ou valores reais para o repositório; criar fixtures sintéticas. **BR1: layouts de Banco do Brasil e Bradesco agora fornecidos; falta implementar e validar parsers específicos.**

- [ ] BR1. (2026-11-16: o parser genérico já cobre vírgula decimal, milhares com ponto, dd/mm/aaaa, colunas débito/crédito e BRL, provado em `brazil-csv.spec.ts` com fixtures inventadas; falta só o layout real de cada banco, que exige exemplos anonimizados do proprietário) Mapear formatos de exportação realmente disponíveis no Banco do Brasil e no Bradesco (CSV, OFX, XLSX, PDF, conforme canal e tipo de conta). Não presumir layout; obter confirmação ou exemplos anonimizados antes de implementar parser específico. Não copiar dados bancários reais para o repositório.
- [ ] BR2. (fatia 1 concluída 2026-11-20: `brazil-banks.ts` com deteção/parsers BB e Bradesco ligados ao preview; fatia 2 concluída 2026-11-20: validação de saldos BB/Bradesco e deteção no ecrã; falta só testar com extratos reais) Implementar importação para ambos os bancos pelo formato viável, reutilizando preview, deduplicação, conciliação e confirmação; testes com fixtures sintéticas de datas, separadores, sinais, vírgula decimal, acentos e BRL.
- [ ] BR3. (parcial 2026-11-20: o ecrã reconhece BB/Bradesco, salta o mapeamento, deixa escolher a conta e avisa se não for BRL; consolidação BRL+EUR feita em 2026-11-20 (2.ª sessão): totais por moeda e conversão com taxa manual explícita) Disponibilizar seleção/mapeamento no ecrã, validar extratos de ambos e testar a coexistência de contas BRL e EUR, sem dupla contagem. Incluir no teste de aceitação antes de 01/01/2027.
Priorizar BR1–BR3 frente a OFX genérico, PDF avançado e funcionalidades não essenciais para o arranque, sem interromper correções críticas e segurança.

### C — Categorização
- [ ] C1. Verificar o que o motor de regras já lê e expor CRUD de regras na API; testes de isolamento.
- [ ] C2. Aprendizagem por correção: ao recategorizar uma transação importada, propor regra (descritivo contém/prefixo) para confirmação humana; testes.
- [ ] C3. Categorias por omissão: supermercado, farmácia, eletricidade, água, gás, telecomunicações, ginásio, seguros, restaurantes, transportes, saúde, educação, lazer, viagens.
- [ ] C4. Ecrã de regras e correção inline.

### D — Contratos e trilha contrato → fatura → banco
- [ ] D1. Modelo `Contract` (fornecedor, serviço, categoria, valor esperado, fixo/variável, periodicidade, vigência, fidelização, descontos com validade, tolerância); migration; CRUD; testes de isolamento.
- [ ] D2. Ligação contrato ↔ recorrência existente e contrato ↔ fatura de consumo.
- [ ] D3. Correspondência fatura ↔ movimento bancário (1:N, parcial, agregado); testes.
- [ ] D4. Divergência contrato × fatura × banco com esperado, faturado, debitado e diferença; cenário de teste €39,90 contratado vs €49,90 debitado.
- [ ] D5. Ecrã de contratos.

### E — Alertas com pergunta ao utilizador
- [ ] E1. Mapear, só leitura, que tipos a Inbox já cobre face a: duplicado, não identificado, em falta, acima do esperado, aumento, desconto expirado, recorrente desconhecido. 10 linhas aqui.
- [ ] E2. Explicação do utilizador: motivo enumerado (alteração contratual, consumo maior, cobrança indevida, acerto de período, despesa excecional, não sei) + texto livre + estado + evidências; auditoria; nunca alterar valores originais; testes.
- [ ] E3. Anti-ruído: severidade, tolerância configurável, snooze, agrupamento, não reabrir sem facto novo.
- [ ] E4. Ecrã Inbox: pergunta «qual o motivo?» com opções.

### F — Histórico de consumo
- [ ] F1. Agregação mensal e anual por serviço (kWh, m³, €, €/unidade, impostos) normalizada por dias; endpoint; testes.
- [ ] F2. Comparativo de períodos equivalentes e resposta explícita «não é possível concluir».
- [ ] F3. Gráficos no frontend.

### G — Documentos PDF
- [ ] G1. Extração de texto de PDF digital. Exige biblioteca nova: registar em dúvidas e esperar autorização. Definir estados de extração; nunca inventar valores.
- [ ] G2. Extração de campos de fatura com nível de confiança e revisão humana.
- [ ] G3. OCR para digitalizados (depois de G1 e G2).

### H — Planeamento
- [ ] H1. Despesas fixas vs variáveis no orçamento; previsão de pagamentos do mês; orçamento vs real por pessoa e categoria.
- [ ] H2. Oportunidades de poupança com regras simples e explicáveis.

### I — Prontidão para 2027
- [ ] I1. Exportação CSV/JSON por household.
- [ ] I2. Listar no guia, em 10 linhas, o que o proprietário tem de guardar (dump da base com `pg_dump` e volume dos ficheiros) e como restaurar. O agente não implementa nem agenda backups.
- [ ] I3. Teste de aceitação com um mês sintético completo da família, incluindo a conferência do relatório consolidado: cada total tem de bater com a soma das partes.

### J — Pacote Docker de produção (entrega obrigatória até 20/12/2026; começar antes, em paralelo com I)
Destino: home server Debian 13 (Trixie), x86_64, CPU da plataforma X99 (Haswell-E/Broadwell-E ou Xeon E5 v3/v4: tem AVX2, não tem AVX-512), na rede local. O proprietário instala e corre o Docker; o agente só escreve e revê os ficheiros e o guia. Imagens linux/amd64 (multi-arquitetura é opcional e não é necessário). Usar imagens base Debian ou slim em vez de Alpine, para coincidir com o servidor; não usar imagens que exijam AVX-512.
- [ ] J1. Dockerfile da API: multi-stage, `pnpm install --frozen-lockfile`, `prisma generate`, utilizador não-root, sem segredos na imagem, `HEALTHCHECK` no endpoint de saúde existente.
- [ ] J2. Dockerfile do frontend: build estático servido por servidor web mínimo, API em proxy no mesmo domínio. Se a escolha do servidor for relevante, registar um ADR curto.
- [ ] J1. Dockerfile da API: multi-stage, `pnpm install --frozen-lockfile`, `prisma generate`, utilizador não-root, sem segredos na imagem, `HEALTHCHECK` no endpoint de saúde existente.
- [ ] J2. Dockerfile do frontend: build estático servido por servidor web mínimo, API em proxy no mesmo domínio. Se a escolha do servidor for relevante, registar um ADR curto.
- [ ] J0. Antes de J1: pedir ao proprietário, na secção de dúvidas, os dados do home server (SO, arquitetura, Docker instalado, forma de acesso). Imagens multi-arquitetura se for ARM. Não instalar nada no servidor sem aprovação.
- [ ] J3. `compose.prod.yaml`: PostgreSQL, API e web; volumes nomeados para dados e ficheiros; `prisma migrate deploy` no arranque da API; variáveis por `.env` com `.env.example` sem segredos; sem portas da base de dados expostas; API e web só na rede local (HTTPS por proxy reverso é decisão futura); `restart: unless-stopped`; sem rotinas de backup (o backup é responsabilidade do proprietário).
- [ ] J4. Guia em português europeu: instalação, atualização e rollback. O que guardar e como restaurar fica descrito em I2; os backups em si são do proprietário. Os passos de build e arranque só podem ser **validados localmente pelo proprietário** (a cloud não tem Docker); o agente escreve e revê, e regista que não foi executado.

## Dúvidas para o proprietário (não bloqueiam; o agente avança noutra tarefa)

1. (resolvido em 2026-11-03) GitHub ligado ao Claude; rotina diária criada. Confirmar após a primeira execução (2026-11-04) que clonou, testou e fez push.
2. Autorizar biblioteca de extração de PDF (`pdf-parse` ou `pdfjs-dist`) para o épico G; e, mais tarde, motor de OCR.
3. Moeda principal e tratamento multimoeda na interface.
4. (parcialmente respondido em 2026-11-03: o banco dá CSV e PDF) Banco: Millennium BCP, CSV com `;` (descrito em B0). Resta apenas, ao testar com um extrato real, o proprietário confirmar que a importação funciona. O PDF de extrato fica abaixo do CSV, porque os movimentos já vêm no CSV; o PDF importa sobretudo para faturas e contratos (épico G).
5. Limiares de alerta por categoria e tolerância para «conta em falta».
6. (RESOLVIDO em 2026-11-15) Visibilidade de contas: o proprietário é o utilizador principal e a esposa não precisa de login. Todas as contas e cartões do household são visíveis ao utilizador autorizado, independentemente do titular; a separação por pessoa é apenas filtro para relatórios. A5 está desbloqueada. Preservar sempre isolamento entre households e autenticação; não interpretar esta decisão como acesso público.
7. (respondido em 2026-11-03) Produção: home server Debian 13 x86_64 (X99), rede local, Docker gerido pelo proprietário. Backups: responsabilidade do proprietário. Resta saber se haverá acesso fora de casa (VPN ou domínio); não bloqueia.
8. Gates 1–4 têm código sem relatório formal de aprovação; o roadmap ainda diz «aprovado no Gate 0». Assume-se que o mandato de 2026-11-03 autoriza o trabalho financeiro (Gates 3–4).

## Histórico (mais recente primeiro)

| Data | Tarefa executada | Resultado | Testes | Próximo passo | Bloqueios |
| --- | --- | --- | --- | --- | --- |
| 2026-11-20 (2.ª sessão) | **Erro em `transactions.service.ts`:** (1) com o cliente Prisma gerado antes da migration `account_owner`, o `tsc` falhava no filtro `account.ownerMembershipId` da listagem e a consulta `GET /transactions?ownerMembershipId=` falharia em execução; causa: `typecheck`/`lint`/`test` da API não regeneravam o cliente → `prisma generate` em `pre*` + teste de regressão; (2) **achado nos testes:** `createTransfer` entre moedas fazia `exchangeRate.create` numa tabela global com unicidade (par, data, fonte): segunda transferência BRL→EUR no mesmo dia (qualquer household) dava HTTP 409 → `upsert` com a taxa na chave única (migration `20261121100000`) + teste de regressão. Relatórios multimoeda etapa 1 (totais por moeda, saldos por moeda, filtro e seletor de pessoa) e etapa 2 (taxas manuais `reporting_rates` append-only, política de 31 dias, ecrã `/cambio`, [política](05-politica-cambio-relatorios.md)). Percurso completo `scripts/smoke-test-e2e-multicurrency.sh`. Branches `fix/stale-prisma-client-transactions`, `feat/multicurrency-reports`, `feat/reporting-exchange-rates`, integradas na main e publicadas | 224 unitários, lint (0 avisos na API), typecheck; **corridos contra PostgreSQL em Docker local:** smoke 29+27+21 (existentes), 14 (BR), 38 (e2e EUR/BRL com Millennium, BB, Bradesco, duplicados, saldos, transferências, ausência de taxa, isolamento) — todos passaram | Totais de `/reports/annual` por moeda e com taxas; verificar os ecrãs no browser; extratos reais; categorização (C1–C4); conciliação de transferências entre contas (A3b); backup (I2) | Ecrãs `/relatorio` e `/cambio` não verificados visualmente (web sem testes); filtro positivo por titular só testado em unitário; nomes das pessoas ainda aparecem como «Pessoa N» |
| 2026-11-20 | BR2 fatia 2 + BR3 parcial: conferência de saldos BB/Bradesco (âncora + pontos de controlo, em cêntimos com bigint), cabeçalhos tolerantes a mojibake, leitura Windows-1252 no browser, passo «extrato reconhecido» com escolha de conta, `detectedBank` no preview; `scripts/smoke-test-import-brazil.sh` | Branch `feat/br-balance-validation-import-screen` integrada na main; importação, duplicados, aviso BRL/EUR e reimportação provados contra PostgreSQL real em Docker local; **achado:** relatório mensal não mostra movimentos BRL (sem taxa de câmbio, `unconvertedCount`) | 209 unitários, lint (0 erros), typecheck, secret-scan; smoke Brasil 14/14 (os outros smokes não foram corridos) | Consolidação multimoeda: totais por moeda no relatório ou taxa explícita (decisão do proprietário); A5 fatia 3; testar com extratos reais | Ecrã não verificado visualmente; ordem cronológica assumida na validação de saldo |
| 2026-11-20 | BR2 fatia 1: deteção e parsers de Banco do Brasil e Bradesco (`imports/brazil-banks.ts`), integrados no preview; ignora linhas de saldo, rodapé e secção de lançamentos periódicos; aviso se a conta não for BRL | Branch `daily/2026-11-20-br-bank-parsers` integrada na main; o mapeamento do banco prevalece sobre o enviado; documento do BB entra na descrição para não colapsar transferências repetidas | 198 unitários, lint, typecheck verdes | BR2 fatia 2 (validação de saldo BB/Bradesco) e BR3 (ecrã); A5 fatia 3 | Nenhum; não testado com extratos reais |
| 2026-11-19 | B4 fatia 2: aviso de reimportação do mesmo ficheiro (SHA-256 por household e conta) na pré-visualização | Branch `daily/2026-11-19-reimport-hash-warning` integrada na main; só avisa, não bloqueia (os fingerprints por registo continuam a marcar duplicados); sem migration | 193 unitários, lint, typecheck verdes | A5 fatia 3 (seletor de pessoa) ou C1; BR1 recebeu amostras de layout de ambos os bancos em 2026-11-19 | Nenhum |
| 2026-11-18 | A5 fatia 2: ecrã do relatório mensal consolidado (`/relatorio`, `ReportPage`) | Branch `daily/2026-11-18-report-screen` integrada na main; só apresenta valores da API; pessoas rotuladas «Pessoa N» por falta de nomes na API; não verificado visualmente | 190 unitários, lint, typecheck verdes (web sem testes) | A5 fatia 3 (seletor de pessoa, dashboard) ou B4 fatia 2 | Nenhum |
| 2026-11-17 | A5 fatia 1: filtro por pessoa (`ownerMembershipId`, titular da conta) na listagem de transações | Branch `daily/2026-11-17-transactions-owner-filter` integrada na main; filtro de vista, sem restringir acesso; scoping por household mantido | 190 unitários, lint, typecheck verdes | A5 fatia 2: ecrã do relatório mensal com seletor de mês e pessoa | Nenhum |
| 2026-11-16 | BR2 (prova de viabilidade): testes do parser CSV com fixtures sintéticas em estilo brasileiro (BRL, vírgula decimal, dd/mm/aaaa, débito/crédito) | Branch `daily/2026-11-16-brazil-csv-fixtures` integrada na main; nenhum código de produção alterado; layouts reais de BB e Bradesco continuam por confirmar | 187 unitários, lint, typecheck verdes (ver abaixo) | A5 (ecrã do relatório) ou BR1 se o proprietário fornecer exemplos anonimizados | BR1 depende de exemplos do proprietário |
| 2026-11-15 | B4 fatia 1: porta de storage em filesystem e preservação do original na importação | Branch `daily/2026-11-15-import-original-file` integrada na main; diretório por `STORAGE_DIR` (omissão `data/files`, ignorado pelo git); chave física UUID por household, nunca sobrescreve; blob apagado se a transação falhar; não testado contra disco real da app nem PostgreSQL | 184 unitários, lint, typecheck verdes | B4 fatia 2 (avisar reimportação do mesmo hash) ou A5 se a dúvida 6 for respondida | Nenhum |
| 2026-11-14 | A6 fatia 1: relatório anual consolidado (`GET /reports/annual`) | Branch `daily/2026-11-14-annual-report` integrada na main; reutiliza o relatório mensal (sem dupla contagem); comparação com ano anterior só se houver movimentos; A5 não feita por causa da dúvida 6 pendente | 180 unitários, lint, typecheck verdes | B4 (hash e armazenamento do original) ou A5 se a dúvida 6 for respondida | Nenhum |
| 2026-11-13 | B3 fatia 2: ação «ligar» no confirm da importação (`linkToTransactionId`) | Branch `daily/2026-11-13-import-link-confirm` integrada na main; só liga lançamento do mesmo household e conta, com o mesmo montante e ainda sem ligação; valores nunca alterados | 176 unitários, lint, typecheck verdes | A5 (dúvida 6 resolvida em 2026-11-15) ou B4 | Nenhum |
| 2026-11-12 | B3 fatia 1: candidato de ligação (`linkCandidate`) na pré-visualização de importação | Branch `daily/2026-11-12-import-link-candidate` integrada na main; ação «ligar» ainda não existe | 171 unitários, lint, typecheck verdes | B3 fatia 2 (ligar no confirm, sem duplicar lançamento) ou A5 (confirmar dúvida 6) | Nenhum |
| 2026-11-11 | B0 fatia 3: ecrã de importação com mapeamento Millennium por omissão e avisos do extrato | Branch `daily/2026-11-11-import-screen-warnings` integrada na main; sem testes web (pacote não os tem), estilo `alert--warning` não verificado visualmente | 167 unitários, lint, typecheck verdes | A5 (confirmar dúvida 6) ou B3 | Nenhum |
| 2026-11-10 | A4 fatia 3: estornos explícitos e fluxo diário no relatório mensal | Branch `daily/2026-11-10-report-flow` integrada na main | 167 unitários, lint, typecheck verdes | A5 (confirmar dúvida 6) ou B0 ecrã | Nenhum |
| 2026-11-09 | B0 fatia 2: validação de moeda e de saldo do extrato Millennium BCP (`warnings` no preview) | Branch `daily/2026-11-09-statement-checks` integrada na main | 165 unitários, lint, typecheck verdes | A4 (fluxo/estornos) ou A5 | Nenhum |
| 2026-11-08 | B0 fatia 1: localizar cabeçalho Millennium BCP após metadados; deteção de separador em 15 linhas | Branch `daily/2026-11-08-millennium-table` integrada na main | 163 unitários, lint, typecheck verdes | B0 fatia 2 ou A4 (fluxo/estornos) | Nenhum |
| 2026-11-07 | A4 fatia 2: saldos por conta, património e candidatos a transferência (`GET /reports/balances`) | Branch `daily/2026-11-07-report-balances` integrada na main | 159 unitários, lint, typecheck verdes | A5 (ecrã do relatório) ou fluxo/estornos do A4 | Nenhum |
| 2026-11-06 | A4 fatia 1: relatório mensal consolidado (função pura, serviço, endpoint) | Branch `daily/2026-11-06-consolidated-report` integrada na main | 159 unitários, lint, typecheck verdes | A4 fatia 2 (saldo/património, fluxo, estornos, candidatos a transferência) | Nenhum |
| 2026-11-05 | A2: titular opcional da conta (schema, migration à mão, serviço, DTOs) | Branch `daily/2026-11-05-account-owner` integrada na main | 148 unitários, lint, typecheck verdes (migration não aplicada, `pnpm smoke` não corrido) | A4 (relatório consolidado; A3 é opcional) | Nenhum |
| 2026-11-04 | A1: mapeamento só leitura de titularidade no schema | Resultado em 8 pontos na tarefa A1; conta sem titular, A2 é o passo seguinte | Nenhum (só docs; não corridos) | A2 (ownerMembershipId + migration à mão) | Nenhum |
| 2026-11-03 | Arranque: levantamento do estado, criação deste registo, correção de divergências em AGENTS.md e current-state, `pnpm test` passa sem testes web, `pnpm db:generate` na raiz, rotina diária criada | Baseline verde | 145 unitários, typecheck, lint | A1 | Primeira execução da rotina por confirmar |
