# Concorrência, atomicidade e idempotência

Testes obrigatórios: [Standard §3.3](../../../../docs/engineering/01-engineering-standard.md).
A suite verde antes da QA-001 testava **a mesma operação duas vezes**; o que falhava era
**uma operação contra a que a invalida**.

## Validar fora e escrever sem condição
QA-001: CON-001, CON-002, CON-003, CON-004, CON-006, CON-007, CON-009, CON-014, CON-015, IMP-009, CON-005.
- **Prevenir:** dentro da transação, bloquear, revalidar e escrever **com condição** (`where` com o estado esperado, ou restrição única); ordem única de bloqueios; `upsert` ou tratamento do conflito em vez de «procurar e inserir».
- **Detetar:** listar o que invalida cada operação (anular, desligar, editar, arquivar, pagar, descartar) e disparar os pares em paralelo, várias rondas, em PostgreSQL real; também dois caminhos diferentes que escrevem o mesmo (duas edições, dois ecrãs).
- **Rever:** `findFirst` + `if` + `update({ where: { id } })`; contagem antes do `FOR UPDATE`; ação que chama outro serviço com transação própria antes de mudar o estado.

## Cada pedido que cria tem um efeito, mesmo sem resposta
QA-001: CON-008, UI-003, CON-018.
O browser **reenviou sozinho** um `POST` quando a ligação caiu: um clique, dois registos.
- **Prevenir:** repetir um pedido de criação não pode duplicar (a [estratégia da API](../../../../docs/architecture/03-api-strategy.md) pede chave de idempotência em mutações repetíveis); a mesma chave com outro conteúdo é recusada; o ecrã diz «resultado incerto» e deixa confirmar. **Por decidir (DE-7):** o desenho da chave, antes de acrescentar rotas ou tabelas.
- **Detetar:** cortar a ligação **depois** de gravar; 504 em HTML; repetir em paralelo, após reinício e em dois separadores.
- **Rever:** rota de criação sem chave; botão que volta a ficar ativo sem saber o resultado. Vale para qualquer criação, não só dinheiro.

## Edições concorrentes e trabalho longo
QA-001: UI-018, PRF-003.
- **Prevenir:** versão do registo no formulário, recusando a gravação desatualizada; pouco trabalho dentro da transação (o prazo por omissão é 5 s).
- **Detetar:** editar em dois separadores; volume realista e pedidos em paralelo.
- **Rever:** formulário que reenvia todos os campos; ciclo com consultas por linha dentro de uma transação.
