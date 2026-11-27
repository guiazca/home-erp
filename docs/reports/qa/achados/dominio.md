# Achados — cartões, benefícios, contratos, recorrências e tempo (DOM)

Fonte: auditor independente. **[Revisão cruzada](#revisão-cruzada-xfd-2711) feita
(27/11) para DOM-001 a 010.** Commit `71db752`; API com relógio controlado
(`--require`), servidor em dois fusos; oráculos próprios; sementes 1101–6606
(6×110 operações), 77–79 (permutações), 9091. 15 defeitos reproduzidos uma vez
em base nova (saída 1; saída 0 não confirmável sem correção).
Reproduções: [`evidence/domain/repro/`](../evidence/domain/repro/) (002, 004 e
005 exigem o relógio falso do harness).

**Resultado:** P0 0 · P1 0 · P2 9 (um deles já contado como FIN-004) · P3 6 ·
1 decisão pendente · 1 limitação.

## O que passou, com porquê

Ciclos: 594 compras de fronteira, 11 configurações (dias 28–31, 2028) iguais ao
oráculo; parcelas até 120 com soma exata; pagamento parcial, total, antecipado,
excedente e saldo a favor; 12 pedidos com a mesma chave → 1 movimento; devolução
antes e depois; cartões arquivados; 11 variantes de transferência de/para cartão
recusadas; 660 operações aleatórias com total, pago, dívida e banco certos;
valores independentes da ordem (18 execuções). **C2–C11 e interpretações
aprovadas: PASS** (C4 no mínimo; C7 com dois limites não isolados). Benefícios
separados do banco, património, relatórios, orçamento e dashboard. D13, D14, D17
e ADR-0022. Recorrências durante 27 meses (29–31 e 29/02). Lisboa e São Paulo ×
2 fusos de servidor × 10 instantes (DST, meia-noite, mês, ano, bissexto): 25/25.
**Browser (percursos antes sem cobertura):** preço com data passada e descarte de
cobrança, com verificação na base: 18/18.

## P2

| ID | Defeito | Passos → observado | Impacto / recomendação |
| --- | --- | --- | --- |
| DOM-001 | Cobrança paga ou descartada **reaparece** ao mudar o dia | Ligar ou descartar a de 25; `dayOfMonth=28` → `25 PAID` **e** `28 FORECAST 100` no dashboard, sem id para ligar | Compromisso fantasma. Contraria D17. Excluir por período, como na geração |
| DOM-002 (perto de P1) | **Pausar apaga cobranças vencidas por pagar** | Renda vencida ainda `EXPECTED`; pausar e reativar → desaparece; só ficam `paused`/`resumed` na auditoria | Obrigação some sem aviso nem forma de a recuperar. O ecrã diz «sem apagar o histórico». O teste `recurring-update.spec.ts` fixa o apagamento. Apagar só `dueDate >= hoje` |
| DOM-003 | Mudar para um dia já passado faz **desaparecer o período corrente** | `dayOfMonth=5` a 10/11 → novembro vazio, próxima 05/12 | O pagamento do mês deixa de ser lembrado |
| DOM-004 | Fatura de contrato **paga** continua «comprometida» e gera «não chegou» | Orçamento: gasto 100, comprometido 100, disponível após comprometido −50; alerta falso | Orçamento e deteção usarem a substituição do calendário |
| DOM-005 | Buraco após paragem longa (>6 ocorrências: 6 meses, ou **6 semanas**) | Jan–jun `MISSING`, **jul–out inexistentes** | Compromissos omitidos sem sinal. Recuperar desde a última, com limite e aviso |
| DOM-006 | = **FIN-004** (ver [finanças](financas.md)) | | |
| DOM-007 | A variação compara **contratos diferentes** do mesmo fornecedor | Internet 40→40 com Móvel 10 no meio → «subiu 30 EUR (300%)» | Preferir o mesmo `contractId` |
| DOM-008 | Linha pontual atribuída à **tarifa** | `OTHER` 30 → `priceEffect=30`, `unexplained=0`, «150 pontos de tarifa mais alta»; o não explicado é ≈0 por construção (60 pares) | Diagnóstico errado. Preço só das linhas de energia |
| DOM-009 | Data com hora no dia de fecho vai para a **fatura seguinte** (API) | `2027-03-20T10:30Z` com fecho 20 → fatura de abril, data guardada 20/03 | Exigir `AAAA-MM-DD` |

## P3

DOM-010 (datas inexistentes deslocadas; outros formatos ISO → 500 com caminhos em dev) · DOM-011 (0,05 em 12 → 500; 10,005 em 3 soma 10,00; 1.ª fatura em 2020 aceite; pagamento 0,000001 deixa valor impagável) · DOM-012 (carregamento de benefício por transferência **noutra moeda** aceite; contra ADR-0017 §6) · DOM-013 (recorrência de benefício soma no «a pagar» do banco) · DOM-014 (estado da fatura de cartão não segue o tempo: vencida «Em aberto», ciclo aberto «Fechada»; estado varia com a ordem) · DOM-015 (após preço retroativo, alertas antigos ficam abertos; a caixa de confirmação continua marcada ao mudar a data).

**Regressão para todos:** o cenário descrito; a suite usa mocks em recorrências, não testa «comprometido», saltos além do horizonte, >36 faturas, vários contratos por fornecedor nem datas inválidas.

## Revisão cruzada (XFD, 27/11)

Outro revisor, com as afirmações apenas, relógio simulado próprio e um controlo
por caso ([`evidence/xfd/`](../evidence/xfd/)). **Não refutou nenhuma.** A
coordenação não repetiu.

| Achado | Veredicto | Gravidade do revisor | Alteração de âmbito |
| --- | --- | --- | --- |
| DOM-001 | Confirmado **só na projeção** | P2 | Período pago ou descartado volta ao calendário e ao painel **sem linha nova** na base e sem id para ligar; desaparece passada a data. **Variante:** cobrança **vencida e não paga** + mudança de dia deixa **duas linhas reais** do mesmo mês, ambas `MISSING` |
| DOM-002 | Confirmado para cobranças `EXPECTED` | P2; **P1 se estas cobranças forem registos** | As já `MISSING` sobrevivem; sem recuperação. Contraria o texto do ecrã |
| DOM-003 | Confirmado | P2 | Repor o dia antes do vencimento antigo recupera; depois, não |
| DOM-004 | Confirmado | P2 | Comprometido errado **até** a verificação marcar `MISSING`; depois fica o alerta falso. Ligar a cobrança resolve, mas só pela API |
| DOM-005 | Confirmado | P2 | Fronteira: reinício a 10/07 sem lacuna; a 11/07 falta julho |
| DOM-007 | Confirmado | P2 | Comparar à mão é o contorno |
| DOM-008 | **Âmbito maior** | P2 | **Sem linhas** acontece o mesmo; por leitura de código, será o caso normal pela web |
| DOM-009 e 010 | Confirmados (com FIN-006) | P2 | Ver [finanças](financas.md) |

**Não revistos:** DOM-011 (só em parte, com FIN-008) a DOM-017.

## Decisão pendente e limitação

- **DOM-016 (decisão de negócio):** com dias 28/30 e 30/31 em meses curtos, o vencimento cai no **dia do fecho**. Manter, passar ao mês seguinte, intervalo mínimo ou ajuste manual. Recomendação: validar no mesmo extrato real da C8; não reescrever faturas existentes.
- **DOM-017 (limitação):** o fuso do agregado não é configurável (sempre `Europe/Lisbon`); no Brasil o «hoje» anda 3–4 h adiantado. O motor funciona com `America/Sao_Paulo` quando definido na base. Documentar antes da 1.0.0.

## Não testado

Temporizador de 6 h; CSV de benefícios; D15/D16; ligar um duplicado ao pagamento existente; UI de cartões e benefícios; teclado e leitor de ecrã; produção; >500 faturas; extrato real.
