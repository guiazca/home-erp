# Auditoria dos testes E2E do front-end (23/12/2026)

Escrito para: o proprietário e quem mantém a suite de ecrãs (`apps/web/e2e/screens`).

## Âmbito e método

- 27 ficheiros de ecrã, cobrindo as 25 rotas da aplicação. Cada um foi classificado
  pelo que faz de facto: ações do utilizador (preencher, clicar, escolher) contra
  verificações só de visibilidade, e uso de `page.route` (resposta simulada) e de
  `page.request` (chamada direta à API).
- Critério adotado: o estado inicial pode ser preparado pela API (seed), como já
  faziam os specs; a ação e a verificação do que se testa têm de ser pela interface.
  Um stub (`page.route`) só se justifica para forçar uma falha do servidor.
- Ambiente: base de desenvolvimento local (`localhost:5434`, `NODE_ENV=development`,
  contentor `home-erp-postgres`). O reset da base foi autorizado pelo proprietário
  para estes testes.

## Resultado da suite

| Momento | Passam | Saltados (`fixme`) | Falham | Saída |
| --- | --- | --- | --- | --- |
| Antes (com consentimento do Prisma) | 189 | 1 | 0 | 0 |
| Antes, sem consentimento | 0 | — | 26 | 1 (o guarda do Prisma recusa o reset) |
| Depois | 197 | 2 | 0 | 0 |

A suite completa correu em 6,5 min (`pnpm e2e`). Os 2 `fixme` são defeitos conhecidos,
descritos abaixo; não escondem nenhuma asserção que passe hoje.

## Alterações por ficheiro

| Ficheiro | Antes | Depois |
| --- | --- | --- |
| `reset-password.spec.ts` | 3 testes, todos com `page.route` e token falso | 2 testes de ponta a ponta: o administrador gera a ligação em Família, a pessoa define a palavra-passe numa sessão nova, a sessão anterior termina, a palavra-passe antiga é recusada e a ligação não se reutiliza. Sem stubs. |
| `documentos.spec.ts` | 4 testes com `page.route` sobre a caixa | 5 testes. O QR fiscal sintético entra pela API real; ver, importar como despesa (com a despesa a aparecer em Transações) e rejeitar são feitos no ecrã. Só o erro 500 usa stub. |
| `dashboard-filtros.spec.ts` (novo) | — | 5 testes: filtro de conta, de categoria, de mês (com «Mês em curso»), evolução dos saldos (gráfico acessível e tabela) e filtro de moeda. |
| `recorrencias.spec.ts` | 11 testes | +1: assinatura cancelada com data de fim, com a última cobrança e «Termina em». |
| `contratos.spec.ts` | 8 testes | +1 passa: histórico do fornecedor. +1 `fixme`: defeito de auditoria (ver abaixo). |
| `perfil.spec.ts` | 4 testes; só o erro de palavras-passe diferentes | +1: mudança de palavra-passe completa (atual errada recusada, outra sessão termina, terminar sessão, palavra-passe antiga recusada, nova aceite). |

### Lacunas de cobertura encontradas

Três funcionalidades acrescentadas recentemente não tinham nenhum teste de ponta a
ponta, porque os commits não tocaram em `e2e/`:

- Filtros e evolução de saldos do dashboard (#549, #551, #552): agora em `dashboard-filtros.spec.ts`.
- Data de fim de uma recorrência (#553): agora em `recorrencias.spec.ts`.
- Histórico de alterações de um fornecedor (#550): agora em `contratos.spec.ts`.

Também faltava o fluxo de sucesso de mudança de palavra-passe no perfil (só se testava
o erro de palavras-passe diferentes): agora está em `perfil.spec.ts`.

## Defeitos encontrados

1. **Auditoria de fornecedores regista campos que não mudaram** (API,
   `apps/api/src/providers/providers.service.ts`, método `update`). O `changedFields`
   é construído com os campos presentes no pedido (`v !== undefined`), não com os que
   mudaram de valor. Renomear um fornecedor regista «nome, tipo de serviço, país, notas».
   O teste correto está em `contratos.spec.ts` como `fixme`. **Não corrigido aqui**: é
   código da API e não do front-end.
2. **Confirmar compra acima do saldo não envia o pedido** (cartão alimentação). Já era
   um `fixme` em `beneficios.spec.ts`, com suspeita de `<form>` aninhado no diálogo de
   confirmação. **Não reverificado nesta sessão.**

## Fora de âmbito ou por decidir

- `backup.spec.ts`: o proprietário tem de decidir entre simular o sucesso e configurar
  um agente de backup de desenvolvimento. **Não alterado.**
- Stubs que restam: 47 ocorrências de `page.route` nos ficheiros. A maioria força
  falhas do servidor, o que é legítimo. **Não foram todos revistos um a um.** Um teste
  que antes testava a palavra-passe fraca recusada pelo servidor foi retirado do
  `reset-password`, porque era só um stub. Fica sem cobertura.
- Specs quase só de visibilidade, que não foram reescritos: `login.spec.ts` (4
  verificações), `relatorio-anual.spec.ts`, `configuracoes-utilizadores.spec.ts` e
  `dashboard.spec.ts` (um clique).
- Não verificado: que os testes novos **falham** quando o defeito é plantado. A regra
  do projeto pede esta prova para testes novos; não foi feita.
- Não verificado em browser visível. A verificação em Chrome fica para o fim, conforme
  a orientação do proprietário.
- Ficheiros fora deste trabalho: `apps/web/e2e/screens/atencao.spec copy.ts` (não
  rastreado, não tocado) e `apps/api/src/**/*.spec.ts` não rastreados (apareceram
  durante a sessão, não são meus, não entram no commit).
- Durante a suite, o servidor de desenvolvimento mostra avisos «pedido sem resposta:
  Failed to fetch». Os testes passam; não foram investigados.
