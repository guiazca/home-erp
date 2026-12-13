# Segurança e permissões

Regras: [invariantes](../../../../docs/constitution/03-security-invariants.md) e
[Standard §3.4](../../../../docs/engineering/01-engineering-standard.md). Aqui está
o que já falhou apesar delas.

## Um pedido não autenticado não pode derrubar o serviço nem repor proteções
QA-001: SEC-001, SEC-002.
- **Prevenir:** manter atualizado o que lê pedidos antes da autenticação; recusar no proxy o que o cliente nunca envia. Relacionado, mas diferente (SEC-002, exige sessão com escrita e não derruba o serviço): texto livre com NUL ou Unicode inválido dá 400, não 500.
- **Detetar:** corpos comprimidos, truncados e com bytes a mais, sem sessão, confirmando que o processo não reinicia; byte NUL em campos de texto autenticados.
- **Rever:** um contador de proteção guardado só em memória perde-se com um reinício. Os limites de login são persistidos desde a PR #94 (ADR-0025, ainda proposto); um contador novo tem de sobreviver a um reinício, ou documentar porque não. Dependência nova no caminho antes da sessão.

## Um limite de tentativas contorna-se pela forma do pedido
QA-001: BKP-005.
- **Prevenir:** decidir o limite onde o pedido já está normalizado (na aplicação), não só por correspondência de caminho no proxy.
- **Detetar:** pedidos em simultâneo e as variantes **já documentadas** do caminho, contra o proxy real. **Se um controlo de segurança parar a procura de variantes, não se repete, reformula nem delega.**
- **Rever:** regra de proxy como única barreira; teste que só lê o texto da configuração e cujo nome promete comportamento.

## O ecrã reflete a sessão e o papel, mas não decide
QA-001: UI-001, UI-005, UI-009, UI-023, CON-010.
- **Prevenir:** saída que revoga no servidor; um 401 em qualquer pedido limpa a cache e leva ao início; ações escondidas pelo que o **servidor** diz do papel; emitir uma ligação nova anula as anteriores na mesma transação; nada se ignora em silêncio (um convite recusado diz que o foi).
- **Detetar:** sair; revogar noutra sessão e navegar; entrar com só leitura em todos os ecrãs; emitir duas ligações em paralelo; chamar a API sem o ecrã.
- **Rever:** `role !== '…'` (um papel novo ganha poderes); permissão só no componente; rota nova sem teste de outro household, só leitura, revogado e anónimo.

## Retirar o acesso e sair acontecem mesmo
Achados da remediação: CON-019, SEC-005 (**corrigidos em branch**, por integrar), CON-020 (deadlock entre uso de ligação e retirada).
- **Prevenir:** o que concede acesso (uma ligação de recuperação) volta a conferir, dentro do mesmo bloqueio, que o acesso não está a ser retirado; uma saída só responde êxito se a revogação ficou gravada. Ordem de bloqueios das ligações e sessões de um utilizador: pertença, depois o bloqueio de advisory por utilizador, depois as linhas ([ADR-0032](../../../../docs/decisions/ADR-0032-ordem-de-bloqueios-recuperacao-e-acesso.md)).
- **Detetar:** sobrepor à força a emissão e a retirada do acesso; falhar a escrita da revogação e voltar a usar o mesmo *cookie*.
- **Rever:** `.catch(() => undefined)` numa revogação; pertença lida fora do bloqueio.

## A imagem e o processo levam só o necessário
QA-001: SEC-003, SEC-004.
- **Prevenir:** a build falha se a poda de dependências falhar; limites de recursos definidos.
- **Detetar:** inspecionar a imagem construída, não o Dockerfile.
- **Rever:** `|| true` numa instrução de build; serviço novo sem limites.

## Para um módulo novo
Uma restrição nova (visibilidade, bloqueio, revogação) tem de
[sobreviver a um restauro e a um rollback](backups-restauro.md).

Isolamento em **cada** rota, incluindo ficheiros, exportações, pesquisa e
pré-visualizações; ids aninhados de outro household; nome de ficheiro enviado
pelo cliente nunca vira caminho (invariante I10); dados de saúde ou de menores
pedem decisão do proprietário antes de existirem.
