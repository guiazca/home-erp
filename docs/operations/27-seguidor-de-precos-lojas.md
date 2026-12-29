# Seguidor de preços: verificação de lojas (ADR-0053)

**Estado:** nenhuma loja verificada. Todas as verificações de `robots.txt` e de termos foram bloqueadas em 27/12/2026 por um pedido de permissão de leitura sem resposta (erro `PROVENANCE_REQUIRED`). Não se contornou o bloqueio.

Este documento é um registo, não uma condição de funcionamento: a verificação é feita pela aplicação em tempo de execução, pedido a pedido ([ADR-0053](../decisions/ADR-0053-seguidor-de-precos.md), ponto 11).

| Categoria        | Loja candidata             | `robots.txt` | Termos   | Estado        |
| ---------------- | -------------------------- | ------------ | -------- | ------------- |
| Produtos         | worten.pt                  | não lido     | não lido | por verificar |
| Produtos         | fnac.pt                    | não lido     | não lido | por verificar |
| Produtos         | continente.pt              | não lido     | não lido | por verificar |
| Produtos         | amazon.es                  | não lido     | não lido | por verificar |
| Informática      | pcdiga.com                 | não lido     | não lido | por verificar |
| Informática      | chip7.pt                   | não lido     | não lido | por verificar |
| Informática      | pccomponentes.pt           | não lido     | não lido | por verificar |
| Informática      | kuantokusta.pt (agregador) | não lido     | não lido | por verificar |
| Passagens aéreas | ryanair.com                | não lido     | não lido | por verificar |
| Passagens aéreas | tap.pt                     | não lido     | não lido | por verificar |
| Passagens aéreas | easyjet.com                | não lido     | não lido | por verificar |
| Passagens aéreas | skyscanner.pt (agregador)  | não lido     | não lido | por verificar |
| Escapadinhas     | lastminute.pt              | não lido     | não lido | por verificar |
| Escapadinhas     | logitravel.pt              | não lido     | não lido | por verificar |
| Alojamento       | booking.com                | não lido     | não lido | por verificar |
| Alojamento       | airbnb.pt                  | não lido     | não lido | por verificar |
| Lojas chinesas   | aliexpress.com             | não lido     | não lido | por verificar |
| Lojas chinesas   | temu.com                   | não lido     | não lido | por verificar |
| Lojas chinesas   | shein.com                  | não lido     | não lido | por verificar |
| Lojas chinesas   | banggood.com               | não lido     | não lido | por verificar |

Estas são candidatas, não uma lista aprovada. A escolha final de lojas é do proprietário.

## Nova tentativa (28/12/2026)

Em 28/12/2026, uma leitura dos 20 `robots.txt` acima (uma tentativa por URL, sem repetição nem rotas alternativas) falhou toda com o mesmo erro `PROVENANCE_REQUIRED` ("o utilizador não respondeu a um pedido de permissão anterior a tempo"). Continuam, por isso, por verificar. Para desbloquear: responder ao pedido de permissão pendente e repetir a leitura. Os termos de cada loja não foram lidos. Até lá, nenhum adaptador deve sair de `desativado`/por verificar.
