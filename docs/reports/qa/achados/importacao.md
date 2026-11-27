# Achados — importação, deduplicação e conciliação (IMP, XIMP)

Fontes: auditor independente e **revisor cruzado**, que reproduziu as 22
afirmações com scripts próprios, sem ler os originais: **20 confirmadas, 2
parciais, 0 falsas, 0 comportamento aprovado**, e 3 achados novos. Coluna «G»:
gravidade atribuída pela revisão cruzada; quando o auditor original atribuiu
outra, aparece entre parênteses. Commit `71db752`; dados sintéticos; web real em
Chrome headless até à base de dados para 001, 002, 005, 008, 010, 021, 022 e
XIMP. Reproduções: [`evidence/import/repro/`](../evidence/import/repro/)
(dependem de `_lib.mjs`, só na cópia bruta); XIMP-001 e 002 recebem o URL web.

**Conclusão das duas vias: o critério de aprovação da importação (mandato §9)
NÃO é cumprido.**

## Uso real: extratos sobrepostos, só pela web, com as escolhas por omissão

**Podem perder-se movimentos legítimos: sim.** (1) Compra repetida (mesma conta,
data, valor, descrição): a segunda vem «Duplicado» e desmarcada; num extrato
sobreposto posterior, todas as cópias vêm desmarcadas. (2) Compra **nova** com o
mesmo valor de um movimento a ±3 dias: «Talvez duplicado», desmarcada (provado:
−2,40 em vez de −4,80) — provavelmente o caso mais frequente (café, padaria,
transportes). (3) Linhas que nem chegam à pré-visualização (aspas soltas;
descartes BB/Bradesco). Nos casos 1 e 2 a linha está visível com aviso, mas a
mensagem final diz «Ignoradas: 0».

**Duplicar por omissão:** não, se o movimento regressar com a mesma data e valor;
**sim** se for relido com outro valor ou data a mais de 3 dias e houver regra
(formato de data herdado: −41,00 em vez de −21,00). Com uma ação natural: marcar
as duas «Duplicado» cria uma 3.ª; escolher «Pagamento» numa linha de cartão já
importada tira o dinheiro duas vezes.

**Cuidados até haver correção:** sair de «Importar» (ou recarregar) entre
ficheiros; conferir valores e datas na pré-visualização; antes de marcar um
«Duplicado», contar as cópias em Transações; nunca escolher «Pagamento» numa
linha de cartão «Duplicado»; conferir o saldo com o extrato depois de importar.

## P1

| ID | Defeito | Observado | Recomendação / teste de regressão |
| --- | --- | --- | --- |
| IMP-001 | 2.ª compra legítima igual: duas linhas «Duplicado», nenhuma marcada | Por omissão 1 café (certo: 2); marcar uma: 2; **marcar as duas: 3**. A web envia `separateMovement` em cada linha EXACT marcada e desliga a regra por contagem; pela API sem a flag dá 2. Também com saldo corrente distinto; dois separadores: −30 em vez de −20 | A pré-visualização contar cópias como a confirmação. Teste com o corpo que a web envia |
| IMP-003 | Aspas soltas fundem linhas | 4 linhas passam a 2 sem erro; com −500 e uma aspa, 3 linhas desaparecem dentro da descrição | Erro explícito em aspas não fechadas; linhas do ficheiro = mostradas + reportadas |
| IMP-005 | Separador decimal errado multiplica por 100 | Web: −2040,00 em vez de −20,40 (vírgula por omissão); inverso −1,234560. Visível na pré-visualização | Recusar valores incompatíveis com o separador |
| IMP-008 | O pagamento de cartão não verifica se a linha já foi importada | Extrato sobreposto ou 2 separadores: 2.º pagamento (10/10 em paralelo); linha «Duplicado» continua a **sugerir** pagamento; a confirmação «não é um movimento já registado» fica desmarcada e o pagamento é criado. Contradiz ADR-0021/0024 | `importCardPayment` verificar a linha sob o bloqueio da conta |
| **XIMP-001** | O mapeamento de um ficheiro passa para o seguinte | A: depois de um Millennium, CSV com vírgula lido 100× (−1253,29 em vez de −15,79). B: formato de data herdado importa o mesmo extrato como novo (−41 em vez de −21) | Repor o mapeamento a cada ficheiro; teste de componente com dois ficheiros |

## P2

