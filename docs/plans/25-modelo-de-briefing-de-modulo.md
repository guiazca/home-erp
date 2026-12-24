# Modelo de briefing de aplicação

**Estado:** modelo, sem efeito no código. Serve para descrever uma aplicação nova antes de um
worker lhe pegar. Não substitui a decisão do proprietário nem o [ADR-0052](../decisions/ADR-0052-estrutura-multi-aplicacoes.md).

Quem quer uma aplicação preenche as secções abaixo numa cópia (`docs/plans/briefings/<chave>.md`).
Um briefing não é uma issue: não se abre issue nova sem ordem do proprietário.

---

## 1. Identificação

- **Nome:**
- **Chave** (minúsculas, hífenes; é o prefixo de rotas, esquema e pastas): `<chave>`
- **Quem pede:**
- **Quem trabalha nela (worker):**

## 2. Objetivo

Uma ou duas frases: que problema resolve, para quem, em que situação.

## 3. Fora de âmbito

O que esta aplicação não faz. Escrever isto é tão importante como o objetivo.

## 4. Limites e riscos

- Dados pessoais, financeiros ou médicos envolvidos? (se sim, descrever quais)
- Integrações com serviços externos? (cada uma exige aprovação do proprietário)
- Credenciais, tokens ou ligação a contas de terceiros? (ficam na plataforma, nunca nas tabelas da aplicação)
- Requisitos legais ou de termos de serviço a validar antes de código?

## 5. Dados

- Entidades principais e o que cada uma guarda.
- Relações com dados de outras aplicações (só por `index.ts`, nunca por tabela).
- Esquema PostgreSQL: `<chave>`. Todas as tabelas privadas têm `household_id`.

## 6. Ecrãs e rotas

- Ecrãs previstos (uma linha cada).
- Rotas previstas em `/api/v1/<chave>/...`.

## 7. Permissões

- Quem pode ver e quem pode alterar, por papel do agregado ([ADR-0035](../decisions/ADR-0035-papeis-do-agregado.md)).

## 8. Estado inicial

Como a aplicação começa para um agregado que a ativa pela primeira vez:

- Dados iniciais (nenhum, ou quais):
- Ativação: por instância, por agregado, ou ambas.
- O que acontece quando é desativada (os dados ficam; a rota fica recusada pelo servidor).

## 9. Critérios de aceitação

Lista verificável. Cada critério tem um teste previsto. Inclui pelo menos:

- [ ] Teste negativo de isolamento entre agregados para cada leitura de dados privados.
- [ ] Textos em `packages/i18n` (sem texto fixo no código).
- [ ] Sem dependências novas sem aprovação registada.

## 10. Passos

Ordem proposta, um PR por passo, de acordo com a secção 4 do [mapa de módulos](24-mapa-de-modulos-e-workers.md).

---

## Antes de avançar

1. O proprietário lê o briefing e responde a cada secção 4 (limites e riscos).
2. O proprietário autoriza por escrito o início (a regra é a mesma para qualquer aplicação).
3. O worker abre a issue a pedido do proprietário, com este briefing como corpo.
