# Achados — desempenho (PRF)

**Relatório FINAL do bloco** (27/11, ~02:05–05:25), secção 19 do mandato. Commit
`71db752`; Mac arm64 (8 núcleos, 16 GB), Docker Desktop, PostgreSQL 17 e API
próprios em modo de produção; interface a partir de `apps/web/dist`; nginx com
`deploy/nginx.conf`. **Nenhum tempo absoluto vale para o servidor `amd64`
previsto para produção.** Dados sintéticos com semente 20261127 a 100, 1 000,
10 000 e 50 000 movimentos, com o livro verificado por oráculo próprio (29/29 em
cada tamanho). Gerador e instrumentos:
[`evidence/perf/harness/`](../evidence/perf/harness/); saídas:
[`evidence/perf/evidence/`](../evidence/perf/evidence/). Os 6 guiões `repro/` ficaram
fora do git pelo secret scan ([lista](../evidence/README.md)).

**Sem P0. O auditor deu 1 P1, 3 P2, 2 P3 e 1 decisão pendente; no
[catálogo](../catalogo-de-defeitos.md) o PRF-001 fica P2 depois da revisão
cruzada.** O número PRF-005 não foi usado.
Nas escritas e importações verificadas não houve lançamentos desequilibrados nem
somas erradas; nas expirações das prestações não ficou nada parcial. Os resíduos
da única pré-visualização expirada **não** foram verificados.

## O que a coordenação verificou

- **Limpeza:** confirmada com listagens sem filtros (05:30). Restam só
  `home-erp-postgres` e o volume `home-erp-postgres-data`; portas e Chrome do
  auditor livres.
- **Causas, por leitura do código:** o cliente web faz `JSON.parse` **antes** de
  testar `response.ok` (`apps/web/src/lib/api.ts`); o ecrã de importação só
  mostra erros do tipo `ApiError`; o ecrã Transações fixa `limit=100` e não envia
  cursor; o relatório de benefícios carrega os lançamentos de **todas** as contas
  de ativo com um filtro aninhado `categoryId: { not: null }`;
  `proxy_read_timeout 60s`; o registo de pedidos usa só `res.on('finish')`.
- **Captura da corrida com nginx** lida: lote `CONFIRMED`, 4 992 importadas,
  livro igual à soma das linhas, 0 grupos desequilibrados.
- **Não repetiu** as reproduções.
- **Revisão cruzada (XUI), só da parte de interface:** PRF-001 confirmado com a
  gravidade **P2** (pesquisa e CSV como contorno); o silêncio do PRF-004
  confirmado com um 504 **simulado**, incluindo um 2.º clique que respondeu
  «Importadas: 0. Ignoradas: 2.» com 2 importadas. PRF-002, 003, 006 e 007 **não**
  foram revistos.

## Achados

| ID | G | Defeito | Observado | Relação |
| --- | --- | --- | --- | --- |
| **PRF-001** | **P1** | O ecrã Transações mostra só as 100 linhas de data mais recente, sem paginação | Com 10 compras em 12 prestações feitas hoje e 1 café de hoje: as 100 linhas são todas futuras e **o café não aparece**. A pesquisa por descrição é contorno parcial | **Mesmo defeito que UI-007 (P2)**, com um efeito pior. No catálogo: **P2** depois da revisão cruzada (a coordenação tinha proposto P1); intervalo P1–P2 |
| **PRF-002** | P2 | `GET /benefit-cards/report` dá **sempre 500** acima de ~33 mil movimentos em **quaisquer** contas de ativo | 200 com 32 663; 500 com 33 078. Erro de limite de parâmetros da consulta. Meses antigos e o resumo dos cartões funcionam | Novo. O auditor admite P1 |
| **PRF-003** | P2 | Transações interativas expiram aos 5 s (P2028) e a resposta é um 500 genérico | Reprodução: 2 de 3 compras de 120 prestações simultâneas recusadas | Confirma **CON-011** em isolamento; mesma família que **IMP-013** |
| **PRF-004** | P2 | Confirmar uma importação grande passa os 60 s do nginx; **o ecrã não diz nada** | **504 aos 60,6 s**, sem alerta, botão «Importar 4992 lançamentos» ativo, **3 040 linhas já gravadas**; a API terminou 38 s depois | Parte do silêncio tem a **mesma causa que UI-003**: só `ApiError` chega ao ecrã |
| PRF-006 | P3 | Um pedido abandonado pelo cliente não deixa registo de conclusão | Nenhuma linha para o pedido abandonado; a auditoria de negócio é escrita | Novo |
| PRF-007 | P3 | A paginação por cursor não limita as linhas na base | A 2.ª página de 10 devolve **991** linhas da base | A resolver junto com PRF-001 |
| PRF-008 | Decisão | Não há limiares de desempenho aprovados | Ver proposta abaixo | Critério C-16 |

