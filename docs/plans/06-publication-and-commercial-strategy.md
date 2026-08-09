# Estratégia de Publicação e Comercialização

**Data:** 9 de agosto de 2026
**Estado:** proposta; requer decisão do proprietário
**Natureza:** análise estratégica. Nenhuma ação comercial foi tomada.

---

## 0. O conflito que tem de ser resolvido primeiro

A [Constituição do Projeto](../constitution/01-project-constitution.md), Artigo 1,
diz textualmente:

> Não é um produto comercial, não é multi-tenant público e não se destina a
> organizações externas.

E o [escopo do MVP](02-mvp-scope.md) exclui explicitamente "SaaS público
multi-tenant" e "suporte a organizações externas".

Comercializar não é uma extensão do projeto atual — **é uma mudança de natureza**.
Não é impeditivo: és o proprietário e podes alterar a constituição. Mas tem de ser
uma decisão consciente e registada num ADR que substitua o Artigo 1, e não uma
deriva silenciosa.

A distinção que muda tudo é legal, não técnica:

| Hoje | Se comercializares |
| --- | --- |
| És **titular** dos teus dados | Passas a **subcontratante** dos dados de terceiros |
| Um incidente é um problema teu | Um incidente é notificação obrigatória em 72h |
| Sem obrigações de retenção | Direito ao apagamento, portabilidade, DPA |
| Sem responsabilidade perante terceiros | Responsabilidade civil por dados financeiros alheios |

Guardar dados financeiros de estranhos é o negócio mais regulado que se pode
começar em part-time. Vale a pena — mas com os olhos abertos.

---

## 1. O que já tens que serve

Isto não é um protótipo a precisar de ser reescrito para vender. Três coisas foram
feitas de forma que resistem a uso comercial:

**Isolamento multi-tenant já existe e está testado.** O `household_id` é
obrigatório em toda a leitura de dados privados, e há testes negativos que provam
que um household não lê nem escreve nos dados de outro, mesmo com o identificador
na mão. A maioria dos produtos B2C acrescenta isto depois, mal. Aqui está na
fundação.

**Auditoria e proveniência desde o primeiro registo.** Quem alterou o quê, quando,
com que regra e que versão. É requisito de conformidade que normalmente se
retrofita com dor.

**Precisão monetária correta.** `numeric` e decimal em todo o lado, `number`
barrado do cálculo. Um concorrente com erros de arredondamento perde clientes de
forma irrecuperável.

**Opção self-hosted credível.** Corre com `docker compose`. Isso é um produto
inteiro que já existe, não uma promessa.

## 2. O que falta, e não é pouco

| Lacuna | Porquê bloqueia venda |
| --- | --- |
| Backup e restore | Não podes cobrar por guardar dados que não sabes restaurar |
| CI e testes E2E | Sem isto, cada release é uma aposta |
| Recuperação de conta | Utilizador que perde a password perde tudo |
| MFA | Expectativa mínima em finanças |
| Faturação e subscrições | Não existe |
| RGPD operacional | Exportação, apagamento, DPA, registo de tratamentos |
| Observabilidade | Não sabes que está partido antes de te dizerem |
| Suporte | Uma pessoa não responde a 500 clientes |

**Estimativa honesta:** 4 a 6 meses de trabalho a tempo parcial só para chegar ao
mínimo defensável de um SaaS pago — e nada disso acrescenta uma funcionalidade
sequer ao produto.

---

## 3. Realidade do mercado

Os dados que encontrei, com a ressalva de que projeções de mercado variam
grosseiramente entre fontes — encontrei estimativas do mercado de apps de finanças
pessoais entre 25,8 mil milhões e 207 mil milhões de dólares para 2026, o que diz
mais sobre a qualidade das projeções do que sobre o mercado.

O que é consistente entre fontes e importa:

- **CAC estimado em ~25 USD por utilizador** para novos entrantes, e a subir com a
  saturação.
- **Churn de 5–8% ao mês** em subscrições de consumo. A 6% mensais, metade dos
  clientes desaparece por ano.
- **Baixa disposição para pagar.** Os utilizadores resistem a pagar por
  funcionalidades premium quando existem versões gratuitas, o que força gasto
  pesado em marketing.
- O modelo dominante é freemium.

**A aritmética que isto impõe.** Com CAC de 25 € e churn de 6%/mês, o tempo de vida
médio é ~17 meses. A 5 €/mês, a receita por cliente é ~85 €. Parece funcionar — até
descontares infraestrutura, suporte, pagamentos e o teu tempo. E o CAC de 25 €
assume aquisição paga eficiente, que um projeto individual não tem.

**Conclusão:** competir de frente no B2C contra YNAB, Monarch e Copilot com
aquisição paga é perder dinheiro devagar.

---

## 4. Onde está a oportunidade real

Não no que o produto faz de igual, mas no que faz que ninguém faz.

