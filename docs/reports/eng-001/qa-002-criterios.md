# QA-002 — Critérios de aceitação

**Estado:** proposta (ENG-001). Não abre a QA-002 nem autoriza uma release.

**Objetivo:** dizer, com prova, se **uma Release Candidate concreta** pode ser a
1.0.0. Não substitui os [Gates](../../plans/00-roadmap-gates.md) nem os
[critérios de saída propostos](../qa/criterios-1.0.0-proposta.md) (C-01 a C-23,
por aprovar): **a QA-002 é a forma de os verificar.**

## 1. Condições de entrada

A QA-002 não começa sem **todas**:

| N.º | Condição |
| --- | --- |
| E-01 | Critérios C-01 a C-23 decididos pelo proprietário, com os números de C-09 (execuções sem falha) e C-16 (limites) |
| E-02 | Um **commit candidato** identificado e congelado; imagens construídas dele, com *digests* registados |
| E-03 | Zero P0 e zero P1 abertos no catálogo, cada um «integrado» com PR e prova |
| E-04 | Cada P2 e P3 corrigido ou com risco aceite por escrito, um a um, com contorno (C-22) |
| E-05 | Cada onda de remediação com a sua auditoria incremental feita e sem achados por tratar |
| E-06 | CI verde no commit candidato, com integração, sem passos saltados |
| E-07 | Catálogo atualizado pelo gerador, sem identificadores em estado indefinido |
| E-08 | Hardware `amd64` fora da produção disponível, ou a falta dele **aceite por escrito** como limitação que mantém C-18 por cumprir |

Um critério de entrada em falta **adia a QA-002**; não se converte em limitação.

## 2. Independência

- Sessão nova, sem o contexto da remediação. Quem corrigiu não audita o que corrigiu.
- Instrumentos próprios para oráculos financeiros e de reconciliação. Os guiões da
  QA-001 podem correr como **regressão**, não como única prova.
- Declara o limite: o mesmo tipo de modelo de IA implementa e audita.
- **Revisão humana** dos P0 e dos P1 de dinheiro, incluindo a BKP-005 (a
  [D7 fechou-se](../rem-001/d7-bkp005.md) sem ela).

## 3. Blocos obrigatórios

| Bloco | O que tem de demonstrar | Passa quando | Critérios |
| --- | --- | --- | --- |
| **Q1 — Regressão da QA-001** | Todas as reproduções dos 126 defeitos, 2 suspeitas e 15 TST na candidata | Cada um: «ausente», ou aceite por escrito. Reprodução que não corre conta como **não verificada** | C-01, C-02, C-22 |
| **Q2 — Finanças** | Simulação de 5 anos, oráculo independente, pelo menos 3 sementes novas e as da QA-001 | **Zero** divergências ao cêntimo entre base, API, ecrãs, relatórios e exportações; EUR e BRL nunca somados | C-03 |
| **Q3 — Importação** | Corpus sintético com todos os casos da auditoria e novos; extratos sobrepostos; ordens permutadas; pelo ecrã e pela API | Os quatro critérios obrigatórios, com a reconciliação **fechada com dados do produto** | C-04, C-05 |
| **Q4 — Concorrência e idempotência** | Pares «operação contra o que a invalida»; resposta perdida; reinício e `kill -9` | Um efeito por pedido; invariantes intactos; N rondas sem falha (número aprovado) | C-06, C-07 |
| **Q5 — Segurança** | Inventário de rotas **gerado na candidata**; matriz de papéis e households; autenticação contra nginx real; dependências e imagem | Zero violações; zero avisos críticos ou altos exploráveis por triar | C-08, C-12, C-13 |
| **Q6 — Backup, restauro, atualização, rollback** | Backups sob escrita contínua, cada um ensaiado; originais danificados; **todas** as fases de interrupção, incluindo a do rollback; queda do PostgreSQL; disco cheio; atualização e rollback a partir de cada versão instalável, com dados em todas as tabelas | Zero perdas; estado anterior sempre recuperável; nunca uma instância vazia e aberta | C-09, C-10, C-11 |
| **Q7 — Browser e acessibilidade** | Percurso mensal completo no browser real contra a stack de produção; falhas de rede; dois temas; larguras definidas; teclado | Sem perda nem duplicação silenciosa; valores iguais ao oráculo; limitações escritas | C-14, C-15 |
| **Q8 — Desempenho** | 100, 1 000, 10 000 e 50 000 movimentos, isolado, com percentis | Dentro dos limites aprovados | C-16 |
| **Q9 — Testes e CI** | Mutação: a lista da QA-001 mais mutações no código novo | As mutações de dinheiro, isolamento, concorrência e importação **todas apanhadas**; as restantes explicadas | C-17 |
| **Q10 — Arquitetura e operação** | Stack em `amd64` real, fora da produção, com as imagens candidatas; funcionamento de pelo menos 72 horas com relógio controlado | Sem falhas por explicar; temporizadores observados | C-18 |
| **Q11 — Documentação** | Documentos de operação seguidos à letra num ambiente limpo; `current-state` confrontado com o comportamento | Sem afirmações contrariadas | C-20 |

C-19 (validação em produção) e C-23 (aprovação) são do proprietário e **ficam fora
da QA-002**. C-21 está fora do âmbito.

## 4. Cobrir o que a QA-001 não viu

Além da regressão, a QA-002 tem de atacar as
[limitações](../qa/limitacoes.md), com prioridade para: tabelas vazias no oráculo
de restauro; fases de interrupção em falta; percurso diário real no browser;
reconciliação dos ecrãs com o conjunto de cinco anos; funcionamento prolongado;
leitor de ecrã e outros browsers (ou limitação aceite); extratos reais,
**validados pelo proprietário localmente**, sem entrarem no repositório nem num
agente.

**Todo o código novo da remediação é área nova** e é testado como tal: idempotência,
migrations, máquina de estados do restauro.

## 5. Regras de execução

- Só dados sintéticos; produção **não** se acede.
- Ambientes descartáveis com nomes próprios, em *loopback*; limpeza verificada.
- Bloqueio de um controlo de segurança: documenta-se, não se contorna.
- Cada resultado diz commit, ambiente, comando, semente e se foi executado, lido ou
  inferido.
- Uma sessão por bloco, com checkpoint persistente.
- A QA-002 **não corrige**. Uma correção gera novo commit candidato: repete-se o
  que ela tocar, mais Q1, Q2 e Q6.

## 6. Decisão final

| Resultado | Condição |
| --- | --- |
| **NO-GO** | Qualquer P0 ou P1; qualquer divergência financeira; perda ou duplicação silenciosa; um backup «com êxito» que não restaure; um bloco obrigatório por executar sem aceitação escrita |
| **GO condicionado** | Só P2 e P3 aceites um a um, e limitações aceites, **nenhuma em C-03, C-04, C-09 ou C-11** |
| **GO** | Todos os critérios aprovados demonstrados |

O GO é uma **recomendação**. A decisão, a release e o deployment são do
proprietário. **31/12/2026 não reduz nenhum critério.**