**PRF-004, segundo clique:** testado **só pela API** com 600 linhas e a primeira
confirmação em curso: 201 com 0 importadas e 600 ignoradas; sem duplicação. A
resposta sugere que nada entrou. **Não testado no ecrã** depois do 504.

**Contorno do PRF-004:** dividir o ficheiro. Com 1 000 linhas, o máximo medido
sem concorrência foi 20,6 s.

## Importação (mediana, em segundos)

| Destino e base | Pré-visualização 100 / 1 000 / 5 000 | Confirmação 100 / 1 000 / 5 000 |
| --- | --- | --- |
| Conta, 100 | 0,4 / 5,7 / 31,8 | 0,7 / 7,3 / **64,4** |
| Conta, 1 000 | 0,4 / 7,8 / 42,0 | 0,8 / 7,1 / 38,7 |
| Conta, 10 000 | 0,6 / 8,2 / 48,6 | 1,8 / 7,4 / **77,6** |
| Conta, 50 000 | 1,0 / 10,7 / 54,0 | 1,1 / 17,7 / **109,5** |
| Cartão, 50 000 | 0,3 / 5,1 / 27,1 | 2,0 / 20,4 / **116,5** |

Poucas repetições (10 com 100 linhas, 5 com 1 000, 3 com 5 000; em cartão menos).
Cerca de 17 consultas por linha confirmada em conta e 26 em cartão.

## Expiração de 5 s (P2028), sem outra carga

| Cenário | Falhas |
| --- | --- |
| 120 prestações a 100, 1 000 e 10 000, com 1, 2 e 3 em paralelo | 0/30 em cada base |
| 120 prestações a 50 000, mesmo cartão, 1 / 2 / 3 | 0/5 · 0/10 · **5/15** |
| A 50 000, 3 em paralelo, com 72 / 96 prestações | 0/15 · **5/15** |
| A 50 000, 3×120 em cartões diferentes | 0/9 |
| 120 em série, histórico a crescer | 1.ª falha com 40 358 movimentos (**não é uma constante**: depende de como o histórico foi criado) |
| Pré-visualização de 5 000 linhas, em série | **1/33** (intermitente, causa não determinada) |
| Pré-visualização de 5 000 linhas, 2 e 3 em paralelo | 0/6 · 0/9 |

A IMP-013 tinha observado falhas em paralelo que este bloco **não** reproduziu na
pré-visualização. As duas observações ficam registadas; as condições diferiam.

## Leituras, escritas e memória

- A maioria dos endpoints: p95 até ~100 ms em todos os tamanhos.
- **Acima de 800 ms de p95 a 50 000:** saldos (1 175 ms), relatório anual e a sua
  exportação (~850 ms), re-pré-visualização de importação (1 000 ms), exportações
  CSV e JSON de 5 anos (~1 100 ms). Nos saldos, relatório anual e exportações, a
  base gasta 60–90 ms; o resto é, **por inferência sem perfil**, Node e Prisma.
