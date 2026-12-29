# ADR-0053 — Seguidor de preços: extração por dados públicos, controlos de rede e limites de loja

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-12-24 |
| **Gate** | 5C (aberto pelo proprietário, exceção ao congelamento funcional limitada a esta aplicação) |
| **Aprovador** | Proprietário, mensagem de 24/12/2026 |
| **Substitui** | — |
| **Substituído por** | [ADR-0061](ADR-0061-sem-leitura-de-robots-txt.md), só a leitura do `robots.txt` e a verificação dos termos (pontos 6 e 11, em parte) |
| **Relacionado** | [ADR-0052](ADR-0052-estrutura-multi-aplicacoes.md) (estrutura, chave `price-tracking`), [issue #26](https://github.com/guiazca/home-erp/issues/26) (origem), [issue #34](https://github.com/guiazca/home-erp/issues/34) (jogos, continua no backlog) |

## Contexto

O proprietário quer uma ferramenta gratuita, open source e self-hosted para acompanhar
o preço de produtos em lojas europeias e chinesas, incluindo o AliExpress. Pediu
adicionar produtos por URL, extrair nome, imagem, preço, moeda e disponibilidade,
guardar histórico, definir preços-alvo e enviar notificações.

O [ADR-0052](ADR-0052-estrutura-multi-aplicacoes.md) já fixou onde vive a aplicação:
`apps/api/src/modules/price-tracking/`, esquema `price_tracking`, `household_id` em
todas as tabelas privadas e tarefas em `jobs/`.

Restrições que continuam válidas:

- A [invariante I11](../constitution/03-security-invariants.md) mantém a superfície de
  rede mínima. Os pedidos de saída passam a existir, e ficam confinados a esta
  aplicação.
- O [ADR-0013](ADR-0013-decimal-money.md) proíbe dinheiro em `float`.
- O [ADR-0011](ADR-0011-postgres-outbox-worker.md) e o ponto 8 do ADR-0052 mandam que
  trabalho externo e agendado corra no worker, nunca dentro de um pedido HTTP.

Não se sabe, nesta data, se cada loja-alvo permite leitura automatizada das suas
páginas públicas. Desde a alteração de 27/12/2026 (ponto 11), essa verificação deixa de
ser um pré-requisito manual por loja: é feita em tempo de execução, pedido a pedido.

## Decisão

1. **O Gate 5C está aberto** para a aplicação `price-tracking`. A exceção não altera o
   congelamento para o resto do Home ERP nem a meta da 1.0.0.
2. **Gratuito e self-hosted.** Sem serviços pagos de extração, sem afiliados
   obrigatórios e sem conta de terceiros para o funcionamento básico.
3. **Ordem de extração:**
   1. API oficial, quando existir, for adequada e os termos permitirem;
   2. dados estruturados públicos: JSON-LD com `schema.org/Product` e `Offer`;
   3. metadados públicos (`og:*`, `product:price:*`, `itemprop`);
   4. HTML público, só quando (2) e (3) falharem e a loja o permitir.
   Esta fase implementa (2) e (3). (1) e (4) entram por adaptador próprio, com
   verificação de termos registada.
4. **Adaptadores por loja.** Cada loja é um adaptador com identificador, domínios
   reconhecidos e estado (`ativo`, `limitado`, `desativado`) e motivo quando não está
   `ativo`. O núcleo não conhece nenhuma loja.
5. **Impedimentos documentados, não contornados.** CAPTCHA, autenticação exigida,
   desafio de controlo de acesso, `Disallow` ou proibição nos termos colocam o
   adaptador em `limitado` ou `desativado`, com a data e o motivo. O sistema não
   resolve CAPTCHAs, não usa credenciais de terceiros, não rotaciona identidades nem
   contorna bloqueios. As restantes lojas continuam a funcionar.
6. **Controlos de rede em todo o pedido de saída:**
   - apenas `http` e `https`, nas portas 80 e 443, sem credenciais no URL;
   - endereços privados, de loopback, de ligação local, de metadados e nomes sem
     domínio público recusados, também depois de resolução DNS e de
     redireccionamentos (a função `validateTargetUrl` cobre o URL digitado; o
     `fetcher` repete a verificação no endereço resolvido);
   - no máximo 3 redireccionamentos, timeout de 10 segundos e corpo de até 2 MB;
   - `User-Agent` identificável do projeto, sem fingir ser um browser;
   - `robots.txt` lido e cacheado por domínio, com `Disallow` respeitado para o token
     do projeto;
   - limite de frequência por domínio, configurável, com valor por omissão
     conservador;
   - nenhum cookie, credencial ou cabeçalho de sessão do utilizador é enviado.
7. **Dados guardados:** URL de origem, nome, URL da imagem (a imagem não é descarregada
   por omissão), preço em `numeric` com moeda ISO 4217, disponibilidade em enumeração
   fechada, identificador do adaptador, data da verificação e motivo de falha. O
   histórico de preços é **apenas de inserção**.
8. **Notificações nesta fase: só dentro da aplicação.** E-mail, Web Push ou outro canal
   externo exigem decisão expressa, porque ligam a serviço externo, e pertencem ao
   Gate 6 ([issue #33](https://github.com/guiazca/home-erp/issues/33)). A lista de
   notificações é produzida pelo worker, com a outbox do ADR-0011.
9. **Isolamento por household** em todas as consultas, com testes negativos.
10. **Padrões do projeto:** TDD, testes de endpoints, textos em português europeu com
    chaves em `packages/i18n`, Storybook para componentes novos e execução no CI.
    Uma dependência nova (biblioteca de fila, de HTML ou de i18n) só entra com ADR
    próprio ou nota explícita no PR.

11. **Alteração de 27/12/2026 (mensagem expressa do proprietário): qualquer loja.** A
    aplicação aceita produtos de qualquer loja com página pública, sem lista prévia de
    lojas verificadas. Mantêm-se, sem exceção, as regras dos pontos 5 e 6 e as
    seguintes, aplicadas a cada pedido:
    - o `robots.txt` do domínio é lido e respeitado; um `Disallow` aplicável impede a leitura;
    - se a página ou os termos da loja proibirem leitura automatizada, a loja fica
      `desativada` com o motivo, e não é lida;
    - CAPTCHA, autenticação, desafio de controlo de acesso ou bloqueio: a leitura para e o
      motivo fica registado no adaptador. Não se contorna nada.
    A verificação de termos deixa de ser uma etapa manual anterior. O estado de cada loja
    é gerado e registado pela própria aplicação. Documentos de verificação manual em
    `docs/operations/` passam a ser apenas registo, não condição de funcionamento.

12. **Alteração de 29/12/2026: voltar a tentar uma loja `limitada`.** A aplicação continua a
    parar na primeira recusa e nunca reativa uma loja sozinha. Uma pessoa com escrita pode pedir
    uma nova tentativa no ecrã: o limite é levantado e os produtos parados voltam à fila. Uma
    nova recusa limita a loja outra vez. Uma loja `desativada` não é levantada por esta via.

## Alternativas consideradas

### A — Serviço pago de extração

Recusada. Contraria o pedido de ferramenta gratuita e self-hosted, e entrega a um
terceiro os URLs que o utilizador vigia.

### B — Extensão de browser que lê a página do utilizador

Recusada para o Gate 5C. Resolve parte dos bloqueios, mas aproxima o sistema de
contornar controlos de acesso e exige um cliente instalado em cada dispositivo.

### C — Afiliados como fonte principal

Recusada. O pedido exige que não sejam obrigatórios, e a receita de links tornaria
discutível quais preços mostrar.

### D — Parser HTML com dependência externa desde já

Recusada nesta fase. A extração por dados estruturados cobre o primeiro conjunto de
lojas com código testado e sem dependência nova. Um parser completo entra quando um
adaptador precisar dele, com decisão própria.

## Consequências

### Positivas

- O módulo entrega valor para as lojas que permitem leitura, sem esperar pelas outras.
- Cada impedimento fica registado no adaptador, com motivo e data.
- Mudanças de HTML afetam um adaptador, nunca o núcleo.

### Negativas

- A cobertura de lojas é desigual. O AliExpress pode ficar `limitado` ou `desativado`
  se os termos ou o `robots.txt` o proibirem.
- Os controlos de rede são código novo com superfície própria e precisam de revisão
  independente.
- O `robots.txt` é verificado pela aplicação, mas os termos de uma loja não se
  conseguem interpretar automaticamente com garantia: uma proibição só em texto pode
  passar despercebida.
- A extração por expressões regulares não é um parser HTML completo. É suficiente para
  dados estruturados e metadados, e falha de forma segura (devolve `null`) quando não
  reconhece o formato.

## Estado de implementação (24/12/2026)

Entregue:

- **Extração** em `apps/api/src/modules/price-tracking/extraction/`: normalização de
  preço em decimal, disponibilidade em conjunto fechado, JSON-LD e metadados,
  `robots.txt`, validação de URL e de endereços, decisão de alerta por preço-alvo e
  fetcher com verificação de DNS, redireccionamentos, limite de corpo, desafios e
  `robots.txt` em cache. O transporte e o DNS são injetados, para os testes não
  tocarem na rede.
- **Esquema `price_tracking`** em `apps/api/prisma/price-tracking.prisma`, com
  `items`, `observations` (apenas de inserção) e `alerts`, todos com `householdId`.
  A relação inversa está em `core.prisma`, uma por tabela, como o ADR-0052 pede.
- **Migration aditiva** `20261224120000_price_tracking_init`, gerada por
  `prisma migrate diff` a partir do esquema de `main`. Só contém `CREATE` e chaves
  estrangeiras. Validada com `prisma validate`.

Não entregue, e a seguir: rotas `/api/v1/price-tracking/...`, serviço que liga
extração, persistência e alertas, worker e fila de tarefas (requer ADR próprio da
biblioteca), interface, textos i18n, Storybook, e testes de integração com
PostgreSQL. **Os testes de integração não correram:** neste ambiente não há Docker
em execução nem PostgreSQL disponível, e o servidor local não arranca como root, que
o AGENTS.md proíbe. A migration ainda não foi aplicada a uma base real.

## Reversibilidade

Os adaptadores e o worker podem ser desativados sem apagar dados. O histórico fica
guardado e pode ser exportado ou removido pelo proprietário do household.
