---
name: home-erp-security-audit
description: Usar quando se audita autenticação, autorização, isolamento entre households, segredos, logs ou erros do Home ERP, ou quando se verifica se um defeito de segurança está corrigido e coberto por teste.
---

# Auditar segurança no Home ERP

Fonte normativa: [invariantes de segurança](../../docs/constitution/03-security-invariants.md)
(I1 a I10) e [controlo de acesso](../../docs/decisions/ADR-0020-access-control.md).
Esta skill não cria regras. Se houver conflito, prevalece o documento normativo.

## Método

1. **Mapear o caminho do pedido.** Desde a rota, passando pelo guard, pelo caso de
   uso e pelo repositório, até à resposta. Registar cada ponto onde a identidade,
   o papel ou o `household_id` são lidos ou verificados.
2. **Procurar o que falta, não o que existe.** Para cada endpoint que lê ou altera
   dados privados, perguntar: o que impede um utilizador de outro household de o
   chamar com um identificador válido? A resposta tem de estar no servidor (I2),
   nunca só no frontend.
3. **Verificar os invariantes em ordem:**
   - I1: consultas sem filtro por `household_id`; contagens, listagens, exportações e
     relatórios incluídos.
   - I2: decisão de autorização fora do frontend; rotas sem guard.
   - I3: autenticação. Limites de tentativas, mensagens de erro que não revelam se
     a conta existe, sessão expirada ou revogada, CSRF em rotas com cookie.
   - I4: segredos versionados. Correr `scripts/secret-scan.sh` se existir.
   - I6: logs, auditoria e mensagens de erro sem palavras-passe, tokens, cookies,
     cartões, documentos ou resultados médicos. A auditoria regista os campos
     alterados, não os valores.
   - I7: respostas de erro em produção sem stack trace; formato Problem Details.
   - I10: uploads com nome físico que não deriva do nome enviado e tipo detetado pelo
     conteúdo.
4. **Confirmar com um teste.** Cada achado tem uma reprodução e um teste que falha
   antes da correção (regra de regressão do `AGENTS.md`). Para isolamento, o teste
   negativo usa dois households e exige recusa em todos os endpoints tocados.
5. **Classificar.** Crítico: permite ler, alterar ou apagar dados de outra pessoa,
   contornar o limite de login, ou derrubar o serviço sem autenticação. Alto: expõe
   dados sensíveis em log ou erro. Médio e baixo: defesa em profundidade.

## Saída

Usar a tabela abaixo. Só os achados com evidência entram. Sem evidência, a linha
diz «não verificado», nunca «seguro».

| Achado | Invariante | Caminho (ficheiro:linha) | Reprodução | Teste de regressão | Estado |
| --- | --- | --- | --- | --- | --- |

## Limites

- Não se testa contra produção nem contra dados reais. Só ambiente de
  desenvolvimento, com dados sintéticos (I5).
- Não se corrige em silêncio durante a auditoria: o achado vai para o relatório e a
  correção segue o fluxo normal de branch e PR.
- Se a correção exigir uma regra de negócio nova, a dúvida é registada e espera-se
  pelo proprietário ([congelamento funcional](../../docs/plans/14-congelamento-funcional-1.0.0.md)).
