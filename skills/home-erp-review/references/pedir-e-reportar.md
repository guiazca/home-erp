# Pedir uma revisão ou QA, e reportar

## O pedido leva
1. Commit exato e base.
2. O requisito e onde está escrito.
3. O que tentar **desmentir**, sem as conclusões do autor.
4. Restrições: só leitura no repositório, sem push, comentários ou *merge*;
   ambientes com nomes e portas próprios; o que é intocável; o que fazer perante um
   bloqueio (documentar, não contornar).
5. O formato do relatório.

## O relatório é, por esta ordem
1. **Veredicto** sobre um commit: `APPROVE`, `APPROVE WITH NOTES` ou
   `REQUEST CHANGES`.
2. **Achados** do mais grave para o menos, cada um com: bloqueante ou não;
   ficheiro e linha; cenário concreto (entrada → resultado errado); correção
   sugerida; **reproduzido** ou deduzido por leitura.
3. **O que foi executado**, com resultados.
4. **O que não foi verificado.**
5. Limpeza verificada.

Um commit posterior invalida o veredicto para as linhas que mudou: pedir
confirmação. A independência é de contexto e instrumentos; entre agentes do mesmo
modelo não é de juízo, por isso P0 e P1 pedem também olhos humanos.
