# Protocolo de Mudança

**Estado:** normativo

Define como uma alteração entra no projeto, desde a ideia até `main`.

---

## 1. Classificação da alteração

| Classe | Exemplos | Exige |
| --- | --- | --- |
| **Estrutural** | Framework, ORM, base de dados, autenticação, fronteiras de módulo, formato de contrato | PR com justificação e revisão proporcionais; consultar o proprietário só nos casos reservados |
| **Significativa** | Novo módulo, nova entidade, migration, novo endpoint público, dependência com lock-in | Pull request |
| **Rotina** | Correção de bug, refatoração interna, teste, documentação, ajuste de interface | Pull request |
| **Trivial** | Erro tipográfico, formatação | Commit direto na branch de trabalho |

A classificação orienta a revisão e os testes, não cria autorizações adicionais. Uma tarefa atribuída inclui as decisões necessárias para a executar.

## 2. Fluxo obrigatório

```
1. Confirmar o âmbito da tarefa e as dependências técnicas; o roadmap é orientação
2. Confirmar que não viola invariantes de segurança
3. Consultar apenas decisões e documentação relevantes
4. Criar branch curta a partir de main
5. Implementar com testes
6. Correr as verificações aplicáveis ao diff, conforme risco e cobertura; secret scan
7. Abrir pull request, mesmo trabalhando sozinho
8. Rever o próprio diff como se fosse de outra pessoa
9. Squash merge para main com autorização vigente e CI verde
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

## 5. Registo de decisões arquiteturais

ADR é uma ferramenta de memória técnica, não um gate nem um pedido de autorização.
Usar um ADR curto apenas quando for útil para explicar uma decisão duradoura,
alternativas e consequências (por exemplo, uma mudança de base de dados ou de
arquitetura transversal). A descrição do PR ou a documentação existente é
suficiente nos restantes casos.

Não exigir ADR para funcionalidade, regra local de produto, correção, dependência
comum, endpoint, migration, tabela, testes, componente ou integração de um
fornecedor. Justificar riscos relevantes no PR e preservar decisões anteriores
que continuem válidas.

## 6. Ciclo de vida de um ADR

`Proposto` → `Aceite` → (`Substituído por ADR-XXXX` | `Rejeitado` | `Descontinuado`)

Preservar o histórico de um ADR aceite. Se uma decisão mudar, registar a substituição no PR, na documentação técnica ou num novo ADR, e ligar o registo anterior à decisão que o substitui. Não é necessário criar outro ADR apenas para formalizar a alteração.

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

A tarefa atribuída autoriza dependências necessárias. Justifica as de impacto elevado no PR; consulta o proprietário apenas se houver custo, compromisso externo ou substituição fundamental difícil de reverter.

## 9. Rollback

Nenhuma alteração relevante é aplicada sem caminho de retorno conhecido **antes**
de ser aplicada.

- Código: reverter o commit de merge ou voltar à tag anterior.
- Migrations: preferir forward-fix; restore quando a reversão lógica não for
  segura.
- Módulos: ser desligável sem afetar os restantes.
- Releases: tag anterior utilizável.

## 10. O que exige decisão expressa do proprietário

A lista de operações reservadas está no [AGENTS.md](../../AGENTS.md). Não repetir
nem ampliar essa lista em planos, skills ou ADRs.

Uma tarefa ou mandato vigente autoriza o desenvolvimento integral, incluindo
integrações e decisões reversíveis. Uma decisão importante em aberto impede
apenas a operação que depende dela. Não exige nova aprovação para continuar o
resto, criar um PR ou preparar uma proposta concreta de solução.
