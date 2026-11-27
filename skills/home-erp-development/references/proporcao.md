# Proporção e autonomia

Estas *skills* orientam; **não são uma lista a cumprir por inteiro**. Se um passo
não reduzir um risco real desta alteração, não se faz.

## Rigor conforme o risco
A classe (R0 a R3) e o que cada uma exige estão no
[Standard, secções 1 e 14](../../../docs/engineering/01-engineering-standard.md).
Na prática, nestas *skills*:
- **R0 e R1:** abrir só a referência que se aplique, se alguma; sem as perguntas de
  pronto que não façam sentido; sem plano, ADR, ponto de retoma ou revisor extra.
- **R2 e R3:** as referências do que a alteração toca e o que o Standard exige.
- Se uma alteração simples revelar risco maior, **sobe de classe**.

## Decidir sem perguntar
Decide-se e segue-se, **anotando no PR** o que foi decidido, quando **tudo** isto é
verdade: é uma escolha técnica (nome, estrutura, forma de testar, mensagem de
erro, refatoração local necessária), é fácil de reverter, cabe na autorização em
vigor e não muda uma regra de negócio, o âmbito, os dados nem a segurança.
**Corrigir um defeito para cumprir uma regra já escrita não é uma decisão nova**,
mesmo que mude o que a pessoa vê.

## Perguntar
Quando se aplica o que o [AGENTS.md](../../../AGENTS.md) reserva ao proprietário,
quando há regra de negócio ou comportamento **novo**, uma decisão identificada como
pendente, algo difícil de reverter, ou dúvida sobre o alvo de uma operação. Ao
perguntar, dizer a opção recomendada e **continuar o que não depende da resposta**.

## Sem burocracia
- O PR é o registo do trabalho: não repetir o mesmo noutro documento.
- Não criar um processo, documento ou verificação sem um problema que já tenha
  acontecido ou um risco concreto.
- Em revisão, bloquear só o que causa dano ou viola uma regra; preferências são
  notas. Não pedir fora do âmbito: registar à parte.
- Uma regra ou referência que não apanhe nada e custe tempo **propõe-se retirar**.
