# 08 — Revisão de segurança e controlo de acesso

Revisão defensiva por leitura de código e pelos testes locais. Não foi feito nenhum ataque nem
teste contra ambientes reais. Referência: `origin/main` em `0f8d6547`.

## 1. Autenticação

- Guard global `SessionGuard` (`apps/api/src/app.module.ts:83`; `platform/auth/session.guard.ts:57-109`):
  qualquer rota sem `@Public()` exige sessão. No módulo financeiro não existe nenhum `@Public()`.
- O conjunto de rotas públicas e o conjunto de rotas abertas a credenciais de API estão fixados por
  um teste que percorre todos os controllers por reflexão (`session.guard.spec.ts`): uma rota nova
  sem decisão explícita faz o teste falhar.
- Credenciais de API e OAuth/MCP: só o hash é guardado; só por `Bearer`; presas a um household;
  só leitura, em oito rotas marcadas com `@ApiReadOnlyAllowed()`. A única escrita possível é a
  submissão de um documento por QR para a caixa de documentos, e só com credencial emitida para isso.

## 2. Autorização e isolamento entre households

- O `householdId` vem sempre da sessão (`session.guard.ts:143-149`), nunca do cliente. Pesquisa nos
  controllers por `householdId` em DTO, `@Query`, `@Param` ou `@Body`: zero ocorrências.
- Papéis (`platform/auth/access-roles.ts`): `OWNER` e `MEMBER` escrevem; qualquer outro valor só lê.
  Aplicado no guard por método HTTP, com falha fechada. **Não há permissões por operação**: um
  `MEMBER` cancela, corrige, arquiva e confirma importações como o `OWNER`. É uma decisão de produto
  (ADR-0035) e fica registada como dúvida, não como defeito ([14](14-MISSING-FEATURES.md)).
- Visibilidade por titular: desativada pelo ADR-0050. Todos os membros veem tudo; os helpers são
  no-ops (FIN-030).
- **Varrimento das chamadas Prisma e SQL cru em `modules/finance`**: 471 chamadas; 343 com
  `householdId` no próprio argumento. As 128 restantes foram revistas: as escritas por id são
  sempre precedidas, na mesma função, de uma leitura ou bloqueio filtrado por `householdId`; as
  leituras de filhos sem `householdId` são precedidas da validação do pai. **Não foi encontrada
  nenhuma chamada explorável entre households.** Limitação: as leituras foram revistas por amostra
  dirigida, não uma a uma.
- Fragilidade sem exploração atual: `CardsService.resolveStatement`, `recalculateStatement` e
  `recalculateCard` recebem só o id; os 11 chamadores validam antes (FIN-030).
- Testes de isolamento negativo existem na integração (`import-household-isolation`,
  `global-visibility`, `dashboard-scope`, `idempotency-concurrent`, e um caso por suite nas de
  contratos, cobranças e reembolsos) e passam.

## 3. Validação de entradas e SQL

- `ValidationPipe` global com `whitelist` e `forbidNonWhitelisted`: campos desconhecidos são
  recusados com 400.
- Montantes entram como texto validado por expressão regular e nunca passam por `number`.
- Datas civis validadas (30 de fevereiro e horas com offset recusados, `shared/validation.ts:17-26`).
- Todo o SQL cru usa template com parâmetros (`$queryRaw\`…\``); zero `$queryRawUnsafe` e
  `$executeRawUnsafe` em código de produção.
- Lacunas de validação com efeito funcional, não de segurança: FIN-024 (combinação `kind`/`type` de
  conta), FIN-022 (categorias), FIN-032 (casas decimais do limite de orçamento), FIN-003 (saldo
  inicial negativo num cartão alimentação).

## 4. Ficheiros importados e exportados

- Importação: conteúdo até 1 000 000 de caracteres, 20 000 linhas físicas, 5000 linhas de extrato;
  formato decidido por assinatura; NUL, substitutos, U+FFFD e UTF-16 recusados; a chave de
  armazenamento é um UUID gerado no servidor e o nome do ficheiro nunca entra no caminho.
- Anexos: PDF, PNG e JPEG por assinatura, até 10 MiB, servidos com `Content-Disposition: attachment`
  e verificação de sha256.
- Exportação CSV: células iniciadas por `=`, `+`, `-` ou `@` neutralizadas (`reports/export-csv.ts:21-24`),
  com teste. Credenciais de API não podem exportar.
- Extração de texto de PDF sem limite explícito de descompressão; o ficheiro tem no máximo cerca de
  750 KB (FIN-016, risco menor).
- Exportações sem evento de auditoria (FIN-038).

## 5. Dados sensíveis, erros e logs

- Filtro global de erros (`platform/http/problem-details.filter.ts`): em produção o detalhe de um 500
  é genérico; a stack nunca vai para o cliente.
- Logs: uma linha por pedido com método, caminho sem query, estado e duração; erros do Prisma
  reduzidos a classe e código, porque a mensagem cita valores. Não foi encontrado nenhum log de corpo
  de pedido, token, cookie ou montante.
- **`NODE_ENV` não é validado** (`platform/config/env.ts:84-85`): ausente ou mal escrito (`prod`),
  a API devolve `exception.message` nos 500, expõe `/api/docs` e desliga `cookieSecure` por omissão.
  A imagem de produção define-o corretamente; o risco é de execuções fora dessa imagem (FIN-026).
- `GET /finance/accounts/:id` devolve a linha da base de dados, incluindo IBAN e números de conta
  completos, que o schema classifica como dados a mascarar (FIN-023).

## 6. Princípio do menor privilégio e IA

- MCP: 12 ferramentas, 11 de leitura e 1 de submissão de documento, marcada `createdByActor = 'AI'`.
  Nenhuma escreve em transações, contas ou pagamentos. A regra «a IA não escreve diretamente em
  dados financeiros» é respeitada.
- Três das ferramentas de leitura (`list_calendar`, `list_recurring_rules`, `list_investments`)
  chamam rotas sem `@ApiReadOnlyAllowed()` e devolvem sempre 403. Falha fechada, sem exposição, mas
  é funcionalidade anunciada que não funciona (FIN-008).

## 7. Idempotência como controlo

Tratada em [06](06-FINANCIAL-INTEGRITY-REVIEW.md). Do ponto de vista de segurança: as chaves têm
prefixo de household sobre um índice único global, com teste que prova que a mesma chave em dois
households não colide nem revela nada.

## 8. Segredos e configuração

`.env` não é versionado; existe `.env.example` com valores `CHANGE_ME`. O repositório tem
`pnpm secret-scan`. Não foi auditada a gestão de segredos em produção (fora do âmbito e da fronteira
definida no `AGENTS.md`).

## 9. Conclusão

Não foi encontrado nenhum acesso não autorizado a dados financeiros nem fuga entre households. Os
controlos críticos estão no backend. As issues desta área são de endurecimento: FIN-026, FIN-023,
FIN-008, FIN-021 (trilho de auditoria alterável na base de dados) e FIN-030.