Do [estudo de mercado](05-financial-vertical-study.md), três capacidades onde o
mercado está **vazio**:

1. **Decomposição de variação.** Dizer que 24% de aumento na luz são 5,8 pontos de
   consumo e 17,7 de tarifa. Nenhum produto estudado faz isto porque nenhum guarda
   linhas de fatura e leituras.
2. **Auditoria contrato × fatura × banco.** Detetar que o fornecedor faturou acima
   do contratado.
3. **Deteção de ausência.** A conta que costuma chegar e não chegou.

Estas não são funcionalidades bonitas — **são funcionalidades que devolvem
dinheiro**. Um desconto de 8 €/mês que desapareceu e ninguém notou são 96 €/ano.
Um produto que se paga a si próprio vende-se de forma diferente de um produto que
organiza despesas.

**Reposicionamento proposto:**

> Não "mais uma app de despesas".
> **Um auditor que encontra dinheiro que estás a perder sem saber.**

---

## 5. Quatro caminhos, avaliados

### A. Open-source com hosting gerido

Código aberto; vendes a versão alojada a quem não quer manter servidores.

**A favor:** distribuição sem CAC pago — o Firefly III e o Actual Budget provam que
existe procura por self-hosted. Contribuições externas. Credibilidade em privacidade
que uma caixa fechada não consegue reivindicar.

**Contra:** o self-hosted canibaliza o pago precisamente no segmento mais capaz de
pagar. A vantagem do hosting gerido está a erodir com instalações de um clique nos
fornecedores cloud. E abrir o código exige qualidade que aguente escrutínio público.

**Realista:** 200–2.000 €/mês. Não é um salário.

### B. Self-hosted comercial com licença

Código fonte disponível mas não livre. Vendes licença anual.

**A favor:** sem custo de infraestrutura, sem responsabilidade de subcontratante —
os dados nunca te tocam. Alinha-se com a constituição atual quase sem alterações.
Menor superfície legal de todas as opções.

**Contra:** mercado pequeno. Quem se auto-aloja tende a preferir gratuito. Suporte
é difícil sem acesso ao ambiente.

**Realista:** 49–99 €/ano, dezenas a centenas de clientes.

### C. SaaS B2C

O caminho convencional.

**A favor:** maior mercado teórico, receita recorrente.

**Contra:** tudo o que a secção 3 diz. CAC, churn, baixa disposição para pagar,
concorrentes financiados. Passas a subcontratante de dados financeiros de milhares
de pessoas, sozinho.

**Avaliação: não recomendado como ponto de partida.**

### D. B2B / nicho profissional

As mesmas capacidades, vendidas a quem tem obrigação de conciliar contas:
contabilistas com carteira de particulares, gestores de condomínios, administradores
de património familiar, pequenas associações.

**A favor:** disposição para pagar uma ordem de magnitude superior. Churn muito
menor. Um cliente a 100 €/mês vale vinte a 5 €. A auditoria contrato × fatura ×
banco é *exatamente* o trabalho manual que estas pessoas fazem hoje em folhas de
cálculo. Vendes tempo poupado, não conveniência.

**Contra:** ciclo de venda longo, exige relação pessoal, provavelmente exige
faturação e integrações contabilísticas.

**Avaliação: a opção com melhor relação esforço/retorno para uma pessoa.**

---

## 6. Recomendação

**Sequência em três fases, cada uma com saída limpa.**

### Fase 1 — Provar com um só utilizador (agora → 3 meses)

Usar em produção com os teus próprios dados reais. Não é preparação para vender: é
o único teste que importa. Se não resolver o teu problema durante três meses
seguidos, não resolve o de ninguém.

Completar: backup e restore testado, MFA, recuperação de conta, CI.

**Não fazer nada comercial nesta fase.** Custo: zero. Risco: zero.

### Fase 2 — Abrir o código, sem vender (3 → 6 meses)

Publicar sob AGPL-3.0 com um núcleo aberto. A AGPL impede que alguém pegue no
código e o ofereça como serviço fechado, mantendo-o utilizável por indivíduos.

Objetivo: **validação, não receita.** Se ninguém instalar, tens a resposta antes de
gastar dinheiro. Se instalarem, tens utilizadores que reportam bugs de graça e
provam que o problema existe fora da tua cabeça.

Sinal a medir aos 6 meses: instalações, issues abertas por terceiros, e — o mais
importante — **quantas pessoas perguntam se existe versão alojada**. Essa pergunta
é o teu estudo de mercado.

Custo: tempo de preparar o repositório para escrutínio público. Risco: baixo.

### Fase 3 — Monetizar consoante o sinal (6 → 12 meses)

Deixar os dados decidirem, não a preferência:

