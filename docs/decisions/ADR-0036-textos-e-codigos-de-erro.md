# ADR-0036 — Internacionalização dos textos do utilizador e códigos de erro

| Campo | Valor |
| --- | --- |
| **Estado** | Proposto |
| **Data** | 2026-12-18 |
| **Gate** | — (não está ligado a um Gate do roadmap) |
| **Aprovador** | Proprietário. Estratégia i18next aprovada em 18/12/2026; aceitação integral do ADR e contrato da API pendentes de revisão. |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

Os textos que o utilizador lê estão espalhados pelo código. Há três problemas
observados no repositório, a 18/12/2026:

- **Frontend.** Cerca de 72 pontos mostram erros ou textos da API diretamente em
  formulários e páginas. Não há um sítio único onde se veja ou revise o português.
- **API: mensagens por omissão.** Vários DTOs usam o `class-validator` sem mensagem
  própria. O utilizador recebe frases em inglês, como «newPassword must be longer…».
- **API: agrupamento por campo.** O filtro de erros adivinhava o campo a partir da
  primeira palavra da mensagem. Uma mensagem personalizada em português ficava
  associada a um campo com o nome de uma palavra comum. Foi corrigido ao nível do
  `ValidationPipe` (ver Decisão, ponto 3), em branch própria, sem PR ainda.

Restrições aplicáveis:

- O AGENTS.md exige aprovação para adicionar dependências estruturais, incluindo
  bibliotecas de estado e de interface.
- A aplicação é mantida por uma única pessoa. Qualquer camada nova tem de ser
  mantida durante anos.
- O português é a língua de origem. Outras línguas são evolução futura, mas o
  catálogo deve permitir acrescentá-las sem reescrever o código.

Em 18/12/2026, o proprietário decidiu dedicar um worker à internacionalização
do frontend e backend, começando pelo catálogo pt-PT e usando a infraestrutura
definitiva desde o início. A escolha de i18next e react-i18next foi autorizada
na mesma data. O épico de execução é o #247.

## Decisão

1. **Infraestrutura e catálogo partilhados.** Usar `i18next` como motor e
   `react-i18next` na aplicação React. Organizar o catálogo de origem em JSON
   num pacote partilhado do monorepo, `packages/i18n`, com recursos por área,
   por exemplo `locales/pt-PT/transactions.json` e `errors.json`.
   Manter chaves estáveis em inglês, em notação pontuada dentro de cada
   namespace. Usar interpolação, plurais e fallback do i18next; não concatenar
   frases nem criar um motor de tradução próprio. O único idioma nesta primeira
   entrega é pt-PT. Não adicionar catálogos vazios para idiomas futuros.
   A integração deve ser compatível com React, Vite, NestJS, TypeScript,
   pnpm e as configurações ESM/CommonJS existentes; validar versões, licenças,
   builds e lockfile no PR de implementação.

2. **Extração e verificação.** Usar `i18next-cli` como ferramenta de
   desenvolvimento e CI para apoiar extração, deteção de textos fixos e geração
   de tipos. Complementar a cobertura do backend, atributos de acessibilidade,
   chaves dinâmicas e outros casos não detetados automaticamente com testes ou
   verificações específicas. A regra aplica-se inicialmente a ficheiros novos
   ou alterados; manter exceções explícitas e pequenas. No encerramento do
   épico, verificar todo o âmbito FE/BE, não apenas os ficheiros alterados.
   O CI deve detetar chaves inexistentes, textos fixos não autorizados e,
   quando existirem outros idiomas, chaves e parâmetros em falta. Não
   sobrescrever traduções revistas durante a extração automática.

3. **Erros da API com campo e código.** A API devolve códigos estáveis,
   parâmetros seguros e, quando aplicável, o campo determinado estruturalmente
   pelo ValidationPipe. Exemplo: `VALIDATION_LENGTH_MIN` com `{ min: 12 }`.
   O frontend traduz os erros pelo catálogo; o MCP e integrações consomem
   códigos estáveis, sem interpretar frases. Não expor mensagens por omissão
   do class-validator, dados sensíveis ou detalhes internos. Preservar a
   compatibilidade dos clientes da v1.0.0, incluindo a forma atual de
   `errors` por campo e texto de fallback enquanto necessário; validar o
   contrato real, OpenAPI, clientes e testes antes de alterar formatos.
   Uma eventual remoção incompatível exige decisão própria. Separar textos
   apresentados ao utilizador de logs e códigos técnicos.

4. **Textos gerados no backend.** Quando o servidor é responsável pela
   apresentação (por exemplo documentos, notificações ou mensagens de
   fallback), usar o próprio i18next e o catálogo partilhado com idioma
   explícito por pedido ou destinatário; não alterar um idioma global
   partilhado entre pedidos concorrentes. Nesta fase usar pt-PT. Não adicionar
   uma segunda biblioteca como nestjs-i18n sem necessidade demonstrada.
   Usar Intl para datas, números e moedas, preservando a moeda e a precisão
   monetária originais e sem alterar regras de negócio, datas armazenadas ou
   dados introduzidos pelo utilizador. Não enviar textos ou dados para
   serviços externos de tradução.
   *Nota (21/12/2026, ADR-0048):* o idioma da instalação é um valor global
   partilhado, alterado só pelo administrador da instância. Este ponto continua a
   valer para qualquer escolha por pedido ou destinatário.

