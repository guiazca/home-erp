# 20. Preparação da internacionalização (i18next)

**Estado (20/12/2026):** ambiente preparado; nenhum catálogo, configuração de
i18n ou alteração de ecrã foi feito. Estratégia em
[ADR-0036](../decisions/ADR-0036-textos-e-codigos-de-erro.md) (proposto; aceitação
integral pelo proprietário pendente). Épico de execução: #247.

Este documento estuda como a migração vai ser organizada e deixa o ambiente pronto.
Não é uma decisão nova: a escolha de biblioteca já está no ADR-0036.

## 1. Estado atual (verificado)

| Item | Estado |
| --- | --- |
| Biblioteca | `i18next` 27.2.15 e `react-i18next` 18.0.4 instaladas em `apps/web` (dependências diretas, versões com `^`) |
| Licenças e motores | MIT nas duas; `engines` node >= 22, igual ao projeto; `react-i18next` pede React >= 18 (o projeto usa 19) e `i18next` >= 27.0.1 (cumprido) |
| Verificação | `pnpm --filter @home-erp/web typecheck` passa com as dependências instaladas |
| Catálogo | Não existe. Não há `packages/i18n` (o `pnpm-workspace.yaml` já inclui `packages/*`, mas a pasta não existe) |
| Código | Nenhuma inicialização do i18next, nenhuma chave, nenhum uso de `useTranslation` |
| Textos | Os textos continuam fixos no código; ADR-0036 estima cerca de 72 pontos com erros ou textos da API mostrados diretamente |

A pesquisa de issues confirma o épico #247 (aberto) e o #5 (biblioteca de componentes,
aberto), que o ADR-0036 pede para coordenar.

## 2. Qual é o «i18n Next»

Não existe Next.js neste projeto: o frontend é Vite + React. As opções a considerar
seriam:

- **i18next + react-i18next** (escolhida no ADR-0036): motor framework-agnostic, com
  interpolação, plurais e fallback; o mesmo motor serve o backend NestJS (ADR-0036,
  ponto 4).
- next-intl: só faz sentido com Next.js. Descartada.
- react-intl (FormatJS) e Lingui: válidas, mas recusadas no ADR-0036 (alternativa C).

Por isso são duas dependências: `i18next` (motor) e `react-i18next` (ligação ao React).

## 3. Organização proposta (a implementar depois)

Segue o ADR-0036. Nada disto existe ainda.

```text
packages/i18n/
  locales/pt-PT/
    common.json        # botões, estados vazios, datas e outros textos transversais
    errors.json        # códigos de erro estáveis (ex.: VALIDATION_LENGTH_MIN)
    transactions.json  # uma área por ficheiro, como no ADR
    ...
  src/                 # inicialização partilhada e tipos gerados
```

Regras (ADR-0036, pontos 1 e 2):

- Chaves estáveis em inglês, em notação pontuada dentro do namespace, por exemplo
  `transactions.form.amount.label`.
- Interpolação, plurais e fallback do i18next; nunca concatenar frases.
- Só pt-PT. Não criar catálogos vazios para outros idiomas.
- `i18next-cli` (MIT, 1.99.1) como ferramenta de desenvolvimento e CI para extração,
  deteção de textos fixos e geração de tipos. Ainda não instalado: a verificação de
  compatibilidade com o pnpm e o ESM entra no PR de implementação.
- Acessibilidade (`aria-label`, títulos) e chaves dinâmicas não são cobertas pela
  extração automática; exigem testes ou verificações próprias.

**Decisão a tomar na implementação:** a dependência fica em `apps/web` (instalada
agora) ou passa para `packages/i18n` quando o pacote for criado. O ADR-0036 aponta
para o pacote partilhado, por isso o mais provável é mover as dependências com a
criação do pacote.

## 4. Inventário de ecrãs

25 ficheiros de página em `apps/web/src/pages/`: 23 rotas da área autenticada, mais
ecrã de login e recuperação de palavra-passe. Não inclui os subcomponentes de cada
ecrã (importação, liquidação de faturas, cartões, etc.), que se contam dentro de cada
página.

| Página | Rota | Notas |
| --- | --- | --- |
| LoginPage | (fora da área autenticada) | Primeiro contacto do utilizador |
| ResetPasswordPage | (fora da área autenticada) | |
| DashboardPage | `/` | |
| InboxPage | `/atencao` | |
| TransactionsPage | `/transacoes` | |
| AccountsPage | `/contas` | |
| ReportPage | `/relatorio` | |
| AnnualReportPage | `/relatorio-anual` | |
| TransferPairingPage | `/conciliacao` | |
| RulesPage | `/regras` | |
| RatesPage | `/cambio` | |
| BudgetPage | `/orcamento` | |
| CardsPage | `/cartoes` | |
| BenefitCardsPage | `/beneficios` | |
| InvestmentsPage | `/investimentos` | |
| RecurringPage | `/recorrencias` | |
| FamilyPage | `/familia` | |
| CalendarPage | `/calendario` | |
| ProfilePage | `/perfil` | |
| UtilitiesPage | `/servicos` | |
| ContractsPage | `/contratos` | |
| DocumentInboxPage | `/documentos` | |
| ImportPage | `/importar` | A mais complexa; tem muitos subcomponentes |
| UsersSettingsPage | `/configuracoes/utilizadores` | |
| BackupPage | `/configuracoes/backup` | Visível só para o `OWNER` (ADR-0035) |

