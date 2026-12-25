# ADR-0035 — Papéis do agregado: remover ADMIN, OWNER único atribui papéis, backup só para OWNER com administrador da instância

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (18/12/2026) |
| **Data** | 2026-12-18 |
| **Gate** | 2 (autorização), extensão de ADR-0020 |
| **Aprovador** | Proprietário (18/12/2026) |
| **Substitui** | A parte de [ADR-0020](ADR-0020-access-control.md) que lista `ADMIN` como papel de acesso total e a regra de quem pode fazer backup |
| **Substituído por** | — |

## Contexto

[ADR-0020](ADR-0020-access-control.md) definiu dois níveis de acesso: acesso total
(`OWNER`, `ADMIN`, `MEMBER`) e só leitura (`VIEWER`). No código, `ADMIN` e `MEMBER`
têm exatamente o mesmo efeito: ambos escrevem. A única diferença está no backup
(`apps/api/src/platform/backup/backup.service.ts`), que exige `OWNER` ou `ADMIN` **e**
administrador da instância. Ou seja, `ADMIN` só existe para essa exceção, e nem
sequer dá poder sozinho.

Há ainda uma confusão de nomes. "Administrador da instância" (um sinal em
`instanceSettings.adminUserId`, usado para convites, registo, recuperação de
palavras-passe e backups) não é um papel do agregado. Pode coincidir com um
`OWNER`, mas é independente. O papel `ADMIN` do agregado partilha a palavra
«administrador» e induz em erro.

Hoje, quem altera papéis e acessos é o administrador da instância
(`members.service.ts`). Não há forma de o dono do agregado atribuir papéis sem ser
administrador da instância.

O que se sabe: não há diferença de permissões entre `ADMIN` e `MEMBER` fora do
backup. O que não se sabe: se o proprietário quer que o `OWNER` do agregado possa
atribuir papéis sem depender do administrador da instância (ver perguntas em
aberto).

## Decisão

1. **O papel `ADMIN` deixa de existir.** Os papéis válidos de um agregado são
   `OWNER`, `MEMBER` e `VIEWER`. Um valor desconhecido continua a ser só de leitura
   (ADR-0020, ponto 1).
2. **Há um único `OWNER` por agregado.** É o titular do agregado, que o criou. O
   `OWNER` pode atribuir `MEMBER` ou `VIEWER` a qualquer pessoa do seu agregado.
   `ASSIGNABLE_ROLES` passa a `['MEMBER', 'VIEWER']`.
3. **Não se atribui `OWNER` a outra pessoa.** Só há um `OWNER` por agregado (decisão do proprietário, 18/12/2026).
4. **Migração das linhas existentes:** cada linha de agregado com `role = 'ADMIN'`
   passa a `MEMBER`. Como `ADMIN` e `MEMBER` têm o mesmo acesso total, **nenhum
   utilizador perde ou ganha permissões de escrita**. A migração é uma nova
   migration; nenhuma migration já aplicada é alterada.
5. **Backup:** passa a exigir `OWNER` do agregado **e** administrador da instância.
   Deixa de existir a exceção `ADMIN` na constante `ADMIN_ROLES`.
6. **Quem altera papéis e acessos** mantém-se, nesta decisão, como está hoje
   (administrador da instância). A mudança para o `OWNER` do agregado só entra em
   vigor se o proprietário a aprovar (ver perguntas em aberto).

Quando esta decisão for aceite, a implementação mantém os níveis de ADR-0020
(acesso total ou só leitura) e a regra de leitura de papel em cada pedido.

## Alternativas consideradas

### Alternativa A — Manter `ADMIN` como papel de acesso total

Sem qualquer diferença de acesso face a `MEMBER`, exceto o backup, que já exige o
administrador da instância. Recusada: é um papel que não dá nada por si, e obriga
a explicar a diferença a cada pessoa, como aconteceu nesta conversa.

### Alternativa B — Tornar `ADMIN` o papel de backup e de atribuição de papéis

Daria a `ADMIN` um poder próprio. Recusada: duplica o papel `OWNER` e junta
autoridade sobre o agregado a uma segunda pessoa sem que isso tenha sido pedido.

### Alternativa C — Ligar o backup só ao administrador da instância, sem `OWNER`

Simplificaria a regra, mas o backup afeta a instância inteira e a regra atual já
exige o papel do agregado. Recusada: retira uma camada de cautela sem ganho claro.

## Consequências

### Positivas

- Um papel a menos para explicar. `OWNER`, `MEMBER` e `VIEWER` correspondem a
  três situações distintas: dono, acesso total, só leitura.
- A regra de backup fica explícita: dono do agregado e administrador da instância.
- A migração não altera permissões de ninguém.

### Negativas

- Há uma migration de dados em bases reais (linhas `ADMIN`). É reversível de forma
  manual (`MEMBER` → `ADMIN`), mas essa reversão não é automática. A migração
  exige confirmação explícita do proprietário no momento de a executar.
- A lista de papéis muda na API (enum `role` do OpenAPI e a resposta de membros).
  É uma alteração de contrato; fica coberta por esta decisão, mas tem de ser
  refletida no cliente gerado.
- `docs/operations/09-backup-e-restauracao.md` e `docs/operations/21-duvidas-em-aberto.md`
  descrevem `OWNER/ADMIN` e têm de ser atualizados na implementação, não nesta
  decisão.

### Riscos aceites

- Um agregado sem `OWNER` (por erro de migração ou de restauro) deixaria de poder
  atribuir papéis. Mitigação: a implementação verifica que cada agregado tem exatamente
  um `OWNER` antes da migração e falha se não tiver. Se o risco se materializar,
  o administrador da instância corrige a linha, com auditoria.
- `ADMIN` deixa de ser um valor aceite pela API. Clientes antigos que o enviem
  recebem erro de validação, não uma escalada silenciosa.

## Perguntas em aberto para o proprietário

1. O `OWNER` pode atribuir `OWNER` a outra pessoa (transferir a titularidade)?
   **Decidido pelo proprietário (18/12/2026): não. Só há um `OWNER` por agregado.**
   Uma transferência de titularidade, se alguma vez for necessária, terá processo próprio.
2. Quem altera papéis: o `OWNER` do agregado (como sugerido na conversa) ou
   continua a ser só o administrador da instância? Esta decisão **não** muda isso
   sem resposta.
3. Um administrador da instância com papel `VIEWER` continua a gerir acessos e
   convites da instância? Hoje a resposta é sim, por desenho; confirmar se é
   intencional.

## Quando reconsiderar

- Se aparecer um caso real em que duas pessoas precisem de atribuir papéis no
  mesmo agregado, sem serem administrador da instância.
- Se surgir a necessidade de um papel intermédio com permissões parciais de
  escrita (por exemplo, lançar movimentos sem gerir contratos). Isso seria uma
  decisão nova, não uma reintrodução de `ADMIN`.
