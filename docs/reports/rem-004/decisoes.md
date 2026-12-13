# REM-004 — Decisões tomadas por delegação (29/11/2026)

**Origem:** a 29/11, durante a sprint, o proprietário recebeu a lista dos cinco
pontos pendentes e escreveu: «Tome a decisão e deixe registrada, o que decidiu,
siga». As decisões abaixo foram tomadas pelo coordenador (agente de IA) ao abrigo
dessa delegação. Valem para a REM-004; qualquer uma pode ser revertida pelo
proprietário antes de integrar o respetivo PR. A delegação **não** autoriza
*merge*, release nem deployment.

| Ponto | Decisão | Motivo | Alternativa rejeitada |
| --- | --- | --- | --- |
| **TRC-013 (D9)** | **Aprovada a recomendação.** Na confirmação, recusar a linha quando foi criado um movimento igual (conta, valor, ±3 dias) **depois** da pré-visualização. A pessoa pode declarar que é outro movimento; a declaração é auditada | Cumpre «a confirmação respeita a pré-visualização ou explica a divergência» sem descartar nada em silêncio | Só avisar (a duplicação continuaria a ser o resultado por omissão) |
| **TRC-019 (janela)** | Ligar uma linha a um movimento exige **±5 dias**, além da mesma moeda | É a janela que o código já usa para o mesmo pagamento registado dos dois lados | ±2 dias (recusaria acertos de fim de semana prolongado); sem limite (o defeito) |
| **TRC-021** | Corrigir com um parâmetro **opcional** `description` em `payCardStatementInTx`, **só com reserva confirmada** pela outra sessão. Sem confirmação, fica pendente | É a alteração mais pequena; o comportamento sem o parâmetro não muda | Atualizar o registo depois de o criar (reescrita de um movimento contabilizado, contornando a fronteira) |
| **TRC-008** | **Sem migration nesta sprint.** Entrega parcial: a API e o histórico passam a mostrar o destino de cada linha importada. O motivo das linhas **não** importadas não fica guardado, e o defeito **continua aberto** até à DE-10 | O plano exige que a cadeia de restauro (onda 1) venha antes da primeira migration, porque cada migration torna os backups anteriores «de esquema antigo» | Migration agora |
| **IMP-020** | Corrigir com um **aviso explícito** quando o limite de 2 000 corta o emparelhamento, **só com reserva confirmada** de `transfers/` e do ecrã. Sem confirmação, fica pendente | O mínimo que elimina a falha silenciosa, compatível com o congelamento | Alterar o algoritmo ou paginar (é a DE-12, mais larga) |

**Ratificação (1/12/2026):** o proprietário ratificou a decisão **TRC-013 (D9)** acima: alternativa (a), com os critérios de conta, valor e ±3 dias, e a declaração explícita auditada. A implementação em `main` corresponde a esta decisão e tem testes de regressão em `apps/api/test/integration/import-declarations.itest.ts`. O caso dos movimentos anteriores à pré-visualização fica no issue [#120](https://github.com/guiazca/home-erp/issues/120).

**Ratificação (1/12/2026), TRC-019 (janela):** o proprietário ratificou a janela de **±5 dias** para ligar uma linha a um movimento, além da mesma moeda, conforme a decisão delegada acima. A proximidade de datas, isoladamente, **não** justifica uma associação automática: a ligação só acontece quando a pessoa a escolhe. Mantêm-se os restantes critérios de associação e a janela de ±3 dias da D9, sem alterações. Testes: `apps/api/test/integration/import-locks.itest.ts` (moeda, janela e proximidade).

**Ratificação (1/12/2026), IMP-010 (DE-11):** o proprietário ratificou a opção (b) da DE-11, com uma alteração: importar uma linha sinalizada como possível duplicação de um movimento manual exige confirmação explícita e fica auditado. Não se implementa a ligação a movimentos manuais nesta fase. A verificação reutiliza a declaração de movimento registado da D9, com a mesma janela de ±3 dias e a mesma moeda que o aviso do ecrã. Testes: `apps/api/test/integration/import-declarations.itest.ts` (bloco IMP-010) e `import-locks.itest.ts`. A ligação a movimentos manuais fica para avaliação futura, em issue separado. IMP-020 confirmado por testes (limite de 2 000 com aviso na API e no ecrã; sem alteração de código).

**Estado reconciliado (13/12/2026), IMP-010:** a frase «não se implementa a ligação a movimentos manuais nesta fase» deixou de descrever a implementação. A ligação a movimento manual existe na API (`linkToTransactionId`) e na web, e o [ADR-0030](../../decisions/ADR-0030-janelas-de-ligacao-de-importacao.md) (7/12/2026, aceite) fixa as janelas como parte do desenho. A declaração obrigatória da ratificação de 1/12 mantém-se. O estado passa a integrado no [catálogo](../qa/catalogo-de-defeitos.md). Continua por fazer: desligar uma ligação errada (sem decisão).

**Continua por decidir (não está na lista delegada):** o risco de atualização
encontrado pela QA do R2.7, descrito no [relatório](relatorio.md). Aceitar um
risco é uma decisão do proprietário.
