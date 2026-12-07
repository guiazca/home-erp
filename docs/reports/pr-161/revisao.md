# Revisão independente do PR #161 (ligação de linha a movimento manual)

**Data:** 7 de dezembro de 2026 · **PR revisto:** #161 (commit `90af45b`, já na `main`) · **Issue:** #123 · **Decisão:** DE-11

**Âmbito:** validar a funcionalidade, sem redesenho nem alargamento. Sem merge, release nem deployment desta revisão.

## Veredicto

- **Defeito confirmado e corrigido** (PR #164, `fix/link-duplicate-check`): ligar uma linha já importada a outro movimento ignorava a regra de duplicados. Corrigido e pendente de integração.
- **Pendente de decisão do proprietário:** a alteração de 5/12/2026 à DE-11, registada só no PR #161. Ver secção «Decisões do proprietário».
- O resto dos pontos ficou no backlog, com razões indicadas abaixo.

## Ambiente e método

- Clone shallow de `guiazca/home-erp`. Base de teste: PostgreSQL 16 descartável em `127.0.0.1`, base `homeerp_pr161_it`, arrancado sem privilégios de root e parado no fim.
- Dados sintéticos. A base de desenvolvimento e o contentor `home-erp-postgres` não foram usados.
- Cenários reproduzidos com `apps/api/test/integration/…` (ficheiro de evidência em `evidencia/cenarios-sinteticos.itest.ts.txt`).

## Defeitos

### D1. Ligação sem regra de duplicados — gravidade alta, preexistente na API, exposto pelo PR

`linkRecord` verificava conta, montante, moeda, janela, household e movimento livre, mas não a regra de duplicados que a criação aplica.

| Cenário (sintético) | Antes da correção | Depois (PR #164) |
|---|---|---|
| S1: duas pré-visualizações da mesma linha; a primeira liga a M1 e a segunda a M2 | Ambas importadas: uma ocorrência bancária ligada a dois movimentos | A cópia é ignorada (`imported: 0`) |
| S6: o mesmo repetido pelo caminho de criação | Recusado como já importado (`skipped: 1`) | igual |
| S2: duas linhas iguais e um movimento | Segunda recusada | igual |
| S3, S4: confirmações concorrentes | Uma ligação só | igual |

- Saldo, número de movimentos, categoria e movimento original não mudam em nenhum caso.
- **Alcance pelo ecrã:** pelo código, a pré-visualização não calcula candidatos para linhas `EXACT`, por isso S1 com M2 não deverá surgir pelo ecrã. Não testei isto no ecrã. Alcança-se pela API com `linkToTransactionId`.

### D2. Mensagem desatualizada no ecrã — nit, corrigido

A frase «Este ecrã não a liga a um movimento já registado» aparece só em linhas «Talvez duplicado» sem candidato. Era verdadeira nesse ramo, mas enganava sobre o ecrã em geral. Substituída por «Nenhum movimento registado é sugerido para esta linha».

## Pontos verificados sem defeito

- **Integridade:** saldo, montante, moeda, categoria, movimento original, idempotência ao recarregar o extrato, atomicidade, auditoria, concorrência e isolamento entre households. Testes existentes e cenários S2 a S4 passam.
- **Asserções reforçadas:** o PR#164 acrescenta a verificação de postings, categoria e descrição após ligação, que faltava.
- **Testes do PR:** 7 de integração e 6 web passam. Demonstram os critérios de aceitação de ligação e de não criação. Não cobriam S1 nem as asserções de categoria, agora acrescentadas.

## Janelas temporais (item 2 da revisão)

| Janela | Onde | Efeito |
|---|---|---|
| ±2 dias | sugestão (`pickLinkCandidate`, por omissão) | o ecrã só oferece candidatos até 2 dias |
| ±3 dias | pesquisa de similares e «Talvez duplicado» | linhas a 3 dias ficam sinalizadas mas não ligáveis |
| ±5 dias | `linkRecord` (API) | a API aceita ligação até 5 dias, mesmo que o ecrã não a ofereça |

- Não há risco financeiro: a ligação exige ação explícita, e montante, conta e moeda iguais.
- **Não está documentado como intencional.** S5 confirmou o comportamento: a API aceita a 3 dias. Ver «Decisões do proprietário».

## Candidatos ambíguos (item 3)

- A API devolve um candidato por linha, escolhido por ordem de id entre empates. O ecrã avisa «ligue só se for este», mas mostra só esse.
- Não há ligação automática: testado. O risco é ligar ao movimento errado entre dois iguais, com categoria diferente, sem ver a alternativa.
- **Backlog:** mostrar todos os empates, ou não oferecer ligação quando há empate.

## Decisões do proprietário

Não tomei nenhuma destas decisões.

1. **DE-11 e a alteração de 5/12/2026.** A DE-11 foi ratificada a 1/12 como opção (b), com «não se implementa a ligação a movimentos manuais nesta fase». O PR #161 acrescenta uma alteração a 5/12 que autoriza a alternativa (a). Não encontrei esta autorização noutro registo do repositório. **Confirmar por escrito, ou reverter a funcionalidade.**
2. **Janelas ±2, ±3 e ±5.** Confirmar se são intencionais e, se forem, documentar como decisão.
3. **Candidatos ambíguos.** Confirmar se o comportamento atual basta para a 1.0.0.
4. **Integração.** O PR #161 já está na `main`. A AGENTS.md exige ordem expressa do proprietário para integrar um PR. Confirmar essa ordem para o #161.

## Backlog (não bloqueia a 1.0.0, salvo decisão em contrário)

- Mostrar todos os candidatos empatados, ou não oferecer ligação em empate (ver acima).
- Documentar as janelas ±2, ±3 e ±5 (depende do ponto 2 das decisões).
- Rótulo do bloco «movimento» na pré-visualização: mostra montante e moeda da linha, não do movimento. Iguais por construção, mas o rótulo pode enganar se a regra mudar.

## Antes da 1.0.0

1. Integrar o PR #164 (correção de D1), depois de confirmada a DE-11.
2. Confirmar o ponto 1 das decisões. Sem essa confirmação, reverter ou desativar a ligação.

## Testes executados

| Conjunto | Resultado |
|---|---|
| `import-manual-link.itest.ts` (PR #161) | 7/7 |
| Testes de integração de importação (16 ficheiros) | 89/89 no PR #161; 91/91 com PR #164 |
| Testes unitários da API | 703 passam, 2 `todo` (com PR #164) |
| Testes web de importação (`import-link-manual`, `import-declaration`) | 11/11 |
| `tsc --noEmit` (API e web) | sem erros |
| ESLint no ficheiro de serviço alterado | sem erros |

Não corri a suite completa, o e2e nem os testes de backup.