A ordem de migração **não está definida**; fica para o proprietário decidir, como
combinado.

## 5. Ordem de trabalho proposta

Respeita o ADR-0036, ponto 5 (PRs pequenos, por área, começando pela base).

**Fase 0. Aceitação.** O proprietário aceita o ADR-0036 na integra (está em
«Proposto»). Sem isto, não se abre o épico.

**Fase 1. Base (um PR).** Criar `packages/i18n` com o catálogo pt-PT vazio de
namespaces, a inicialização no `apps/web`, a verificação de chaves em falta e um teste
de configuração. Sem mudar nenhum ecrã.

**Fase 2. Contrato de erros (um PR, com aprovação própria).** A API passa a devolver
códigos estáveis com campo e parâmetros. Isto altera o contrato da API, por isso exige
aprovação explícita (AGENTS.md) e compatibilidade com a forma atual de `errors` por
campo (ADR-0036, ponto 3).

**Fase 3. Ecrãs, um a um.** Cada tela passa por estas etapas, por esta ordem, antes
de se passar à seguinte:

1. **Textos para o i18n.** Os textos visíveis da tela são extraídos para o catálogo
   pt-PT (ADR-0036), com chaves estáveis, e a tela passa a lê-los pelo i18next. Sem
   alteração visual nesta etapa.
2. **Visual com os componentes do Storybook.** A tela passa a usar os componentes da
   biblioteca (#5, ADR-0039) e o novo visual (ADR-0040 a ADR-0042 e plano 19).
3. **Testes Playwright da tela.** Percursos da tela a correr contra a aplicação, com
   dados sintéticos de desenvolvimento. Só depois da etapa 2 estar concluída.

Cada tela fecha-se com o seu PR (ou PRs pequenos), só depois de as três etapas estarem
concluídas. Ordem das telas: a definir pelo proprietário.

Pontos a resolver antes do primeiro ecrã:

- **Ambiente dos testes Playwright (decidido pelo proprietário).** Sem seed. Antes de
  cada bateria, a base de desenvolvimento é recriada vazia (`db:reset`). O primeiro
  utilizador é criado pelo próprio fluxo de registo da aplicação, que o torna
  administrador da instância. Cada teste cria os dados de que precisa, com valores
  sintéticos, e não depende de dados de outro teste. Os testes correm com
  `NODE_ENV` diferente de `production`, porque a proteção contra base perdida só atua
  em produção. Só se intercetam pedidos com Playwright para estados de erro difíceis de
  reproduzir (falha de rede, resposta sem JSON, 500). O helper atual (PR #358) só cobre
  componentes no Storybook.
- **Dois níveis de teste Playwright (proposta do proprietário).**
  - *Por tela:* um ficheiro por ecrã, com os percursos e estados desse ecrã. Corre
    com o trabalho da tela e cria os seus próprios dados.
  - *End-to-end:* poucos percursos que atravessam ecrãs (por exemplo: registo, conta,
    transação, relatório). Corre antes das releases ou quando o proprietário decidir.
  - Existe já `scripts/e2e/` com testes de browser sobre uma base vazia, com um driver
    próprio (`browser.mjs`), não Playwright. Decidido pelo proprietário: o conteúdo migra
    para Playwright e `scripts/e2e/` é eliminado depois de o Playwright estar pronto,
    não antes.
- **Validação em browser.** O ADR-0036 diz que a validação integrada em browser ocorre
  depois dos merges, e a memória do proprietário adia a verificação em browser para o
  fim. Confirmar se os testes Playwright de cada tela entram já no seu PR ou só no fim
  do épico.

## 6. Dependências e estado dos ADR visuais

- ADR-0040 (tokens de tema), ADR-0041 (identidade HG) e ADR-0042 (temas nomeados) são
  referenciados pelo plano 19 (o 0041 no estado de execução), mas **não aparecem na tabela
  `docs/decisions/README.md`**, que só lista até ao ADR-0038 (0035, 0036, 0037 e 0038
  aparecem; 0039 a 0042 não). Falta atualizar o índice antes de a migração visual
  depender deles.
- ADR-0039 (Storybook e acessibilidade) está instalado e ativo.

## 7. Perguntas para o proprietário

1. Aceita o ADR-0036 na íntegra, para desbloquear a Fase 1?
2. Ordem dos ecrãs: começar por qual? Sugestão: uma página pequena e de baixo risco
   (por exemplo `/perfil` ou `/configuracoes/utilizadores`) para validar o processo
   antes das páginas com muitos textos, como `/importar`.
3. Cada tela é um PR só com as três etapas, ou um PR por etapa?
4. Os testes Playwright de cada tela entram já no PR da tela, ou só no fim do épico?
5. Os ADR 0040 a 0042 estão aceites? Atualizo o índice se sim.

## 8. Fora do âmbito deste passo

- Nenhum catálogo, configuração de i18n ou alteração de ecrã.
- Nenhum `i18next-cli` instalado.
- Nenhuma alteração de contrato da API.
- Nenhum merge.
