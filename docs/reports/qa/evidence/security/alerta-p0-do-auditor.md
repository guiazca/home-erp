# P0-ALERT — SEC-001: unauthenticated remote DoS kills the API process (body-parser 2.3.0)

**Confirmado e reproduzido, 10 de 10 execuções**, commit 71db752 (branch
docs/qa-001-deep-audit), API a correr `node dist/main.js` (mesmo código em
desenvolvimento e na imagem de produção `deploy/Dockerfile.api`).

## Resumo
Um único pedido HTTP, sem sessão, sem conta, para **qualquer rota** que aceite
corpo (`POST /api/v1/<qualquer-coisa>`), com `Content-Encoding: gzip` e um
corpo = (frame gzip válido) + 4 bytes NUL + mais dados enviados na mesma
ligação TCP, termina o processo Node com uma excepção não apanhada
(`Unhandled 'error' event ... Z_DATA_ERROR`). O processo morre; não responde
a mais nenhum pedido (confirmado contra `/api/v1/maintenance`, que funciona
mesmo durante um restauro). `docker compose`/systemd reiniciam o contentor,
mas durante o reinício a aplicação fica indisponível para toda a família, e o
ataque repete-se com um pedido por segundo.

É o `GHSA-27r3-jxmh-p828` (`body-parser` 2.3.0, listado no `audit-prod.json`
do coordenador como **high**, não crítico — mas a classificação "high" do
advisory subestima o impacto real neste serviço: aqui derruba o processo
inteiro, não só o pedido).

## Porque é P0
- Não autenticado (nenhuma conta necessária).
- Produz indisponibilidade total do ERP (dados financeiros e, no roadmap,
  médicos) com um único pedido, repetível indefinidamente.
- Reproduzido tanto diretamente na API como teria de atravessar o nginx de
  produção: `deploy/nginx.conf` faz `proxy_pass` do corpo tal como chega,
  sem descomprimir nem validar `Content-Encoding` — o nginx não é mitigação.
- **Presente em TODAS as versões**: 0.2.0, 0.3.0 e a `main` (`pnpm-lock.yaml`
  trava `body-parser@2.3.0` nas três). O P0 de rate-limit de login documentado
  pelo proprietário não cobre isto: este ataque não passa por login nem por
  qualquer limite de tentativas, porque não verifica nenhuma credencial.

## Reprodução
`$SP/agents/security/repro/SEC-001.mjs <base-url>` — autocontido, base de
dados vazia é suficiente (nem precisa de existir utilizador). Exit 1 = defeito
presente. Testado contra a minha própria instância (porta 3345, base de dados
`sec_repro`), nunca contra `home-erp-postgres` nem qualquer alvo fora de
127.0.0.1.

## Evidência
- `$SP/agents/security/evidence/SEC-001-direct.txt` — 10/10 execuções, processo
  morre sempre.
- `$SP/agents/security/evidence/SEC-001-crash-log.txt` — stack trace do
  processo (sem segredos; é só `Unhandled 'error' event` do zlib).
- `$SP/agents/security/evidence/gzip-crash-v3.txt`,
  `gzip-crash-chunked.txt`, `gzip-crash.txt` — tentativas anteriores que NÃO
  reproduziram (corpo inteiro numa só escrita TCP), até se descobrir a forma
  exata do gatilho (preenchimento NUL + escrita em partes separadas).

## Recomendação
Atualizar `body-parser` para ≥ 2.4.0 (ou ≥ 1.20.9 na linha 1.x) — correção
publicada pelo mantenedor para este CVE. É uma dependência transitiva de
`@nestjs/platform-express` → `express` → `body-parser`; pode exigir um
`pnpm.overrides` até a cadeia de pacotes publicar a versão corrigida. Isto é
uma decisão de dependências e vai além do âmbito desta auditoria (fase 1 =
só auditoria); reporto para o proprietário decidir e aplicar.
