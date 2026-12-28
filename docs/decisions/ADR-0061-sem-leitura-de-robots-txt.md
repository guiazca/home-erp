# ADR-0061 — O Seguidor de preços deixa de ler o `robots.txt`

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (28/12/2026), por decisão do proprietário. Substitui os pontos do ADR-0053 indicados abaixo. |
| **Data** | 2026-12-28 |
| **Gate** | 5C (Seguidor de preços) |
| **Aprovador** | Proprietário, 28/12/2026, em mensagem direta: "eu decido que não quero ler robot.txt". |
| **Substitui** | [ADR-0053](ADR-0053-seguidor-de-precos.md), ponto 6, marca "`robots.txt` lido e cacheado por domínio, com `Disallow` respeitado", e ponto 11, primeiro e segundo itens (`robots.txt` respeitado; loja desativada por proibição nos termos). |
| **Substituído por** | — |
| **Relacionado** | [ADR-0053](ADR-0053-seguidor-de-precos.md), [ADR-0056](ADR-0056-escrita-mcp-historico-de-precos.md), [issue #26](https://github.com/guiazca/home-erp/issues/26) |

## Contexto

O ADR-0053 exige que o servidor leia o `robots.txt` de cada domínio, respeite `Disallow` para o token do projeto e desative uma loja quando os termos proíbem a leitura automatizada. A verificação manual de lojas (`docs/operations/27-seguidor-de-precos-lojas.md`) ficou bloqueada sem essa leitura.

O proprietário decidiu que o servidor não deve ler o `robots.txt`. A decisão altera uma regra de um ADR aceite, por isso fica registada aqui e não apenas no código, como o AGENTS.md exige para decisões estruturais.

## Decisão

1. **O servidor não pede nem lê o `robots.txt`** de nenhum domínio, e por isso não aplica `Disallow`. Esta regra substitui a marca do ponto 6 do ADR-0053.
2. **A aplicação não verifica os termos de uso das lojas** nem desativa uma loja por proibição nos termos. Substitui os primeiros dois itens do ponto 11 do ADR-0053. O estado de cada loja continua a ser `ativo`, `limitado` ou `desativado`, com motivo, mas o motivo deixa de incluir o `robots.txt` ou os termos.
3. **Mantêm-se todas as outras regras do ADR-0053**, sem alteração:
   - apenas `http` e `https`, nas portas 80 e 443, sem credenciais no URL;
   - recusa de endereços privados, de loopback, de ligação local e de metadados, também depois de resolução DNS e de redirecionamentos;
   - no máximo 3 redirecionamentos, timeout de 10 segundos e corpo de até 2 MB;
   - `User-Agent` identificável do projeto, sem fingir ser um browser;
   - limite de frequência por domínio;
   - nenhum cookie, credencial ou cabeçalho de sessão do utilizador;
   - CAPTCHA, autenticação exigida ou desafio de controlo de acesso param a leitura e ficam registados. Não se resolvem nem se contornam.
4. **A IA não usa o servidor para ler lojas.** A escrita pelo MCP (ADR-0056) continua a ser a única forma de a IA gravar preços, e não muda com esta decisão.

## Consequências

- **Positivas:** o sistema deixa de depender de uma verificação manual por loja. Uma loja com página pública pode ser lida sem passos prévios.
- **Negativas:** o sistema pode ler páginas que o site proíbe no `robots.txt`. O risco de termos de uso e de relação com a loja fica com o proprietário, que o aceitou nesta decisão. Um site pode bloquear o endereço do servidor se detetar leituras contra a sua política.
- **Sem alteração de código neste ADR.** A remoção da leitura do `robots.txt` no código (`extraction/robots.ts` e a sua ligação ao `fetcher`) é um PR separado, com testes, aberto só depois deste ADR.

## Alternativas consideradas

- **Manter o `robots.txt` e ignorar só caminhos específicos.** Recusada pelo proprietário.
- **Ler o `robots.txt` só para registo, sem o aplicar.** Não resolve a dúvida de fundo e mantém o custo de verificação.
