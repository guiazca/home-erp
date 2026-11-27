# Erros e falhas silenciosas

O padrão mais repetido: **o sistema perde ou esconde algo e parece estar bem.**

## Um erro nunca parece «sem dados» nem desaparece
QA-001: UI-004, UI-014, UI-021, UI-022, CON-018.
Falha de rede é um `TypeError` e uma página HTML um `SyntaxError`; o ecrã só mostrava `ApiError`.
- **Prevenir:** um só sítio trata erros, incluindo rede e respostas que não são JSON; verificar `response.ok` antes de ler o corpo; «a carregar», «vazio» e «erro» são três estados; mensagem em português junto do campo; avisar antes de perder um formulário.
- **Detetar:** API parada, 500, 504 em HTML, 413, ligação cortada, resposta lenta, em **cada** ecrã e cada ação (não só na criação).
- **Rever:** `error instanceof ApiError ? … : null`; `data ?? []` seguido de «Sem …»; `catch` vazio; mutação sem apresentação de erro.

## Uma operação longa diz o que aconteceu
QA-001: PRF-004.
Uma importação grande passou os 60 s do proxy: o ecrã não disse nada e a API continuou a gravar.
- **Prevenir:** limitar o tamanho ao que cabe nos prazos, ou tornar a operação consultável depois (estado e resultado); o ecrã mostra «resultado incerto» e como confirmar.
- **Detetar:** volume máximo aceite através do proxy real, com dados de anos.
- **Rever:** trabalho proporcional ao tamanho do ficheiro dentro de um só pedido.

## Uma lista cortada é perda de informação
QA-001: PRF-001, FIN-004, UI-008, IMP-020, PRF-007, FIN-005.
Com `take` e ordem ascendente, os **mais recentes** desapareceram.
- **Prevenir:** paginar com desempate único (id), ou dizer que a lista está cortada (**por decidir, DE-12:** qual em cada ecrã); escolher a ordem pelo que a pessoa precisa de ver; limitar na base, não depois.
- **Detetar:** limite + 1 registos; empates na chave de ordenação com página de 1; escritas durante a paginação; seletores e históricos, não só listas principais.
- **Rever:** `take:` sem paginação; `orderBy … 'asc'` com `take`; ordenação sem chave única.

## Entrada inválida é 400, e o volume também se testa
QA-001: FIN-007, PRF-002, PRF-006.
- **Prevenir:** validar na fronteira com lista de campos permitidos; consultas que não crescem em parâmetros com os dados; registar também os pedidos abandonados.
- **Detetar:** fuzz de tipos e limites; volume de anos de uso; limites de tempo do proxy e da transação.
- **Rever:** `in: ids` com lista ilimitada; erro de base de dados que chega ao cliente.
