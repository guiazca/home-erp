---
name: home-erp-review
description: Usar quando se revê um diff, uma branch ou um PR do Home ERP, se pede revisão ou QA independente, ou se decide se uma alteração está pronta para aprovação, em qualquer módulo.
---

# Rever no Home ERP

Quem revê, quando e com que efeito:
[Standard](../../docs/engineering/01-engineering-standard.md), secções 4 a 6.
**Revisão favorável não é aprovação, e nenhum agente integra.**

## Método

0. **[Antes de qualquer tarefa](../home-erp-development/references/antes-de-comecar.md):**
   rever contra as regras de `origin/main`, não contra as do *checkout*. Verificar
   se o diff regista como **aprovado** o que está proposto ou pendente.
1. Partir do **requisito e do diff**, não das conclusões do autor.
2. Abrir as classes que o diff toca (tabela na *skill*
   [`home-erp-development`](../home-erp-development/SKILL.md)) e procurar os
   sinais de **«Rever»**.

**Coverage assessment (novo para validação orientada à cobertura):**

Antes de aprovar, verificar (Standard, secção 3.0):
- Os critérios de aceitação estão descritos no PR ou ligados à issue?
- Cada critério tem cobertura atribuída: qual teste (unitário, componente,
  integração, E2E, etc.) o demonstra?
- Sem contradição: se um critério está marcado "não coberto", está ele
  listado como fora do âmbito com ligação a trabalho futuro, ou assume-se
  silenciosamente que está verificado noutro lugar?
- Sem redundância: adicionar um teste numa camada diferente é proposto sem
  evidência de que a cobertura atual é insuficiente?
- Justificação da ferramenta: se o PR inclui testes em browser, servidor ou
  manuais, endereçam eles lacunas de cobertura documentadas no PR, ou apenas
  «boas práticas»?

3. Quando há código (R1 a R3), passar estas quatro, **mesmo que o diff pareça não
   lhes tocar**; num ensaio (uma execução por condição), revisões sem este guia
   deixaram-nas escapar:
   - uma data vinda de fora entra por `new Date(...)` ou só por um validador
     permissivo?
   - uma rota que cria não tem chave de idempotência: o que faz a resposta
     perdida?
   - uma falha que **não** é do tipo de erro da API aparece no ecrã?
   - há dados ou pastas novas que o backup, as contagens e o ensaio não abrangem?
4. Perguntar: o defeito continua alcançável **por outro caminho**? O teste falha
   sem a correção? A correção parte outra coisa (um restauro que deixa de ser
   possível, um fluxo que passa a bloquear)? Que mudou fora do âmbito?
5. Reportar no formato de
   [pedir e reportar](references/pedir-e-reportar.md), com a
   [proporção](../home-erp-development/references/proporcao.md) devida: bloquear
   só o que causa dano ou viola uma regra.
