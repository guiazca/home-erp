# Achados — segurança e isolamento (SEC)

Fonte: auditor independente; SEC-001 reverificada pela coordenação; **reauditoria
independente concluída** em 26/11 (secção abaixo). Relatório integral do 1.º auditor (escrito com um contorno de
restrição, incidente I-1):
[relatorio-do-auditor.md](../evidence/security/relatorio-do-auditor.md).

| ID | G | Estado | Defeito |
| --- | --- | --- | --- |
| [SEC-001](../P0-SEC-001.md) | **P0** | Confirmado (auditor + coordenação). **Correção em branch, reauditada** e validada em arm64 e amd64 emulado | Pedido sem autenticação derruba a API e repõe o limite de login |
| SEC-002 | P2 | Confirmado | Byte NUL em texto livre → 500; em desenvolvimento expõe caminhos e erro da base (em produção é redigido) |
| SEC-003 | P2 | Confirmado pelo auditor | A imagem da API leva dependências de desenvolvimento (~467 MB): `pnpm prune --prod … \|\| true` esconde a falha |
| SEC-004 | **P2** (era P3) | Confirmado pelos dois auditores | Só o `backup-agent` tem `mem_limit`/`pids_limit`. O invariante I12 exige «limites de recursos definidos»: por contrariar uma regra escrita, a coordenação adota o P2 do reauditor |

**Sem violação encontrada nos testes feitos (não prova ausência):** inventário de
155 rotas com matriz anónimo/outro agregado/só leitura/revogado/membro/admin;
168 substituições de ids aninhados; oráculo SQL de pertença em 65 relações com 0
violações; CSRF (outra origem e `null` recusados); SQL parametrizado; atribuição
em massa; sessões (expiração, revogação, rotação); erros redigidos em produção;
Swagger e `/system/version` fechados; limite de login no código atual contra
cabeçalhos falsificados, IPv4 mapeado, rajadas e variantes de caminho através do
nginx (não contra reinícios: ver SEC-001).

**Dependências (produção, 15 avisos à partida):** `body-parser` explorável =
SEC-001. `proxy-addr` (crítico): **não aplicável** à configuração
`loopback,uniquelocal` (400 mil+ endereços com semente, 0 confianças falsas, com
controlo positivo). `multer`, `qs`, `js-yaml`, `deepmerge-ts`, `effect`: não
alcançáveis, por análise dos caminhos de código. Depois da correção da SEC-001:
14 avisos (1 crítico, 7 altos, 5 moderados, 1 baixo); os de `body-parser`
desaparecem. **Nenhum outro foi corrigido.**

**Não testado:** XSS no browser (só análise: sem `dangerouslySetInnerHTML` nem
`href` do utilizador), injeção de fórmulas em CSV ao vivo (só código), memória do
limitador sob ataque prolongado, ataque distribuído (limite do ADR-0020).

## Reauditoria independente (XSEC, 26/11)

Instrumentos em [`evidence/xsec/`](../evidence/xsec/) (5 ficheiros fora do git
pelo secret scan, [lista](../evidence/README.md)).

**SEC-001 e a correção**
- No commit auditado: **45 mortes em 331 variantes** deterministas (só gzip), e
  morte através do nginx 0.3.0 real; o limite de login voltou a zero.
- Com a correção: **0 mortes em 2647 pedidos**, em `production` e `development`
  (sementes 20261126 e 777); pelo nginx, 415 e nenhum reinício. Integridade do
  lockfile conferida com o registo npm.
- Persistência (2.ª branch): 35/35 unitários e 4/4 de integração; 8 avaliadas e
  4 recusadas em rajada; **`kill -9` a meio: 5 + 3 = 8 no total**; sucesso e
  falhas em simultâneo corretos; arranque com 50 018 linhas em ~930 ms. Numa
  falha da base **nunca avalia sem gravar**, mas o pedido fica à espera: não há
  tempo-limite próprio.
- **XSEC-005 (limitação confirmada):** duas instâncias sobre a mesma base avaliam
  16 em vez de 8. O ADR-0025 já declara que supõe uma instância; convém dizer que
  o excesso cresce com o número de instâncias.
- **Não executado:** restauro com a tabela `credential_failures` feito pelo
  reauditor (a coordenação correu a suite de backup, 161/161, e a atualização com
  restauro e rollback, 86/86, mas **nenhuma delas verifica o conteúdo dos
  contadores depois do restauro**).

