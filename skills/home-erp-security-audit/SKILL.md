---
name: home-erp-security-audit
description: Usar quando se audita autenticação, autorização, isolamento entre households, segredos, logs ou erros do Home ERP, ou quando se verifica se um defeito de segurança está corrigido e coberto por teste.
---

# Auditar segurança no Home ERP

Fontes normativas: [invariantes de segurança](../../docs/constitution/03-security-invariants.md)
(I1 a I10), [controlo de acesso](../../docs/decisions/ADR-0020-access-control.md) e
[Standard §3.4](../../docs/engineering/01-engineering-standard.md). Esta skill não
cria regras; em caso de conflito prevalece o documento normativo.

Achados já conhecidos, com o caminho de prevenção e deteção de cada um, estão em
[segurança e permissões](../home-erp-development/references/classes/seguranca-permissoes.md).
**Ler antes de auditar** e não redescobrir o que já está catalogado.

## Antes de tocar em qualquer coisa

- Só ambiente de desenvolvimento, com dados sintéticos (I5). Nunca produção, nunca
  o servidor do OnPromise.
- **Um controlo de segurança que pare a procura de variantes não é testado de novo,
  reformulado nem delegado.** Vale para o limite de login e para o proxy: a
  reprodução é uma única tentativa documentada, não uma busca de variantes.
- Um achado que derruba o serviço ou repõe um controlo (SEC-001 e semelhantes) só se
  reproduz num ambiente descartável confirmado, e o resultado vai para o relatório
  antes de qualquer correção.

## Método

1. **Mapear o caminho do pedido.** Desde a rota, passando pelo guard, pelo caso de
   uso e pelo repositório, até à resposta. Registar onde a identidade, o papel e o
   `household_id` são lidos ou verificados.
2. **Procurar o que falta.** Para cada endpoint que lê ou altera dados privados:
   o que impede um utilizador de outro household de o chamar com um identificador
   válido? A resposta tem de estar no servidor (I2), nunca só no ecrã.
3. **Verificar os invariantes:**
   - I1: consultas sem filtro por `household_id`; contagens, listagens, exportações e
     relatórios incluídos.
   - I2: decisão de autorização fora do frontend; rotas sem guard.
   - I3: limites de tentativas, mensagens que não revelam se a conta existe, sessão
     expirada ou revogada, CSRF em rotas com cookie.
   - I4: segredos versionados (`pnpm secret-scan`).
   - I6: logs, auditoria e erros sem palavras-passe, tokens, cookies, cartões,
     documentos ou resultados médicos. A auditoria regista os campos, não os valores.
   - I7: erros em produção sem stack trace.
   - I10: nome físico de upload que não deriva do nome enviado; tipo detetado pelo
     conteúdo.
4. **Confirmar com um teste.** Cada achado tem reprodução e um teste de regressão
   que falha antes da correção. Para isolamento, o teste usa dois households e exige
   recusa em cada endpoint tocado. Se o achado já existe no catálogo, a entrada
   atualiza-se, não se duplica.
5. **Classificar.** Crítico: permite ler, alterar ou apagar dados de outra pessoa,
   contornar um controlo de acesso, ou derrubar o serviço sem autenticação. Alto:
   expõe dados sensíveis em log ou erro. Médio e baixo: defesa em profundidade.

## Saída

Só achados com evidência. Sem evidência, a linha diz «não verificado», nunca «seguro».

| Achado | Invariante | Caminho (ficheiro:linha) | Reprodução | Teste de regressão | Estado |
| --- | --- | --- | --- | --- | --- |

## Limites

- Não se corrige em silêncio durante a auditoria. O achado vai para o relatório e a
  correção segue o fluxo normal de branch e PR, sem integração sem ordem do
  proprietário.
- Se a correção exigir uma regra de negócio nova, a dúvida fica registada e espera-se
  pelo proprietário ([congelamento funcional](../../docs/plans/14-congelamento-funcional-1.0.0.md)).

## Antes de começar

0. **[Antes de qualquer tarefa](../home-erp-development/references/antes-de-comecar.md).**

A [proporção](../home-erp-development/references/proporcao.md) devida decide quanto desta skill aplicar.
