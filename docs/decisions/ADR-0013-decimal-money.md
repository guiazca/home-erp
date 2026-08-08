# ADR-0013 — Precisão monetária com `numeric` e tipo decimal

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

O sistema calcula saldos, faturas, orçamentos, conversões de moeda, parcelamentos e
juros. Um erro de arredondamento acumulado destrói a confiança em todo o produto: se
o saldo não bate com o extrato do banco, o utilizador deixa de usar o sistema — e
com razão.

## Decisão

- Persistência de montantes em **`numeric(20,6)`**.
- Câmbios e taxas em **`numeric(24,12)`**.
- Moeda por **código ISO 4217**, sempre explícita e armazenada junto do montante.
- Em TypeScript, todos os cálculos com um **tipo decimal dedicado**.
- **`number` não entra em nenhum caminho de cálculo monetário** — apenas em
  formatação final para apresentação.
- Arredondamento **explícito**, definido por moeda e por operação.

## Alternativas consideradas

### Ponto flutuante (`float`, `double`, `number`)

Recusado sem hesitação. O binário de precisão dupla não representa exatamente
valores decimais comuns; `0.1 + 0.2 !== 0.3`. Somando milhares de transações, o erro
acumula e torna-se visível. Este é o erro clássico em software financeiro e não é
negociável.

### Inteiros em cêntimos

Considerado seriamente. Tem precisão exata e é simples. Recusado por três razões:

1. Nem todas as moedas têm duas casas decimais — o JPY tem zero, o TND tem três.
   Um sistema que assume cêntimos assume o número de casas.
2. Taxas de câmbio, tarifas por unidade — preço por kWh, por m³ — e cálculos de
   juros precisam de mais casas do que duas, e passariam a exigir uma segunda
   representação.
3. Em JavaScript, valores grandes em cêntimos aproximam-se do limite seguro de
   `Number`, reintroduzindo pela porta das traseiras o problema que se queria
   evitar.

O `numeric(20,6)` cobre moedas de zero a seis casas decimais sem casos especiais.

### Guardar em `numeric` e calcular em `number`

Recusado. Anula o benefício: o erro entra no cálculo, não no armazenamento.

## Regras derivadas

- **Não existe moeda implícita.** Todo o montante carrega a sua moeda.
- Uma operação entre montantes de moedas diferentes exige conversão explícita, com
  registo da taxa usada, da sua fonte e do momento.
- O arredondamento acontece num ponto definido e documentado da operação, nunca por
  omissão da linguagem.
- Totais e agregações são reproduzíveis: o mesmo conjunto de entradas produz sempre
  o mesmo resultado.

## Consequências

### Positivas

- Precisão exata em armazenamento e em cálculo.
- Suporte natural a múltiplas moedas, com número de casas variável.
- Precisão suficiente para tarifas por unidade e taxas de câmbio.
- Resultados reproduzíveis e auditáveis.

### Negativas

- Aritmética decimal é mais lenta do que aritmética nativa. Irrelevante neste
  volume.
- O código é mais verboso: sem operadores, com chamadas de método.
- Exige disciplina permanente na fronteira de serialização, onde JSON tende a
  converter para `number`.

### Riscos aceites

O ponto de fuga mais provável é a serialização: um montante decimal convertido em
`number` ao atravessar JSON. Mitigação: montantes viajam como **string** no
contrato da API, e testes verificam a ida e volta sem perda de precisão.

## Quando reconsiderar

Não se prevê. Esta decisão é considerada permanente enquanto o sistema tratar de
dinheiro.
