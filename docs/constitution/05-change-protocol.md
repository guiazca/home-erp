# Protocolo de Mudança

**Estado:** aprovado no Gate 0

Define como uma alteração entra no projeto, desde a ideia até `main`.

---

## 1. Classificação da alteração

| Classe | Exemplos | Exige |
| --- | --- | --- |
| **Estrutural** | Framework, ORM, base de dados, autenticação, fronteiras de módulo, formato de contrato | ADR + decisão do proprietário |
| **Significativa** | Novo módulo, nova entidade, migration, novo endpoint público, dependência com lock-in | Pull request + registo no plano do Gate |
| **Rotina** | Correção de bug, refatoração interna, teste, documentação, ajuste de interface | Pull request |
| **Trivial** | Erro tipográfico, formatação | Commit direto na branch de trabalho |

Na dúvida entre duas classes, aplica-se a mais exigente.

## 2. Fluxo obrigatório

```
1. Confirmar que a alteração cabe no Gate aberto
2. Confirmar que não viola invariantes de segurança
3. Verificar ADRs existentes sobre o tema
4. Criar branch curta a partir de main
5. Implementar com testes
6. Correr lint, typecheck, testes e secret scan
7. Abrir pull request, mesmo trabalhando sozinho
8. Rever o próprio diff como se fosse de outra pessoa
9. Squash merge para main
10. Atualizar current-state e changelog quando o estado real mudar
```

O passo 7 não é burocracia. A pull request cria o momento em que o diff é lido
inteiro, fora do contexto de quem o escreveu, e é onde a maioria dos erros deste
projeto será apanhada.

## 3. Branches

- Principal: `main`, protegida.
- Trabalho: `feat/`, `fix/`, `docs/`, `chore/`, `refactor/`, `test/` seguidas de
  descrição curta em kebab-case.
- Branches curtas e integradas com frequência. Uma branch com semanas de vida é um
  problema, não um sinal de rigor.
- Proibido `push --force` para `main`.
- Proibido commit direto para `main`.

## 4. Commits

Conventional Commits, em inglês, no imperativo:

```
<tipo>(<âmbito>): <descrição>

<corpo opcional a explicar o porquê, não o quê>

<rodapé opcional: BREAKING CHANGE, refs>
```

Tipos: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `perf`, `build`, `ci`.
Âmbito: nome do módulo ou pacote.

A mensagem explica **porquê**. O diff já mostra o quê.

## 5. Quando é obrigatório um ADR

- Adoção ou substituição de tecnologia estrutural.
- Alteração de fronteiras entre módulos.
- Alteração do modelo de autenticação ou de autorização.
- Alteração do formato de contrato da API.
- Alteração de estratégia de dados: identificadores, precisão, imutabilidade,
  proveniência.
- Adoção de dependência com custo de remoção elevado.
- Rejeição consciente de uma alternativa que voltará a ser proposta.

Um ADR também se escreve para registar uma **rejeição**. Decisões rejeitadas com o
motivo evitam rediscutir o mesmo tema todos os meses.

## 6. Ciclo de vida de um ADR

`Proposto` → `Aceite` → (`Substituído por ADR-XXXX` | `Rejeitado` | `Descontinuado`)

Um ADR aceite **não é editado** para mudar a decisão. Cria-se um novo ADR que o
substitui, e o antigo passa a `Substituído`, com ligação para o novo. O histórico
de decisões é tão importante quanto a decisão atual.

## 7. Migrations

- Uma migration é sempre uma alteração significativa.
- Migrations aplicadas não são editadas. Corrige-se com uma nova migration.
- Alterações incompatíveis usam expand-and-contract: adicionar, migrar dados,
  passar a usar, só depois remover.
- Migrations destrutivas exigem backup validado imediatamente antes.
- Toda a migration é testada contra uma base na versão anterior, não apenas contra
  uma base vazia.

## 8. Dependências

Antes de adicionar uma dependência:

1. Resolve um problema atual e demonstrado?
2. Qual é o custo de a remover daqui a dois anos?
3. Está ativamente mantida?
4. Que superfície de ataque acrescenta?
5. Existe já no projeto algo que faça o mesmo?

Dependências estruturais exigem ADR. Dependências facilmente substituíveis entram
por decisão simples, mas continuam sujeitas à pergunta 5.

## 9. Rollback

Nenhuma alteração relevante é aplicada sem caminho de retorno conhecido **antes**
de ser aplicada.

- Código: reverter o commit de merge ou voltar à tag anterior.
- Migrations: preferir forward-fix; restore quando a reversão lógica não for
  segura.
- Módulos: ser desligável sem afetar os restantes.
- Releases: tag anterior utilizável.

## 10. O que exige decisão expressa do proprietário

- Aprovação de qualquer Gate.
- Alterações estruturais.
- Autorização para usar dados pessoais reais.
- Política de dados médicos.
- Destino dos backups e gestão da chave de cifra.
- Qualquer integração externa.
- Qualquer ligação a outros sistemas do proprietário.
- Publicação ou alteração de visibilidade do repositório.
