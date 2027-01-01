# ADR-0064 — Idioma por pessoa (proposta de substituição parcial da ADR-0048)

| Campo               | Valor                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Estado**          | Proposto                                                                                                                                         |
| **Data**            | 2027-01-01                                                                                                                                       |
| **Gate**            | — (fora de Gate; internacionalização, #449)                                                                                                      |
| **Aprovador**       | Proprietário. Pendente: escolha do âmbito (ponto 1 da Decisão) e aprovação do contrato de API (secção «Contrato de API»).                        |
| **Substitui**       | — (proposta de substituição parcial da ADR-0048, Alternativa A, e do ponto 2 e do ponto 5 da ADR-0048 na parte que limita o idioma à instalação) |
| **Substituído por** | —                                                                                                                                                |

## Contexto

A ADR-0048 (aceite em 21/12/2026) decidiu que o idioma é da instalação. Só o
administrador da instância o altera, e a preferência por pessoa (Alternativa A) foi
recusada. Na mesma altura ficou registado que o trabalho de idioma por pessoa seria
retomado depois do lançamento.

Em 01/01/2027 o proprietário pediu que esse trabalho comece. Este ADR existe porque
o que ele muda contradiz uma decisão aceite. O AGENTS.md exige que uma decisão
contrária seja proposta formalmente, e não implementada por baixo da anterior.

Estado atual, verificado no `origin/main`:

- O catálogo pt-PT é o único ativo na API (`supportedLocales()` em
  `apps/api/src/shared/error-catalog.ts`). `apps/api/scripts/copy-catalog.mjs` copia
  só os `errors*.json` de pt-PT para `dist`.
- en, es e pl existem em `packages/i18n` desde a PR #806 (mergeada a 30/12/2026),
  com paridade de chaves e placeholders verificada por teste. Estão inativos.
- O seletor de idioma do perfil está desativado desde a PR #808 (mergeada a
  30/12/2026), com a indicação de que o administrador da instalação decide.
- A web aplica o idioma da instalação (`GET /instance/public`) e limita
  `supportedLngs` a pt-PT.

Restrições que continuam válidas:

- **ADR-0036, ponto 4.** Textos gerados pelo servidor (documentos, notificações,
  mensagens de fallback) precisam de idioma explícito por pedido ou destinatário.
  Não se pode usar um idioma global partilhado entre pedidos concorrentes.
- **ADR-0048, Alternativa B.** O contexto por pedido (`AsyncLocalStorage`) foi
  recusado. Se os textos do servidor passarem a depender do destinatário, essa
  recusa tem de ser reavaliada aqui.
- **Mantido por uma pessoa.** Cada camada nova de idioma é manutenção durante anos.
- **Dados pessoais e familiares.** Nada disto pode ler dados de outro household sem
  filtro (AGENTS.md, «Nunca»).

Não se sabe ainda:

- Quantos textos do servidor são realmente vistos por mais de uma pessoa na mesma
  casa. Na medida em que são, o problema de ADR-0048 (dois idiomas na mesma casa)
  volta a existir.
- Se o administrador deve continuar a poder forçar um idioma para a instalação
  (por exemplo, para documentos oficiais) ou se a escolha passa a ser só pessoal.

## Decisão

**Decidido pelo proprietário (01/01/2027):** cada pessoa tem o seu idioma, na web e na API.
A instalação fica com um idioma de omissão para quem não escolheu (ADR-0048, ponto 2 e 5 na parte do valor).
Os pontos abaixo descrevem como se faz.

### Como se faz

- **Idioma da pessoa em cada pedido.** O guard de sessão lê `UserPreference.language` e
  define o idioma do pedido (`setRequestLocale`). O contexto vive em `AsyncLocalStorage`,
  um por pedido, para que pedidos concorrentes não partilhem o idioma. Isto substitui a
  recusa da Alternativa B da ADR-0048: é um contexto por pedido, não um valor global.
- **Erros só com código.** Um erro com `messageCode` chega sem `detail`. A web traduz pelo
  seu catálogo (`packages/i18n`), no idioma da pessoa. Contrato alterado: clientes que liam
  `detail` têm de usar `messageCode`.
- **Textos gravados ou construídos pela API** (notas, narrativas, limitações) seguem o idioma
  da pessoa que faz o pedido, mas continuam como texto. Passar a código é mudança de contrato
  e de dados gravados, e fica para decisão própria.
