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
| Depois | 214 | 0 | 0 | 0 |

A suite completa correu em 6,7 min (`pnpm e2e`). Não há `fixme`: o defeito de auditoria
de fornecedores foi corrigido (PR #559) e o teste correspondente ficou ativo.

## Alterações por ficheiro

| Ficheiro | Antes | Depois |
| --- | --- | --- |
| `reset-password.spec.ts` | 3 testes, todos com `page.route` e token falso | 2 testes de ponta a ponta: o administrador gera a ligação em Família, a pessoa define a palavra-passe numa sessão nova, a sessão anterior termina, a palavra-passe antiga é recusada e a ligação não se reutiliza. Sem stubs. |
| `documentos.spec.ts` | 4 testes com `page.route` sobre a caixa | 5 testes. O QR fiscal sintético entra pela API real; ver, importar como despesa (com a despesa a aparecer em Transações) e rejeitar são feitos no ecrã. Só o erro 500 usa stub. |
| `dashboard-filtros.spec.ts` (novo) | — | 6 testes: filtro de conta, de categoria, de mês (com «Mês em curso»), evolução dos saldos (gráfico acessível e tabela), evolução de seis meses por moeda e filtro de moeda. |
| `recorrencias.spec.ts` | 11 testes | +1: assinatura cancelada com data de fim, com a última cobrança e «Termina em». |
| `contratos.spec.ts` | 8 testes | +3 passam: histórico do fornecedor; renomear regista só o nome (falha com o defeito antigo, passa com a correção); editar tipo de serviço e país (o país fica em maiúsculas, verificado reabrindo a edição). |
| `perfil.spec.ts` | 4 testes; só o erro de palavras-passe diferentes | +1: mudança de palavra-passe completa (atual errada recusada, outra sessão termina, terminar sessão, palavra-passe antiga recusada, nova aceite). |
| `backup.spec.ts` | Stub de sucesso, sem o estado real | 4 testes sem stub de sucesso: estado «não configurado» real; administrador vs. visualizador (403 real); estado configurado simulado, sem clicar em «Backup agora» (aviso de backup só no mesmo servidor); falha 500. |
| `beneficios.spec.ts` | 1 `fixme` duplicado da confirmação acima do saldo | `fixme` duplicado removido (o teste de regressão #507 passa). +1: uma saída do banco com o mesmo valor é sugerida como origem de um carregamento, e confirmá-la fica registado. |
| `transactions.spec.ts` | — | +1: corrigir uma despesa (valor e categoria, com motivo), com a linha original desaparecida da lista. |
| `importar.spec.ts` | — | +1: importação de extrato OFX sintético, com categorias por linha e «Importadas: 2». |
| `relatorio-anual.spec.ts` | 4 testes | +1: o filtro de conta muda os totais do ano e envia a conta à API (também no link do CSV). |
| `calendario.spec.ts` | 7 testes | +1: a projeção dos 12 meses segue o filtro de conta. Só o estado vazio é verificado; não há compromisso recorrente semeado. |

### Lacunas de cobertura encontradas

Funcionalidades acrescentadas recentemente sem teste de ponta a ponta, porque os
commits não tocaram em `e2e/`, e agora cobertas:

- Filtros e evolução de saldos do dashboard (#549, #551, #552, #545): `dashboard-filtros.spec.ts`.
- Data de fim de uma recorrência (#553): `recorrencias.spec.ts`.
- Histórico e edição de tipo de serviço e país de um fornecedor (#550, #546): `contratos.spec.ts`.
- Correção de uma despesa do banco (#548): `transactions.spec.ts`.
- Origem sugerida para carregamentos de cartão alimentação: `beneficios.spec.ts`.
- Filtro de conta no relatório anual (#515, #519): `relatorio-anual.spec.ts`.
- Filtro de conta na projeção do calendário (#514, #512): `calendario.spec.ts`.
- Importação OFX (#500, #511): `importar.spec.ts`.

Também faltava o fluxo de sucesso de mudança de palavra-passe no perfil (só se testava
o erro de palavras-passe diferentes): agora está em `perfil.spec.ts`.

## Defeitos encontrados

1. **Auditoria de fornecedores regista campos que não mudaram** (API,
   `apps/api/src/providers/providers.service.ts`, método `update`). Renomear um
   fornecedor registava «nome, tipo de serviço, país, notas». **Corrigido** no PR #559
   (mergeado): só entram os campos cujo valor muda. Teste E2E ativo em
   `contratos.spec.ts`; falha com o defeito antigo, passa com a correção.
2. **Confirmar compra acima do saldo** (cartão alimentação). Havia um `fixme` duplicado
   em `beneficios.spec.ts`, com suspeita de `<form>` aninhado. O teste de regressão
   #507, que já existia e passa, cobre o caso; o `fixme` duplicado foi removido.
   A suspeita de `<form>` aninhado **não foi verificada**.

## Fora de âmbito ou por decidir

- Funcionalidades recentes com cobertura E2E nesta passagem: confirmação de importação em
  segundo plano (#525, com resposta simulada, ver abaixo), contexto de divergência e resposta
  a um grupo (#502), logótipo na entrada (#494), idioma da instalação (#449/#460), nome de
  conta em branco (#482, já coberto), taxa de transferência entre moedas (#517), texto
  decimal exato (#483), foco do teclado (#522/#524) e PDF de extrato com camada de texto (#511).
- Confirmação em segundo plano (#525): uma confirmação real demora mais de 20 s, que é o
  tempo que o servidor espera antes de responder com o estado. O teste simula o POST e o
  GET de estado, e verifica o que a página mostra («A importar… 1 de 2» e depois o resultado,
  sem repetir o envio). O protocolo do servidor fica coberto pelos testes de integração da API.
- Taxa de transferência entre moedas (#517): a interface só propõe pares cuja taxa implícita
  está dentro da tolerância. A recusa de um par fora da taxa só acontece por chamada direta à
  API e não é alcançável pelo ecrã; fica coberta pelos testes de integração, não por E2E.
- Idioma da instalação (#449/#460): o campo de criação só aparece numa instância vazia, por
  isso é verificado no primeiro teste de `login.spec.ts`. A alteração do idioma nos
  utilizadores não tem teste E2E.
- Backup: a configuração real de um agente de backup não existe no ambiente de
  desenvolvimento. O estado configurado é simulado por `page.route`, e o botão
  «Backup agora» não é clicado.
- Stubs que restam: 47 ocorrências de `page.route` nos ficheiros. A maioria força
  falhas do servidor, o que é legítimo. **Não foram todos revistos um a um.** Um teste
  que antes testava a palavra-passe fraca recusada pelo servidor foi retirado do
  `reset-password`, porque era só um stub. Fica sem cobertura.
- Specs quase só de visibilidade, que não foram reescritos: `login.spec.ts` (4
  verificações), `relatorio-anual.spec.ts`, `configuracoes-utilizadores.spec.ts` e
  `dashboard.spec.ts` (um clique).
- Não verificado: que os testes novos **falham** quando o defeito é plantado, exceto o de
  renomear fornecedor (ver abaixo). A regra do projeto pede esta prova para testes novos.
- Um teste novo de `contratos.spec.ts` (ao apagar a asserção da linha da lista) passou
  só depois de se retirar uma asserção errada: a linha da lista não mostra o tipo de
  serviço. A verificação é feita reabrindo a edição.
- O teste de renomear foi reavaliado após o merge do PR #559: a primeira versão
  procurava o texto inteiro da entrada, com data, e falhava por ser rígida demais.
  Passou a procurar «Dados alterados (nome)» na entrada.
- Não verificado em browser visível. A verificação em Chrome fica para o fim, conforme
  a orientação do proprietário.
- Ficheiros fora deste trabalho: `apps/web/e2e/screens/atencao.spec copy.ts` (não
  rastreado, não tocado) e `apps/api/src/**/*.spec.ts` não rastreados (apareceram
  durante a sessão, não são meus, não entram no commit).
- Durante a suite, o servidor de desenvolvimento mostra avisos «pedido sem resposta:
  Failed to fetch». Os testes passam; não foram investigados.