| Sinal aos 6 meses | Caminho |
| --- | --- |
| Muitos pedidos de versão alojada | Hosting gerido, 8–12 €/mês |
| Poucas instalações mas perguntas de profissionais | **B2B**, 80–150 €/mês por profissional |
| Instalações mas ninguém quer pagar nada | Manter aberto, é um projeto pessoal com utilizadores. Sem vergonha nenhuma |
| Silêncio | Continua a ser um excelente sistema para a tua casa |

O último cenário não é falhanço. O produto já vale o que custou a construir se te
poupar 100 €/ano em cobranças indevidas.

---

## 7. Se avançares para receita, o que é obrigatório

Não negociável, por ordem:

1. **ADR que substitua o Artigo 1 da Constituição.** Sem isto, todo o resto é
   incoerente com as regras do projeto.
2. **Backup com restore testado.** Cobrar por guardar dados que não sabes restaurar
   é indefensável.
3. **RGPD operacional.** Registo de tratamentos, DPA modelo, exportação e
   apagamento funcionais, plano de resposta a violações com o prazo de 72h.
4. **Pentest externo.** Uma pessoa não audita o seu próprio código de autenticação.
5. **Seguro de responsabilidade civil profissional.**
6. **Sem agregação bancária sem licença.** Ler ficheiros que o utilizador exporta é
   seguro. Ligar-se a contas bancárias por API torna-te um prestador de serviços de
   informação sobre contas ao abrigo da DSP2, o que exige licença ou um parceiro
   licenciado. É a linha que separa um produto de um problema regulatório.
7. **Uma pessoa não faz suporte 24/7.** Definir horário e SLA honestos, ou não
   prometer nenhum.

---

## 8. Preço, se chegar lá

Nunca competir por preço com quem tem capital de risco.

| Oferta | Preço | Racional |
| --- | --- | --- |
| Self-hosted | Gratuito, AGPL | É o canal de distribuição, não o produto |
| Alojado individual | 8 €/mês ou 80 €/ano | Acima do Actual (grátis), abaixo do YNAB (~109 $/ano) |
| Alojado família | 12 €/mês | Múltiplos utilizadores no mesmo household |
| **Profissional** | **100 €/mês** | Multi-cliente, exportação contabilística, suporte prioritário |

A âncora não é "quanto custam as outras apps". É **quanto dinheiro o produto
encontra**. Se detetar duas cobranças indevidas por ano, pagou-se.

---

## 9. Riscos

| Risco | Impacto | Mitigação |
| --- | --- | --- |
| Responsabilidade sobre dados de terceiros | **Crítico** | Preferir self-hosted; seguro; pentest |
| Vender antes de o produto estar pronto | Alto | Fase 1 obrigatória com dados reais |
| Suporte a consumir todo o tempo | Alto | B2B tem menos clientes e mais receita cada |
| Abrir código e ninguém aparecer | Médio | É informação valiosa, não perda |
| Alguém copiar o código | Médio | AGPL; e a execução vale mais do que a ideia |
| Distrair da razão original | Alto | O produto existe para gerir a tua casa. Comercializar é opcional |

---

## 10. Decisões que dependem de ti

1. **Queres mesmo comercializar, ou queres um sistema excelente para tua casa?**
   As duas respostas são legítimas e levam a projetos diferentes.
2. Aceitas alterar o Artigo 1 da Constituição por ADR?
3. Aceitas abrir o código, e sob que licença?
4. Estás disposto a ser subcontratante de dados financeiros de terceiros?
5. Qual é o alvo — indivíduos ou profissionais?
6. Quanto tempo por semana podes dedicar a suporte?

---

## 11. Recomendação numa frase

**Usa-o durante três meses com os teus dados reais. Depois abre o código. Só
monetiza se alguém pedir — e, se pedirem, vende a profissionais, não a
consumidores.**

Tudo o resto é otimização prematura de um negócio que ainda não sabes se existe.

---

## Fontes

Consultadas a 9 de agosto de 2026. As projeções de dimensão de mercado divergem
por ordens de magnitude entre fontes e devem ser tratadas com desconfiança.

- [The Business Research Company — Personal Finance Apps Market](https://www.thebusinessresearchcompany.com/report/personal-finance-apps-global-market-report)
- [Verified Market Research — Personal Finance Apps Market](https://www.verifiedmarketresearch.com/product/personal-finance-apps-market/)
- [Financial Models Lab — Personal Finance App Startup Costs](https://financialmodelslab.com/blogs/startup-costs/personal-finance-management-apps)
- [Eightx — Average Subscription Churn Rate by Category 2026](https://eightx.co/blog/average-subscription-churn-rate-by-category)
- [mean.ceo — Open Source Monetization Trends, julho 2026](https://blog.mean.ceo/open-source-monetization-trends-july-2026/)
- [DEV Community — Open Source Software Monetization in 2026](https://dev.to/zny10289/open-source-software-monetization-how-developers-are-actually-making-money-in-2026-4ddh)
