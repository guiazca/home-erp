# Qualidade dos testes e do CI

Na QA-001 a suite estava verde com 126 defeitos presentes. **Um teste só conta se
falhar quando a regra se parte.**

## O teste exercita o produto e falha quando devia
QA-001: TST-002, TST-003, TST-004, TST-005, TST-006.
Um bloco testava uma função **definida no próprio teste**; um livro desequilibrado passava.
- **Prevenir:** oráculo independente; fronteiras explícitas; o nome promete só o que se verifica.
- **Detetar:** plantar o defeito numa cópia e ver o teste falhar (equilíbrio, filtro de household, estados cancelados, guardas, arredondamento). Retirar **cada parte** da correção: se só um cenário dependente do tempo der por isso, falta um caso determinístico.
- **Rever:** lógica declarada no `spec`; *mock* que devolve a resposta esperada; guarda ou filtro sem um teste que o exerça; teste que nunca foi visto vermelho.

## O teste é determinístico
QA-001: TST-001, TST-007.
- **Prevenir:** fixar o «hoje»; localizar por id, não por posição; cada teste cria o seu estado.
- **Detetar:** correr com datas nas fronteiras e em ordem baralhada com sementes.
- **Rever:** `new Date()` no teste ou na expectativa; `[0]` sobre uma lista ordenada por data; dependência de outro teste.

## Guardas e verificações cobrem as formas reais
QA-001: TST-008, TST-012.
- **Prevenir:** testar a própria guarda com casos que deve apanhar.
- **Detetar:** todas as grafias do que proíbe (`confirm()`, `window.confirm`, `globalThis.confirm`; segredos em JSON, `.env` noutra pasta, prefixos de tokens).
- **Rever:** expressão que cobre só o exemplo que a motivou.

## Verde tem de significar «foi verificado»
QA-001: TST-009, TST-010, TST-011, TST-013, TST-014, TST-015.
(TST-009, 011, 014 e 015 são suspeitas por leitura na QA-001. A TST-009 foi **observada** a 27/11: na `main`, o *push* seguinte cancelou o CI do *commit* `6b2cbaa`, que tinha código. O [#42](https://github.com/guiazca/home-erp/pull/42) trata a TST-009, 010, 012 e 015; a 011 e a 013 esperam pela DE-4.)
- **Prevenir:** falhar fechado quando não se sabe o que mudou; não cancelar a validação do que ainda não foi validado; sem `|| true` em passos que importam. **Por decidir (DE-4):** o que a release exige do CI.
- **Detetar:** ler quais passos **correram** (um passo saltado não conta); confrontar a documentação com os *workflows*.
- **Rever:** `cancel-in-progress` na `main`; condição que salta tudo em erro; documento que promete uma verificação inexistente.
