# ADR-0048 — Idioma da instalação

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-12-21 |
| **Gate** | — (fora de Gate; execução da internacionalização, issue #449) |
| **Aprovador** | Proprietário. Decisões sobre o idioma registadas na issue #449 (21/12/2026). A aprovação do contrato de API novo está pendente de revisão na PR. |
| **Substitui** | — |
| **Substituído por** | Em parte, [ADR-0064](ADR-0064-idioma-por-pessoa.md) (01/01/2027): cada pessoa escolhe o seu idioma; o da instalação fica como omissão |

## Contexto

O catálogo de textos é pt-PT, o único com cobertura completa (ADR-0036). Até aqui
não havia escolha de idioma, e a formatação de datas, montantes e percentagens
estava espalhada por três sítios que não se contradiziam só por acaso:

- `Household.locale`, com omissão `pt-PT`. Os ecrãs de formatação lêem-no em
  `me.household.locale`. Nenhum endpoint o escreve: é um valor fixo.
- `UserPreference.language`, por pessoa, com pt-BR e en-GB no seletor do perfil. Não
  há catálogo para esses idiomas.
- Os textos de arranque (`loadConfig`) são lidos antes da base de dados, por isso
  não podem depender de nada gravado.

O proprietário decidiu (issue #449, 21/12/2026):

- O idioma é da **instalação**, não da pessoa. Não há preferência por utilizador.
- O administrador da instância escolhe o idioma no primeiro acesso, no cadastro
  inicial. Não é um cadastro aberto.
- Pode trocá-lo depois, nas configurações. A troca aplica-se aos pedidos seguintes.
  Os textos já gravados (notas, títulos de alertas, motivos de anulação) não mudam,
  e a troca tem de dizer isso.
- Os textos de arranque usam uma variável de ambiente; mudá-la exige reinício.
- Os membros da família veem o idioma escolhido pelo administrador.
- Enquanto só houver pt-PT, o seletor mostra só pt-PT.

## Decisão

1. **Guardar na base de dados.** `instance_settings.language` (`VARCHAR(10)`, omissão
   `pt-PT`, migration `20261221120000_instance_language`). É a definição da instância,
   ao lado de `registrationOpen` e `adminUserId`.
2. **Quem decide.** Só o administrador da instância altera o idioma
   (`PATCH /instance/language`), com autorização no servidor. No primeiro cadastro
   (sem utilizadores) pode indicá-lo; um cadastro posterior que o indique é recusado.
3. **Um valor por processo, não por pedido.** A API lê o idioma no arranque
   (`InstanceService.onModuleInit`) e atualiza-o depois de gravar uma troca ou um
   primeiro cadastro. Não há `AsyncLocalStorage` nem contexto por pedido. Um texto
   construído depois da troca usa o novo idioma; um texto já gravado não é reescrito.
4. **Textos de arranque.** `APP_LOCALE` (omissão `pt-PT`) é o idioma dos erros de
   `loadConfig`, lidos antes da base de dados. Um valor sem catálogo falha o
   arranque. Não altera o idioma da instalação, que vive na base de dados.
5. **Idiomas possíveis.** São os que têm catálogo completo, definidos num único sítio
   (`supportedLocales()` em `apps/api/src/shared/error-catalog.ts`). Hoje só `pt-PT`.
   O seletor da instalação e o do perfil só os mostram. pt-BR e en-GB saem do perfil.
6. **Formatação.** `me.household.locale` e `dashboard.locale` passam a devolver o
   idioma da instalação, e o web usa-o em `format.ts`, sem texto fixo novo. A coluna
   `Household.locale` deixa de ser lida; a remoção fica para uma migration própria.
7. **Web.** Lê `GET /instance/public` uma vez, antes de desenhar, e aplica o idioma
   (i18next e formatação). O ecrã de entrada mostra a escolha só no primeiro acesso.

### Contrato de API (alterado; a aprovação do proprietário é pedida na PR)

- `GET /instance/public`: acrescenta `firstAccess`, `language` e `supportedLanguages`.
- `GET /instance`: acrescenta `language` e `supportedLanguages`.
- `PATCH /instance/language` (novo): `{ language }`, só o administrador da instância.
- `POST /auth/register`: acrescenta `language` opcional, aceite só no primeiro acesso.
- `PATCH /profile` e `/people`: `language` só aceita idiomas suportados (hoje `pt-PT`).

## Alternativas consideradas

### Alternativa A: idioma por pessoa, no perfil

Recusada pelo proprietário: o idioma é da instalação. Manter a preferência por
pessoa obrigaria a dois valores a decidir que língua se vê na mesma casa.

### Alternativa B: contexto por pedido (AsyncLocalStorage)

Recusada: a escolha é única por instalação e a issue pede explicitamente que não
haja contexto por pedido. Um valor de processo é mais simples de manter por uma
pessoa.

### Alternativa C: reutilizar `Household.locale`

Recusada: é uma definição por agregado, e nunca foi escrita. Reutilizá-la deixaria
dois valores a dizer a mesma coisa, um deles morto.

### Alternativa D: só variável de ambiente

Recusada: o proprietário quer trocar pela aplicação, sem reiniciar. A variável fica
só para os textos de arranque, que não podem ler a base de dados.

## Consequências

### Positivas

- Uma única fonte para a formatação de toda a família.
- O seletor não mostra idiomas sem catálogo.
- Trocar o idioma não exige reinício nem migração de textos.

### Negativas

- O idioma é estado de processo: uma troca afeta todos os pedidos a partir desse
  momento. Com um único processo da API isto é correto; com vários, cada um só vê a
  troca quando for reiniciado.
- Há dois idiomas de arranque em jogo: `APP_LOCALE` para os erros de arranque, e o
  da base de dados para tudo o resto. É fácil confundi-los; ficam documentados em
  `current-state` e na configuração.
- `Household.locale` fica sem leitura. É uma coluna morta até uma migration própria.
- Um segundo idioma exige também cópia do catálogo para o `dist` (hoje só pt-PT é
  copiado por `apps/api/scripts/copy-catalog.mjs`).

### Riscos aceites

- **Relação com o ADR-0036, ponto 4.** O ponto 4 recusa um «idioma global partilhado
  entre pedidos concorrentes» para textos gerados pelo servidor. Este ADR aceita um
  valor global, mas só para a instalação, só o administrador o altera, e não gera
  textos novos para destinatários. O ponto 4 continua a valer para qualquer escolha
  por pedido ou destinatário. Se o proprietário não aceitar esta leitura, o ADR tem
  de ser revisto antes do merge.
- Textos gravados ficam no idioma em que foram escritos. A tela de troca avisa isso.

## Quando reconsiderar

- Entra um segundo idioma com catálogo completo: confirmar o build (`dist`), a
  formatação e a lista de idiomas, e decidir se a coluna de `Household.locale` sai.
- A API passa a correr em mais de um processo: a troca tem de ser lida na base de
  dados por pedido, ou por um sinal entre processos.
- Aparecem documentos, notificações ou exportações gerados para destinatários com
  idiomas diferentes: volta a valer o ponto 4 do ADR-0036, por pedido ou destinatário.