| ID | G (orig.) | Defeito e nota |
| --- | --- | --- |
| IMP-002 | P2 (P1) | Identificador repetido: 3 «Novo» marcadas, 1 gravada, «Ignoradas: 2» sem motivo; um id já importado marca outro movimento como duplicado. Seria P1 se o banco do proprietário tiver uma coluna não única mapeada como id |
| IMP-004 | P2 (P1) | **Parcial.** BB/Bradesco descartam sem aviso datas não reconhecidas, «Saldo…», após «Total», continuações. O corte em «Total» é intencional (fixture); com saldos, o BB avisa. Formatos reais não demonstrados |
| IMP-006 | P2 (P1) | O leitor apaga caracteres: `−12,50` Unicode e `12,50 D` positivos; `1.5e3`→1,53; `12abc50`→1250; data na coluna do valor→2102026; `;` a mais→+123; coluna repetida lê a última |
| IMP-007 | P2 (P1) | **Parcial.** `60,00 D` lido +60 só com tipo vazio; o sufixo não está demonstrado nos formatos reais |
| IMP-009 | P2 | Confirmar ao mesmo tempo a linha do banco e a do cartão tira o dinheiro duas vezes (20/20 a 0 ms; 0/20 a 10 ms). Bloqueios diferentes |
| IMP-010 | P2 | A web não permite ligar a um movimento manual; marcar duplica (−90 em vez de −45) |
| IMP-013 | P2 | **Intermitente.** Original: 3 falhas `P2028` em 10 com ≥4000 linhas; pré-visualização 13–34 s. Revisão: 0/10 em série; **2/2 e 3/3 em paralelo** (limite de 5000 ms da transação); também com 600 linhas sob carga. Sem perda (atómico) |
| IMP-015 | P2 | Extrato Millennium em EUR numa conta BRL só avisa e grava 1:1 |
| IMP-021 | P2 (P3) | Importação de benefícios corrompe acentos Windows-1252, **incluindo o original guardado**; a mesma linha em UTF-8 aparece depois como «talvez» |
| IMP-022 | P2 (P3) | `""` numa coluna opcional: 400 sem explicação, que **bloqueia os ficheiros seguintes** até sair da página |
| XIMP-002 | P2 | Linhas legítimas ficam por marcar e o resultado diz «Ignoradas: 0». Pré-selecionar «Talvez» é **decisão de negócio pendente** |

## P3

IMP-011 (linhas escolhidas contam como «ignoradas» sem motivo; alcançável na web com dois débitos ligados ao mesmo pagamento) · IMP-012 (pré-visualização e confirmação comparam de forma diferente; textos não latinos colidem) · IMP-014 (confirmação interrompida: movimentos gravados, histórico «0 importadas» sem auditoria do lote; repetir chega a 600/600 sem duplicar — o `current-state` fala em «confirmação atómica») · IMP-016 (NUL, valor gigante, Unicode inválido → 500; gatilho realista: ficheiro UTF-16 pela web) · IMP-017 (linha «original» BB/Bradesco reconstruída, perde colunas) · IMP-018 (reler a pré-visualização perde os erros e a API confirma a linha) · IMP-019 (datas malformadas aceites, ano 0202) · IMP-020 (emparelhamento só vê os 2000 mais recentes, sem aviso) · XIMP-003 (BB: valor com «D» invertido duas vezes na conferência, falso aviso de saldo).

## O que passou

Mês diário sobreposto **pela API** sem repetições: contagem e saldo exatos (seeds 20261126, 4242, 777; a seed 99 deixa 2 créditos por escolher, como previsto). Sobreposição parcial pela API: 48, 65, 85, 85, 85, diferença 0. Mesmo ficheiro 10×, dois separadores e paralelo (20 e 600 linhas): exatamente N, exceto pagamentos de cartão. Dois membros e duas sessões em paralelo: 0/10 errados. Seis agregados em simultâneo: sem deduplicação cruzada. Referências de outro lote ou agregado: recusadas ou ignoradas. Repetir após reiniciar a API: saldo igual ao oráculo. Conciliação EUR/EUR e EUR/BRL com reimportação (D16) preserva as duas linhas. 0 transações desequilibradas.

**Decisões / limitações fora da contagem:** anular uma transferência emparelhada não repõe os originais (recarregar os dois extratos recupera-os); janelas de 3 e 5 dias; a ligação pela API não tem limite de data.

**Não testado:** extratos reais, disco cheio, modo produção, importação concorrente de benefícios, referências alheias de `paymentFromAccountId`/`statementId`/estorno, ficheiros grandes pela web.
