# REM-004 — Importações: ponto de retoma

> **Atualização de 29/11, depois da sprint.** O texto abaixo é o registo do fecho da
> sprint. As importações **continuam por integrar**: #70, #71, #72, #79, #80, #81, #85
> e #88. O #85 contém o trabalho dos #70, #71, #72, #79 e #80, que não se integram em
> separado. Entretanto foram integrados PRs da outra sprint, incluindo o #69
> (DOM-012) e alterações a `transactions.service.ts`.
>
> **O #85 está bloqueado pelo TRC-013.** Numa árvore local que combinava as duas
> sprints (`c73ec76`, sem push; CI do GitHub não corrida nela), reproduziu-se na API:
> depois de um movimento manual, voltar a carregar o ficheiro importa a linha sem
> declaração e sem auditoria de duplicado. Com um pagamento de fatura manual anterior
> a recusa manteve-se. Nessa árvore passaram a integração (534/534) e os cenários de
> concorrência testados, incluindo o carregamento de benefícios com o #69. Isso não
> substitui a CI e a QA no SHA a integrar. Falta a decisão do proprietário sobre a
> correção; uma leitura de código sugere que é possível sem migration (não testado).

**Estado (29/11/2026):** os 36 defeitos têm código em PR; **2 são parciais**
(IMP-010 e TRC-008). **Nada integrado**, sem release nem deployment. Tudo está no
[relatório](relatorio.md); as decisões por delegação em [decisoes.md](decisoes.md).

**Topo da pilha:** `fix/rem-004-outcomes`, `1d7ad5b` (#85), CI verde sobre a
`main` `1c931e2`.

**Autorizações:** implementação, branches, push e PRs, só para esta sprint.
**Nunca** houve autorização de *merge*.

## Para o proprietário

1. **Risco de atualização** (relatório, risco 1): aceitar com nota de atualização e
   conferência manual, ou pedir outra solução.
2. **DE-10** (migration): sem ela não fecham o TRC-008 nem a memória das recusas
   (risco 3). A cadeia de restauro deve vir antes.
3. Rever as [decisões por delegação](decisoes.md).
4. Integração, pela ordem da tabela do relatório: #70, #71, #72, #79, #80 com
   #85, #81 e #88 (depois do #86, de outra sessão). **Não integrar o #80 sem o
   #85.** Antes de cada *merge*: juntar a `main`, CI verde e QA no SHA exato.

## Para a sessão seguinte

- Depois de cada *squash merge*, juntar a `main` à branch seguinte. Há colisões
  possíveis com os PRs da outra sessão em `transactions.service.ts` (aqui só
  `payCardStatementInTx`) e no ecrã de emparelhamento.
- Voltar a confirmar o comportamento do carregamento de benefícios se o DOM-012
  (#69, outra sessão) for integrado: **não testado em conjunto**.
- PR de fecho da onda: catálogo pelo gerador, `01-current-state.md` (a
  «confirmação atómica» deixa de ser verdade com o #80), `CHANGELOG.md` com a nota
  de atualização, aditamento ao ADR-0027 com a ordem de bloqueios da importação.
- Por fazer: reauditoria; auditoria incremental da onda; revisão do `a7cc305`;
  TST-006 (M43, recorrências); comparar com a base as 2 falhas da integração local.
- Backlog: F5 (custo da escolha de candidatos em casos improváveis); filtro de
  período no emparelhamento; ligação a pagamento a 3–5 dias no ecrã; outras
  codificações de um byte.

## Recursos

Ver a secção final do relatório.
