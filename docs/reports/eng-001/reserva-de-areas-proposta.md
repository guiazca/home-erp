# D16 — Proposta de reserva de áreas

**Estado:** **por aprovar. Não aplicada:** a reserva QA-001 no
[registo diário](../../operations/03-registo-diario.md) continua em vigor, e com
ela a rotina não altera código.

## Problema

A reserva atual fecha `apps/`, `scripts/`, `deploy/`, `.github/`, dependências e
migrations. Protege as correções críticas, mas deixa a rotina sem quase nada para
fazer. Retirá-la inteira daria à rotina os ficheiros onde as frentes vão trabalhar.

## Alternativas

| Opção | Como funciona | A favor | Contra |
| --- | --- | --- | --- |
| A. Manter | Tudo reservado | Nenhum risco novo | A rotina quase não corrige |
| B. Lista de bloqueio mais curta | Reservam-se as áreas excluídas; o resto fica livre | Mais trabalho possível | O que se esquecer de listar fica aberto; a lista envelhece a cada onda |
| **C. Lista de permissão (recomendada)** | **Tudo reservado**, exceto os ficheiros dos defeitos da [lista de elegíveis](../../plans/15-plano-de-remediacao-1.0.0.md#rotina) | Falha fechada; não colide por construção; revê-se num só sítio | A lista tem de ser atualizada no fecho de cada onda |

## Proposta (C)

1. A rotina só toca nos **ficheiros indicados para o identificador escolhido**, mais
   um ficheiro de teste novo ao lado.
2. Os identificadores da lista saem das frentes enquanto lá estiverem.
3. Uma frente que precise de um desses ficheiros **retira primeiro a linha da
   lista**, no seu primeiro PR. Se já houver um PR da rotina aberto no ficheiro,
   decide-se esse antes.
4. `styles.css` é partilhado por UI-012, UI-016 e UI-024: **um PR da rotina de cada
   vez** nesse ficheiro.
5. **Sempre fechado**, mesmo que um dia entre na lista por engano: livro,
   `transactions`, `imports`, `recurring`, `contracts`, `cards`, `bills`,
   `budgets`, `reports`, `auth`, `people`, `backup`, `maintenance`,
   `apps/backup-agent/`, `deploy/`, `scripts/`, `.github/`, `schema.prisma`,
   migrations, `package.json`, `pnpm-lock.yaml`, `apps/web/src/lib/api.ts`,
   `TransactionsPage.tsx`, `ImportPage.tsx`, `docs/constitution/`,
   `docs/decisions/`, `docs/reports/`, `AGENTS.md`.
6. As branches `docs/qa-001-deep-audit` e `fix/sec-001-throttle-persistence` não
   se alteram, integram nem apagam.

## Texto a pôr no registo diário, se aprovares

Substitui as secções «Sessão interativa em curso — QA-001» e «P0 e coordenação com
sessões interativas». O parágrafo sobre o P0 de login em produção mantém-se.

```markdown
## Áreas reservadas (ENG-001)

**Tudo está reservado** para as frentes de remediação, exceto o que a
[lista de elegíveis](../plans/15-plano-de-remediacao-1.0.0.md#rotina) permite:
a rotina diária só altera os ficheiros da linha do identificador que escolher e,
se precisar, um ficheiro de teste novo ao lado. Não altera `AGENTS.md`,
`docs/constitution/`, `docs/decisions/` nem `docs/reports/`. Não altera, integra
nem apaga `docs/qa-001-deep-audit` nem `fix/sec-001-throttle-persistence`.
A reserva muda só por PR aprovado.
```

O *prompt* da rotina já manda respeitar as reservas e escolher só da lista: **não
precisa de mudar**.

## Condições para aplicar

- [#37](https://github.com/guiazca/home-erp/pull/37) e o PR da ENG-001
  integrados (a lista tem de estar na `main`);
- o registo da primeira execução da rotina nova lido, sem desvios;
- um PR só de documentação com o texto acima, aprovado por ti.

## Risco que fica

A reserva é uma regra escrita, **não um bloqueio**. Quem a faz cumprir é a revisão
do diff de cada PR: se um PR da rotina tocar em ficheiros fora da linha, rejeita-se.
Uma verificação automática no CI dos PR `*/rot-*` seria possível (funcionalidade de
CI, a decidir com o pacote R1.9).