- **Trabalhos sem pedido** (jobs, arranque) usam o idioma da instalação, até haver destinatário.
- **Idiomas ativos:** pt-PT, en, es e pl. en, es e pl ainda não foram revistos por falantes nativos.

### Opções que se consideraram (histórico)

Propõe-se dividir o trabalho em duas fases, com aprovação própria para cada uma.
A fase 2 não começa sem decisão expressa do proprietário.

### Opções (histórico, decidido: Opção B)

- **Opção A — só interface (recomendada para começar).** Cada pessoa escolhe o seu
  idioma nas preferências. A web aplica-o no cliente (i18next e `format.ts`), sem
  alterar a API para textos gerados. A preferência fica em `UserPreference.language`,
  que já existe. Textos gravados e textos do servidor mantêm o idioma da instalação.
  Estimativa do próprio trabalho: 1 a 2 dias. Não há concorrência entre pedidos,
  porque o idioma vive no cliente.
- **Opção B — interface e textos do servidor por pedido.** Além da Opção A, a API
  recebe o idioma do destinatário em cada geração de texto (ponto 4 do ADR-0036).
  Obriga a rever a ADR-0048, Alternativa B, e a introduzir um contexto por pedido.
  Estimativa: cerca de 1 semana, com revisão da ADR-0048 e do ADR-0036.

### 2. Regras que valem nas duas opções

- O idioma de cada pessoa é guardado em `UserPreference.language`. Só aceita os
  idiomas com catálogo completo, definidos em `supportedLocales()`.
- O idioma da instalação continua a existir como valor de omissão para quem não
  escolheu. Não é removido.
- Textos já gravados (notas, títulos de alertas, motivos de anulação) não são
  reescritos, como já dizia a ADR-0048.
- Os catálogos en, es e pl ficam ativos só depois de revisão nativa das traduções.
  Os textos foram escritos por máquina e ainda não foram revistos.
- Antes de ativar um idioma na API: `copy-catalog.mjs` copia os `errors*.json` de
  esse idioma para `dist`, e os testes de paridade passam a correr também na CI.

### Decisões tomadas em 01/01/2027

1. Opção A ou Opção B (ponto 1).
2. O administrador continua a poder definir o idioma da instalação como omissão
   para quem não escolheu, ou essa omissão passa a ser fixa em pt-PT?
3. Em Opção B: os textos de notificações e documentos vão para o destinatário, ou
   seguem o idioma do administrador?

## Alternativas consideradas

### Alternativa 1: manter a ADR-0048 e não fazer nada até depois do lançamento

Não seguida: o proprietário pediu que o trabalho comece em 01/01/2027. A entrega
faseada da Decisão cumpre esse pedido sem reabrir a ADR-0048 de uma vez.

### Alternativa 2: idioma por pessoa com contexto por pedido em toda a API, de uma vez

Recusada para já: obriga a rever ADR-0048 e ADR-0036 ao mesmo tempo que se
implementa. O risco de regressão é alto e a revisão fica sem ponto de paragem.
A Opção B só deve avançar depois da Opção A estar em produção.

### Alternativa 3: tradução automática dos textos gravados

Fora de âmbito. Textos gravados continuam no idioma em que foram escritos.

## Contrato de API (aprovado em 01/01/2027)

Na Opção A, proposta:

- `PATCH /profile`: aceita `language` de idiomas em `supportedLocales()`.
  Sem alteração a `/people` nesta fase. A ADR-0048 deixou este contrato pendente
  de aprovação; esta proposta só o aplica se o proprietário o aprovar.
- `GET /profile` e `GET /me`: devolvem `language` pessoal e `installationLanguage`.

Na Opção B, acrescenta-se o idioma do destinatário nos endpoints que geram texto.
Não se define aqui; fica para a revisão desta ADR.

## Consequências

### Positivas

- O pedido de idioma por pessoa é atendido sem reabrir a formatação da instalação.
- A Opção A não muda o modelo de concorrência da API.

### Negativas

- Duas fontes de idioma na web (pessoal e da instalação) exigem testes de
  precedência.
- Utilizadores com preferência pessoal antiga (gravada antes da PR #808) voltam a
  ver o idioma pessoal aplicado. É uma mudança de comportamento que tem de ser
  comunicada.

## Quando reconsiderar

- A Opção A estiver em produção e houver pedido para textos do servidor por pessoa:
  avaliar a Opção B.
- Entrar um quarto idioma com catálogo completo: rever `supportedLocales()` e o
  processo de cópia para `dist`.
