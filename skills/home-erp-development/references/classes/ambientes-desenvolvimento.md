# Gestão segura dos ambientes de desenvolvimento

O que se pode apagar e o que nunca se toca está no
[AGENTS.md](../../../../AGENTS.md) e no
[Standard §13](../../../../docs/engineering/01-engineering-standard.md). O como:
[procedimento seguro](../../../home-erp-testing/references/ambientes.md).

## «Pronto» tem de ser o pronto que se vai usar
QA-001: CON-017.
- **Prevenir:** esperar pela mesma via que o cliente usa (TCP, não o *socket*).
- **Detetar:** arrancar sobre um volume novo, várias vezes.
- **Rever:** *healthcheck* que responde antes de o serviço aceitar ligações.

## Aprendizagens da própria auditoria e remediação
Não são defeitos do produto: são falhas de quem trabalhou.
- **Isolamento:** nunca assumir que um parâmetro é respeitado; verificar o que cada guião faz na realidade (os de `deploy/` escolhem o projeto pela variável e não pelo `-p` dado ao Compose).
- **Alvo:** confirmar os recursos de destino **antes** de qualquer operação potencialmente destrutiva; na dúvida, parar.
- **Limpeza:** remover o que se criou, **com volumes**, e **verificar por listagem sem filtros**; uma declaração de limpeza sem verificação já foi falsa.
- **Disco e memória:** nada de escritas sem limite; vigiar o espaço.
- **Bloqueios:** uma restrição de ferramenta ou de segurança documenta-se; não se contorna, repete ou delega.
- **Git:** um clone parcial inventa divergências (`git fetch --unshallow`); nunca `reset --hard` nem `push --force` para as resolver. A `main` perde a validação se o CI de um *push* for cancelado pelo seguinte: confirmar o CI completo do estado final.
- **Relatos:** distinguir executado, lido, inferido e não verificado.
- **Regras e decisões:** confirmar a branch e a versão lidas e separar aprovado, proposto e pendente ([antes de começar](../antes-de-comecar.md)).