### XSEC-007 (P3) — A regra do nginx deixa passar `Content-Encoding: 0`
- **Estado:** confirmado pelo reauditor (1 em 3051 variantes); não repetido pela coordenação. **Causa:** no nginx, `if` trata a cadeia `0` como falsa.
- **Impacto:** nenhum encontrado — o `body-parser`, mesmo vulnerável, responde 415 a esse valor. Mas a frase do documento 24 («recusa qualquer pedido que traga `Content-Encoding`») **não é literalmente verdadeira**.
- **Corrigida (26/11), por autorização do proprietário dentro da exceção SEC-001.** Regra: `if ($http_content_encoding != "")`. Commits `466188a` (1.ª branch) e `9c2b237` (2.ª, por `cherry-pick`); **sem merge nem push**.
  - Teste primeiro: com a regra antiga, 3 testes de configuração falham; com a nova, `test:release` 18/18.
  - nginx 1.28 real, configuração do produto e da contenção, 15 casos ([antes](../evidence/coord/evidence/xsec007/before.txt) / [depois](../evidence/coord/evidence/xsec007/after.txt)): antes, `0` chegava à API (também em minúsculas, sem espaço e com espaços à volta); depois, **415**. Sem cabeçalho e com cabeçalho vazio continuam a passar; o `body-parser` lê o vazio como `identity`.
  - O teste de regressão no repositório é **estático** (texto da configuração); a prova de comportamento é o ensaio com contentores, que o CI não corre.
  - O `verify.sh` **não distingue** a versão antiga da nova (a API também responde 415 a `0`); o documento 24 passa a mandar confirmar o ficheiro.
  - **Revalidação (27/11, 00:06–00:13), com as imagens `web` reconstruídas** ([saídas](../evidence/coord/evidence/xsec007/)):
    - Contenção numa stack 0.3.0, passo a passo do documento 24: antes `EXPOSTO`; depois `CONTIDO`; `0` recusado **pelo nginx** (antes respondia a API); contentor da API inalterado; 15 + 40 ataques, **0 reinícios**; mantém-se após reiniciar o `web`; uso legítimo OK; **17/17 rotas da 0.3.0** no browser (ver I-23), sem 415 nem 5xx, 0 ligações fora do loopback em 18 amostragens; reversão volta a `EXPOSTO`. O `verify.sh` da mitigação do login diz `PROTEGIDO`, **o que não exclui a BKP-005**.
    - **2.ª branch em amd64 emulado** e em arm64: SEC-001 não reproduzida (10/10 direta e 10/10 pelo nginx), 40 ataques sem mortes, 0 reinícios por falha, 21 migrations com `credential_failures`, **8 palavras-passe avaliadas em 4 reinícios**. Controlo, 1.ª branch em amd64: **40**. Os «kill» deste ensaio podem contar só como reinícios; o `kill -9` real a meio é o do reauditor.
  - **Revisão independente (XCR, 27/11):** **regra aprovada** nos dois ficheiros (22 variantes do cabeçalho em 5 destinos, nginx 1.28 real com stub; pedidos normais intactos; cabeçalho vazio ou só com espaços passa e o `body-parser` 2.3.0 e 2.4.0 lê-o como sem compressão). O teste deteta a remoção e o regresso à forma antiga (10 de 12 mutações; escapam um segundo `server` sem a regra e um `rewrite … break` anterior, situações que hoje não existem). Não usou a imagem `nginx-unprivileged` nem a API completa. O limite de login por caminho ficou **fora do âmbito**, por escrito.
  - **Por fazer:** `linux/amd64` em **hardware real**.

### XCR-001 (P3) — O procedimento de atualização da contenção não carregava a regra nova
- **Origem:** erro da coordenação no documento 24, ao documentar a XSEC-007. Encontrado pela revisão independente (3/3) e **reproduzido pela coordenação**.
- **Defeito:** depois de copiar o `nginx.conf` novo, o `up -d --no-deps web` documentado **não recria o `web`** (o Compose não o faz só porque um ficheiro montado mudou). O nginx continuava com a regra antiga, e o `grep` ao ficheiro e o `verify.sh` davam falsa confirmação.
- **Corrigido (27/11), dentro da exceção SEC-001** (instruções de contenção) e da autorização da XSEC-007: o comando passa a ter `--force-recreate` e há uma prova ao nginx **em execução** (`Content-Encoding: 0` em `/healthz`: 415 com a regra atual, 200 com a antiga). Commits `70e8d92` e `0756596`, **locais, sem push nem merge**.
- **Verificação:** teste novo primeiro a falhar, depois `test:release` 19/19 nas duas branches; a reprodução do revisor passa de presente a **ausente**; numa stack de dois serviços, o `web` é recriado e o contentor `api` **mantém-se** ([saídas](../evidence/coord/evidence/xcr001/)). O `verify.sh` não foi alterado (juntar-lhe a prova é uma melhoria possível).
- **Para o proprietário:** a branch publicada em `origin` tem a versão **antiga** do procedimento. Quem tiver aplicado a primeira regra deve seguir a versão nova.
- **Atualização (27/11, fecho):** as branches publicadas têm agora a versão nova
  (`70e8d92`, `0756596`). A frase anterior, e as referências acima a commits
  «locais» ou «sem push», descrevem o estado antes do push. **Continua sem merge.**

**Revisão cruzada dos outros achados**
- SEC-002 reproduzida (XSEC-006). SEC-003 reproduzida (XSEC-003), com a causa
  isolada: o `pnpm prune --prod --filter …` falha com «Unknown option:
  'recursive'». SEC-004 confirmada (XSEC-004).
- Isolamento: 37/37 verificações em 146 rotas. **Limite:** usou o
  `smoke-test-isolation.mjs` **do repositório**, executado por ele em base nova, e
  não um instrumento próprio. A matriz própria é só a do 1.º auditor.
- `proxy-addr`: não aplicável, confirmado por leitura do código da biblioteca.

### XSEC-002 — é a BKP-005, não é um achado novo
O reauditor obteve 12/12 tentativas avaliadas através do nginx com a mitigação da
0.3.0, usando outra escrita do caminho. A causa é a mesma da
[BKP-005](backup.md): **conta como um só defeito (P0)**; o P1 do relatório dele
não se soma.

**Proveniência, para não se sobrestimar:** o pedido da coordenação, escrito no
início do bloco, **já lhe indicava o mecanismo** (barra invertida e `#`), pedia
outras variantes e continha a regra candidata. O relatório dele não o diz.
Portanto **não é uma reprodução independente às cegas**; é uma execução separada,
com uma escrita diferente. **Decisão do proprietário (26/11, 3.ª ronda):** aceite
como **evidência complementar de reprodução orientada**, e só isso. Ver o incidente I-19 no
[registo](../02-registo-de-execucoes.md#incidentes-e-desvios). A regra candidata
fechou as variantes que ele testou; **não prova que não haja outras**.