5. **Entrega incremental.** O worker dedicado ao #247 trabalha em pequenos PRs
   por área, começando pelo pacote partilhado, configuração do frontend,
   contratos de erro e verificações. Depois migra formulários, ecrãs,
   componentes e textos do backend até completar o catálogo pt-PT. Coordenar
   com a Component Library (#5) e outros PRs em curso para evitar duplicação.
   Cada PR inclui testes proporcionais ao âmbito; a validação integrada em
   browser ocorre depois dos merges, segundo a estratégia do proprietário.
   Novos idiomas, seleção de idioma no perfil e deteção automática ficam para
   evolução posterior, sem exigir reescrita dos consumidores das chaves.

## Alternativas consideradas

### Alternativa A — i18next desde o início (escolhida)

Motor comum para JavaScript/TypeScript, React e Node.js; catálogos JSON,
interpolação, plurais e fallback. Evita construir e migrar uma implementação
própria quando chegar o segundo idioma.

### Alternativa B — função local ou textos fixos

Menos dependências inicialmente, mas obriga a manter regras próprias ou a
reescrever consumidores posteriormente. Recusada.

### Alternativa C — FormatJS/React Intl ou Lingui

Alternativas válidas, com formatação ICU ou extração/compilação próprias.
Não escolhidas nesta fase: i18next oferece uma integração direta com a
estrutura JSON pretendida e pode ser reutilizado no backend sem segundo motor.

### Alternativa D — tradução de todos os erros pelo servidor

Recusada como contrato principal da API: clientes e MCP precisam de códigos
independentes da língua. Admitida para textos efetivamente apresentados pelo
servidor e fallback compatível, conforme os pontos 3 e 4.

## Consequências

### Positivas

- Catálogo único de referência, reutilizável por módulos, frontend e backend.
- Menos manutenção de infraestrutura própria e menos conflitos entre workers.
- Novos idiomas passam sobretudo por traduzir os JSON e validar plurais,
  parâmetros, formatação regional e apresentação.
- Erros da API deixam de depender da redação das mensagens.

### Negativas

- Novas dependências e verificações de CI a manter.
- Trabalho inicial de extração em cerca de 72 pontos de apresentação de erros
  identificados e dezenas de DTOs, além dos restantes textos a inventariar.
- Alterações no contrato de erros requerem atenção à compatibilidade e
  testes de regressão.
- Extração automática pode omitir textos ou gerar falsos positivos.

### Riscos aceites

- Durante a migração coexistem textos antigos e catálogo; o épico não pode
  ser encerrado enquanto permanecerem textos visíveis fora do catálogo sem
  exceção justificada.
- A tradução de outro idioma antes de concluir pt-PT pode exigir retrabalho.

## Quando reconsiderar

- Se a ferramenta deixar de ser compatível, mantida ou segura.
- Se as verificações de extração tiverem lacunas ou falsos positivos
  persistentes, ajustar as regras e complementar com testes.
- Se uma integração precisar de texto localizado além dos códigos, rever a
  apresentação e o fallback sem tornar o texto o identificador do erro.

## Addendum (21/12/2026): texto dos erros só no catálogo (opção B)

Estado implementado nesta branch, não uma decisão nova:

- Um erro de domínio lança só `{ messageCode, messageParams? }`. O texto português
  não aparece no código da API. Os textos que estavam duplicados (293, todos
  idênticos ao catálogo) foram removidos.
- O filtro de problemas (`apps/api/src/platform/http/problem-details.filter.ts`) preenche
  `detail` a partir do catálogo, com os `{{parâmetros}}` substituídos. Os clientes
  antigos continuam a receber `detail`.
- O catálogo chega à API de duas formas, sem nenhum pacote novo como dependência:
  - Build: `apps/api/scripts/copy-catalog.mjs` funde `packages/i18n/locales/pt-PT/errors*.json`
    em `dist/catalog/errors.json`. Um código definido duas vezes falha o build.
  - Imagem: `deploy/Dockerfile.api` copia `packages/i18n/locales` para a fase de build.
    A imagem de produção continua a levar só `apps/api/dist` e o `node_modules`.
  - Dev e testes: `error-catalog.ts` lê diretamente `packages/i18n/locales/pt-PT`
    quando ainda não existe `dist/catalog`. Se nenhum dos dois existir, a API não arranca.
- Não se importa `@home-erp/i18n` a partir da API. Essa importação falhava em runtime
  na imagem e no TypeScript, porque o pacote não entra na imagem.

Motivo da escolha: a API precisa do texto para preencher `detail`, mas o catálogo
não pode viajar com o código nem ser importado como pacote de runtime sem mudar a
imagem. A fusão no build é a alteração mínima e não adiciona dependências.
