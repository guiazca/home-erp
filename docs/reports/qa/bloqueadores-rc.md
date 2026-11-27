# Bloqueadores da Release Candidate

**Regista só o que o proprietário já decidiu; não é a lista completa de
bloqueios.** Os [critérios propostos](criterios-1.0.0-proposta.md), por aprovar,
exigem **zero P0 e zero P1** abertos.

## Já decididos pelo proprietário

| ID | Defeito | Decisão |
| --- | --- | --- |
| [CON-001](achados/concorrencia.md) | Decisão sobre dinheiro devolvido fica ativa sem dinheiro devolvido | **Bloqueador** (26/11/2026, 3.ª ronda) |
| [CON-008](achados/concorrencia.md) | Resposta HTTP perdida duplica o movimento | **Bloqueador** (idem) |
| [CON-015](achados/concorrencia.md) | A mesma despesa liquida duas cobranças, sem saída pela API | **Bloqueador** (idem) |

Os restantes P0 e P1 ainda **não** têm decisão individual. Estão no
[catálogo](catalogo-de-defeitos.md), já sem duplicações.

## Requisitos do proprietário para a futura fase de correções

Ainda **não autorizada**. Atenção especial a:

1. **Atomicidade das operações financeiras:** validar e escrever na mesma
   transação, com bloqueios por uma ordem única e escritas condicionais.
2. **Idempotência dos pedidos** que criam dinheiro ou obrigações.
3. **Recuperação segura quando a resposta HTTP se perde:** a pessoa e o cliente
   têm de conseguir saber se a operação foi gravada, e repetir o pedido não pode
   duplicar.

### Como se vai provar (proposta da auditoria, por aprovar)

- Um teste por cada par «operação contra o que a invalida», em várias rondas, e
  não só a mesma operação repetida.
- Em cada rota que cria dinheiro: o mesmo pedido, com a mesma chave, em
  sequência, em paralelo, depois de reiniciar a API e depois de a resposta se
  perder → **um** efeito e a mesma resposta; a mesma chave com outro conteúdo →
  recusa.
- No browser: ligação cortada depois da gravação (reenvio automático do Chrome) e
  erro que não seja Problem Details → um só movimento e uma mensagem que diga que
  o resultado era incerto.
- Invariantes verificados por instrumento independente depois de cada cenário,
  com `kill -9` e quedas da base.

Se uma correção exigir uma regra de negócio nova, regista-se a dúvida e espera-se
pelo proprietário (congelamento funcional).