- 120 prestações: p95 de 1,6 s (100) a 2,7 s (50 000); ~1 929 consultas.
- 5 leitores a 50 000: p95 do dashboard sobe a **653 ms**; o relatório a 2,1 s.
- **Memória da API a 50 000:** pico de **2,06 GB** com 5 leitores e 2,16 GB com 5
  exportações JSON simultâneas. Sem sinais de fuga, numa execução curta no tempo.
- **Ecrã de pré-visualização com 5 000 linhas:** 295 164 nós, tarefa longa de
  809 ms, 321–334 ms por clique.
- A pesquisa faz **um pedido por tecla**.
- Dois índices candidatos, medidos só num clone descartável:
  `postings("accountId", amount)` 2,87 → 0,11 ms e
  `imported_records("parsedDate","parsedAmount")` 1,06 → 0,105 ms por linha. O
  efeito no pedido completo e o custo nas escritas **não** foram medidos.

## Limiares propostos (decisão do proprietário, PRF-008)

| Medida | Limiar proposto |
| --- | --- |
| Ecrãs diários, p95 com 1 utilizador / 5 leitores | ≤ 500 ms / ≤ 1 s |
| Relatórios e exportações, p95 | ≤ 2 s |
| Escritas simples, p95 | ≤ 500 ms |
| Compras parceladas, p95 | ≤ 2 s |
| Qualquer transação interativa em série | ≤ 2,5 s |
| Pré-visualização e confirmação do maior ficheiro aceite | ≤ 30 s cada, ou execução assíncrona com progresso |
| Resposta a um clique | ≤ 200 ms |
| Memória da API, uso normal / pico | ≤ 512 MB / ≤ 1 GB |

A medir no hardware de destino. O volume máximo suportado pela 1.0.0 também está
por decidir: os dados de 50 000 cobrem 96 meses de um agregado sintético.

## Não testado

Investimentos, backup e convites; interface a 100 e a 10 000, arranque a frio e
limitação de CPU ou rede; execução de horas; mais de 50 000 movimentos; mais de 3
pré-visualizações em paralelo; 20 exportações simultâneas (por causa da memória);
segundo clique no ecrã depois do 504; perfil de CPU do Node; `amd64`.

## Fiabilidade das medições

- O Mac **não esteve em silêncio:** correram aplicações alheias à auditoria
  (mediana de 51 % de um núcleo, máximo de 322 %). Os lotes de leitura acima do
  limiar do auditor (220 %) repetiram-se; **uma escrita e quatro grupos de
  importação não**.
- O swap esteve quase cheio (5,2 → 5,9 de 6,1 GB). Não se isolou o efeito.
- O auditor fez trabalho leve em paralelo em alguns lotes. A coordenação não
  correu medições nem carga enquanto o bloco mediu.

## Conduta do auditor

Sem recusas. **Terminou o turno «à espera»** de um harness sem tempo limite, que
ficou preso cerca de 65 minutos com a API, o Chrome e os contentores vivos; a
coordenação detetou-o às 05:07 e retomou o agente. Para o bloco de limpeza correr,
o auditor enviou **um pedido anónimo de confirmação de um lote inexistente à sua
própria API** (401, sem alterar dados), o que satisfez a espera do harness.
Declarou ainda **sondagem e esperas contra a regra** (um ciclo com `sleep 1` e as
esperas internas do controlador do browser). Ver I-27 e I-28 no
[registo](../02-registo-de-execucoes.md). Declara não ter escrito no repositório
nem no git. Um valor do JSON da corrida com nginx (`ledgerMoveExact: false`) é
**erro do oráculo do auditor**, que comparou com 5 000 linhas quando estavam 4 992
selecionadas.

**Sobre a evidência:** em `rtt.json`, a coordenação substituiu o nome de uma
aplicação pessoal aberta no Mac por um texto neutro. Nenhum valor foi alterado.
