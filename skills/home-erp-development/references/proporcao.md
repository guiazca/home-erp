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

Dentro da tarefa atribuída ou do mandato vigente, decidir e seguir: desenho,
dependências necessárias, comportamento reversível, modelos, migrations novas,
endpoints, integrações, componentes e testes. Registar a hipótese relevante e
os riscos no PR; ADR é opcional e só para decisões duradouras.

## Perguntar

Só nas operações reservadas pelo AGENTS.md: dados reais, produção, custos,
credenciais ou contas privadas, operações destrutivas, redução de garantias de
segurança ou decisões materialmente sensíveis e difíceis de reverter. Uma
restrição de processo antiga não prevalece sobre uma tarefa atribuída.
Continuar o trabalho que não depende da resposta.

## Sem burocracia
- O PR é o registo do trabalho: não repetir o mesmo noutro documento.
- Não criar um processo, documento ou verificação sem um problema que já tenha
  acontecido ou um risco concreto.
- Em revisão, bloquear só o que causa dano ou viola uma regra; preferências são
  notas. Não pedir fora do âmbito: registar à parte.
- Uma regra ou referência que não apanhe nada e custe tempo **propõe-se retirar**.
