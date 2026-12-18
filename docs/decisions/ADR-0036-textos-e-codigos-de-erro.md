# ADR-0036 — Textos do utilizador num catálogo em português e erros de validação com código

| Campo | Valor |
| --- | --- |
| **Estado** | Proposto |
| **Data** | 2026-12-18 |
| **Gate** | — (não está ligado a um Gate do roadmap) |
| **Aprovador** | Proprietário. **Aceitação deste ADR: pendente** |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

Os textos que o utilizador lê estão espalhados pelo código. Há três problemas
observados no repositório, a 18/12/2026:

- **Frontend.** Cerca de 72 pontos mostram erros ou textos da API diretamente em
  formulários e páginas. Não há um sítio único onde se veja ou revise o português.
- **API: mensagens por omissão.** Vários DTOs usam o `class-validator` sem mensagem
  própria. O utilizador recebe frases em inglês, como «newPassword must be longer…».
- **API: agrupamento por campo.** O filtro de erros adivinhava o campo a partir da
  primeira palavra da mensagem. Uma mensagem personalizada em português ficava
  associada a um campo com o nome de uma palavra comum. Foi corrigido ao nível do
  `ValidationPipe` (ver Decisão, ponto 3), em branch própria, sem PR ainda.

Restrições aplicáveis:

- O AGENTS.md exige aprovação para adicionar dependências estruturais, incluindo
  bibliotecas de estado e de interface.
- A aplicação é mantida por uma única pessoa. Qualquer camada nova tem de ser
  mantida durante anos.
- O português é a língua de origem. Outras línguas são evolução futura, mas o
  catálogo deve permitir acrescentá-las sem reescrever o código.

O que não se sabe: se haverá uma segunda língua, e quando. A decisão não depende
disso, mas a escolha de ferramenta sim.

## Decisão

1. **Catálogo de textos do frontend.** Os textos visíveis ao utilizador ficam num
   catálogo em português europeu, em ficheiros JSON organizados por área (por
   exemplo `pt-PT/transacoes.json`). Cada texto tem uma chave estável, em inglês,
   em notação pontuada (`transactions.form.amount.required`). Os componentes
   recebem o texto por essa chave, através de uma função pequena e local, sem
   biblioteca de internacionalização nesta fase.

2. **Verificação de textos fixos.** Um teste automático falha quando um componente
   de interface contém texto em português escrito diretamente no código, fora do
   catálogo. A regra aplica-se aos ficheiros novos e aos alterados, para que a dívida
   atual não bloqueie o trabalho. A lista de exceções fica explícita e pequena.

3. **Erros de validação com campo e código.** A API devolve, para cada erro de
   validação, o campo, um código estável e os parâmetros (por exemplo
   `VALIDATION_LENGTH_MIN` com `{ min: 12 }`). A mensagem em português é do cliente.
   A mensagem por omissão do `class-validator` deixa de ser devolvida ao utilizador.
   O campo é indicado pelo `ValidationPipe`, e não deduzido do texto. A forma do
   `errors` por campo mantém-se.

4. **Ordem de entrega.** Primeiro o catálogo e os erros por campo nos formulários
   que já os usam; depois os restantes formulários, em PRs pequenos por área; por
   último, os DTOs sem mensagem própria, com os códigos.

## Alternativas consideradas

### Alternativa A — biblioteca de internacionalização desde já

Adotar uma biblioteca como `react-i18next`, com formatação e plurais completos.

Recusada por agora: é uma dependência estrutural, exige aprovação explícita, e o
projeto precisa hoje de um único idioma. Fica reavaliada quando houver uma segunda
língua aprovada (ver «Quando reconsiderar»). A migração do catálogo para uma
biblioteca é mecânica, porque as chaves já são as mesmas.

### Alternativa B — textos no código, traduzir depois

Manter as frases nos componentes e extraí-las mais tarde.

Recusada: a extração posterior é mais cara do que a organização desde já, e a
verificação do ponto 2 não é possível sem um sítio único para os textos.

### Alternativa C — o servidor traduz as mensagens

O servidor devolve texto já traduzido.

Recusada: o servidor passaria a conhecer a língua de cada utilizador e a
apresentação, o que mistura responsabilidades. Com códigos, o cliente decide.

## Consequências

### Positivas

- Um sítio único para rever o português, com revisão possível por quem não é
  programador.
- Os erros de validação deixam de depender da redação de cada DTO.
- Acrescentar uma língua passa a ser copiar o catálogo e traduzir.

### Negativas

- Um contrato novo: a API passa a devolver códigos além do texto por campo. Clientes
  antigos continuam a ler o `errors` por campo, mas as mensagens mudam de texto.
- Trabalho inicial de extração em cerca de 72 pontos e em dezenas de DTOs. Não é
  curto, e é a parte mais cara da decisão.
- Um teste de textos fixos pode dar falsos positivos (números, siglas, nomes
  próprios). Exige lista de exceções mantida à mão.

### Riscos aceites

- Até a extração estar completa, haverá textos fora do catálogo. A regra do ponto 2
  impede que aumentem, mas não os remove sozinha.
- Se a tradução para outra língua for pedida antes de o catálogo estar completo, o
  trabalho de extração tem de ser retomado. Aceita-se, porque a alternativa é pior.

## Quando reconsiderar

- Quando for aprovada uma segunda língua. Nesse momento avalia-se a Alternativa A.
- Se a lista de exceções do teste de textos fixos crescer para mais de metade dos
  casos verificados, a regra não está a servir e deve ser revista.
- Se um cliente de IA ou outra integração precisar de mensagens em texto e não
  conseguir usar códigos, revê-se o ponto 3.
