# Seguidor de preços: verificação de lojas (ADR-0053)

**Estado:** nenhuma loja verificada. Todas as verificações de `robots.txt` e de termos foram bloqueadas em 27/12/2026 por um pedido de permissão de leitura sem resposta (erro `PROVENANCE_REQUIRED`). Não se contornou o bloqueio.

Regra: um adaptador só entra como `ativo` depois de o `robots.txt` e os termos da loja estarem lidos e registados aqui, com fonte e data. Sem essa leitura, a loja fica **por verificar** e não tem adaptador de extração.

| Categoria | Loja candidata | `robots.txt` | Termos | Estado |
| --- | --- | --- | --- | --- |
| Produtos | worten.pt | não lido | não lido | por verificar |
| Produtos | fnac.pt | não lido | não lido | por verificar |
| Produtos | continente.pt | não lido | não lido | por verificar |
| Produtos | amazon.es | não lido | não lido | por verificar |
| Informática | pcdiga.com | não lido | não lido | por verificar |
| Informática | chip7.pt | não lido | não lido | por verificar |
| Informática | pccomponentes.pt | não lido | não lido | por verificar |
| Informática | kuantokusta.pt (agregador) | não lido | não lido | por verificar |
| Passagens aéreas | ryanair.com | não lido | não lido | por verificar |
| Passagens aéreas | tap.pt | não lido | não lido | por verificar |
| Passagens aéreas | easyjet.com | não lido | não lido | por verificar |
| Passagens aéreas | skyscanner.pt (agregador) | não lido | não lido | por verificar |
| Escapadinhas | lastminute.pt | não lido | não lido | por verificar |
| Escapadinhas | logitravel.pt | não lido | não lido | por verificar |
| Alojamento | booking.com | não lido | não lido | por verificar |
| Alojamento | airbnb.pt | não lido | não lido | por verificar |
| Lojas chinesas | aliexpress.com | não lido | não lido | por verificar |
| Lojas chinesas | temu.com | não lido | não lido | por verificar |
| Lojas chinesas | shein.com | não lido | não lido | por verificar |
| Lojas chinesas | banggood.com | não lido | não lido | por verificar |

## Próximo passo

1. Repetir a leitura quando houver permissão para aceder a estes domínios. Para cada loja: `robots.txt` (regras de `User-agent: *` sobre páginas de produto, pesquisa e listagens), página de termos (cláusulas sobre acesso automatizado, raspagem, robôs ou monitorização de preços, com citação e URL), e API ou programa de parceiros indicado como única via permitida.
2. Atualizar a tabela com a data de leitura e o estado `ativo`, `limitado` ou `desativado`, com o motivo.
3. Os alojamentos e as lojas cujos termos proíbam leitura automatizada ficam `desativados`, sem extração.

Estas são candidatas, não uma lista aprovada. A escolha final de lojas é do proprietário.
