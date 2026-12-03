# Plano de remediação para a 1.0.0

**Estado (27/11/2026):** plano **proposto** no seu detalhe (agrupamento, ordem e
direções). O proprietário autorizou a transição para a remediação e o **início da
REM-001, com a primeira onda**, dando prioridade a backups, restauro e P0.

| Pacotes | Autorização |
| --- | --- |
| **R1.2, R1.3, R1.4, R1.5, R1.9** (REM-001 na onda 1) | **Autorizados** a iniciar |
| R2.1 (REM-002, só testes; este plano punha-o na onda 1) | **Por confirmar:** não é REM-001 |
| R1.6 a R1.8 (REM-001, onda 5) e todos os outros pacotes das ondas 2 a 5 | **Por autorizar** |

Cada PR de remediação precisa de aprovação para ser integrado. A
[lista da rotina diária](#rotina) segue a missão da rotina. **Avaliação intermédia
a 15/12** para decidir se a data de 31/12 se mantém.

**Base:** [catálogo QA-001](../reports/qa/catalogo-de-defeitos.md) e
[achados](../reports/qa/achados/), observados em `71db752`. **Cada defeito
reconfirma-se na base atual antes de ser corrigido.** Regras de trabalho:
[Engineering Standard](../engineering/01-engineering-standard.md).
Decisões: [lista por prioridade](../reports/eng-001/decisoes-pendentes.md).

**Natureza do agrupamento.** As causas comuns e os ficheiros vêm dos achados, da
leitura dirigida do código e das «causas comuns» do catálogo. **Não estão provados
por correções:** um pacote pode dividir-se, e uma correção pode não fechar todos os
seus identificadores. Cada identificador só fecha com a **sua** reprodução a dar
«ausente».

## Validação orientada à cobertura

Cada defeito num pacote de trabalho é validado por **cobertura demonstrada dos
seus critérios de aceitação**, não por ferramenta ou camada técnica. O plano
das ondas especifica quais defeitos são trabalhados juntos (causa comum,
ficheiros partilhados, método de reprodução), mas a validação de cada defeito
é determinada pelos critérios que ainda carecem de cobertura.

**Exemplo:**
- Um bug de cálculo financeiro (R3) é totalmente validado por testes de
  integração que verificam a correção do cálculo e o seu impacto no livro.
- A apresentação desse resultado na UI é um critério separado; se testes de
  componente a cobrem, nenhuma testagem em browser é necessária.
- Se um critério como "tratamento de erro em modo offline" não está coberto
  por nenhum teste, adiciona-se ao âmbito do defeito e valida-se no ambiente
  relevante (componente, E2E ou browser).

## Resumo

126 defeitos de produto confirmados (um deles, a SEC-001, corrigido só em
branch), 2 suspeitas e 15 achados de testes e CI **não são 143 soluções**:
agrupam-se em pacotes de trabalho com a mesma causa, os mesmos ficheiros ou o
mesmo método de prova. Cada identificador está **num só** pacote (verificado por
guião contra o catálogo). † marca suspeitas por leitura de código, a confirmar
antes de corrigir.

**Validação aplicada retroativamente:** Aproveitar evidências existentes quando
suficientes. Não repetir testes que já demonstram integralmente a correção.
Atualizar o catálogo com o encerramento do UI-020 (PR #140 integrado).

| Frente | Pacotes | P0 | P1 | P2 | P3 | Produto | Suspeitas | TST | PR previstos |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| REM-001 | 9 | 6 | 6 | 6 | 5 | 23 | 1 | 9 | 16–18 |
| REM-002 | 13 | 0 | 16 | 39 | 27 | 82 | 1 | 4 | 32–33 |
| REM-003 | 6 | 0 | 0 | 13 | 8 | 21 | 0 | 2 | 20–20 |
| **Total** | **28** | **6** | **22** | **58** | **40** | **126** | **2** | **15** | **68–71** |

«PR previstos» é uma divisão proposta, para dimensionar revisões. **Não é uma
estimativa de tempo.** Não há base para estimar o esforço, e **não se deve presumir
que tudo cabe até 31/12/2026.**

- **REM-001** — segurança, backups, restauro, CI e todos os P0.
- **REM-002** — integridade financeira, importações, atomicidade, idempotência e os
  restantes P1.
- **REM-003** — estabilização, interface, acessibilidade, desempenho e o resto.

## Ordem proposta

| Onda | Em série | Em paralelo | Só abre quando |
| --- | --- | --- | --- |
| **0 — Base** | [#35](https://github.com/guiazca/home-erp/pull/35) → [#36](https://github.com/guiazca/home-erp/pull/36) → [#37](https://github.com/guiazca/home-erp/pull/37) → PR da ENG-001 | — | aprovação de cada PR |
| **1 — Recuperação** | R1.2 → R1.3 → R1.4 | R1.5; R1.9; **R2.1** (só testes) | D4, D6, D7; DE-1 a DE-3 |
| **2 — P1 pequenos e isolados** | XIMP-001 (parte de R2.8), FIN-004 (R2.11), UI-002 (R2.9), UI-019 (R2.13) | UI-001 vai em R1.5 | D8, D11, D12 |
| **3 — Dinheiro e importação** | R2.2 → R2.4; R2.6 → R2.7 → resto de R2.8 | as duas séries entre si **até à primeira migration** | R2.1 integrado; D9, D14; DE-5, DE-7, DE-9 a DE-11 |
| **4 — Restantes graves** | R2.3, depois R2.5 | R2.9, R2.10, R2.11, R2.12 conforme as [zonas](#zonas) | D10; DE-6, DE-8, DE-12, DE-13 |
| **5 — Estabilização** | R3.1 → R3.2 | R3.3 a R3.6; R1.6 a R1.8 | D13, D15 |
| **Final** | [QA-002](../reports/eng-001/qa-002-criterios.md) | — | ondas fechadas ou riscos aceites |

- A onda 2 pode andar em paralelo com a 1: não toca em backup nem em restauro.
- A **onda 1 é a que protege os dados**.
- **Cada onda fecha com auditoria incremental** (secção 11 do Standard).
- **Limite de trabalho em curso (proposto):** no máximo **2 PR de produto** à espera
  de aprovação, mais os da rotina (máximo 3). O gargalo é a revisão por uma pessoa.
- Se o prazo apertar, **adia-se a publicação, não se baixam os critérios**. O que
  se pode adiar por decisão escrita são P2 e P3, um a um (D15, C-22).

<a id="zonas"></a>
## Zonas de colisão

Dois pacotes com a mesma zona **não têm PR abertos ao mesmo tempo**.

| Zona | Ficheiros | Pacotes |
| --- | --- | --- |
| Z1 | `imports.service.ts` | R2.6, R2.7, R2.8, R3.5 |
| Z2 | `transactions.service.ts` | R2.2, R2.4, R2.10, R2.11 |
| Z3 | `recurring.service.ts` | R2.2, R2.5 |
| Z4 | `apps/web/src/lib/api.ts` | R1.5, R2.4, R3.1 |
| Z5 | `TransactionsPage.tsx` | R2.4, R2.9, R2.11, R3.3 |
| Z6 | `ImportPage.tsx` | R2.4, R2.8, R3.3 |
| Z7 | `deploy/scripts/`, `apps/backup-agent/` | R1.2, R1.3, R1.4, R1.6, R1.7 |
| Z8 | `schema.prisma` e migrations | R2.2, R2.4, R2.5, R2.7, R2.8 (e o ADR-0025) |
| Z9 | `deploy/nginx.conf` | R1.1, R1.5 |
| Z10 | `compose.prod.yaml` | R1.6, R1.8 |
| Z11 | `01-current-state.md`, `CHANGELOG.md` | todos (ver Standard, secção 7) |

R2.3 toca em muitos serviços: faz-se **sozinho**.

**Migrations:** uma de cada vez, aditivas, testadas contra a versão anterior com
dados. Cada migration torna os backups anteriores «de esquema antigo» no restauro;
por isso a cadeia de restauro (onda 1) vem **antes** da primeira.

<a id="rotina"></a>
## Lista de elegíveis para a rotina diária

Versão da lista: FUNC-2026-12-02

**Só estes lotes, por esta ordem** (ordem do proprietário de 28/11). A rotina lê
esta lista quando o plano estiver na `main`. Um lote por execução; todas as
condições do [*prompt*](../operations/04-rotina-diaria.md) continuam a
aplicar-se. «Parte» quer dizer que o identificador **não fecha** com o lote.

| Lote | Funcionalidade e causa | Defeitos | Ficheiros permitidos | Prova na cloud |
| --- | --- | --- | --- | --- |
| UI-020 (resto) | Datas e decimais fora do formato português nos ecrãs de cópias de segurança e de entrada (`toFixed` e ponto decimal) | UI-020 | `apps/web/src/pages/BackupPage.tsx`, `apps/web/src/pages/InboxPage.tsx` e os testes de `apps/web/src/` que tocam nestes ecrãs | Teste que falha na `main` antes da correção e passa depois, na interface |
| UI-023 | Token de convite com formato inválido em `/#convite=` é descartado sem aviso: `inviteFromUrl` devolve `null` e o ecrã mostra o início de sessão normal. Só aviso; sem mudar o fluxo de convite | UI-023 | `apps/web/src/pages/LoginPage.tsx` e `apps/web/src/pages/LoginPage.test.tsx` | Teste que falha na `main` (token inválido sem aviso) e passa depois, sem browser |
| UI-014 (parte) | Mensagem de erro do início de sessão sem associação aos campos (`aria-describedby` e `aria-invalid`) | UI-014 | `apps/web/src/pages/LoginPage.tsx` e `apps/web/src/pages/LoginPage.test.tsx` | Teste que falha na `main` e passa depois, sem browser. **Não fecha UI-014**: textos da API em inglês e erros genéricos noutros formulários continuam por tratar |

**Integrados a 02/12/2026 (PR #105, #106, #111 e #127):** os lotes RL-2, RL-3, RL-7 e RL-8 saíram da lista porque o âmbito de cada um está terminado. O UI-020 fica **parcial**; o resto dele tem lote autorizado pelo proprietário a 02/12/2026 (linha acima).

**Lotes autorizados a 02/12/2026 (quarta passagem), por esta ordem:** UI-020 (resto), UI-023 e UI-014 (parte). Um lote por execução. UI-023 e UI-014 tocam ambos em `LoginPage.tsx`: não se abre PR de um enquanto o outro estiver aberto (zona de colisão). Nenhum outro lote tem aprovação. Dos 45 não integrados, 13 precisam de desenvolvimento ativo, 3 de decisão do proprietário, 15 de revisão independente ou QA, 8 de validação com dados reais ou com os testes de restauro e 6 estão adiados (5 por decisão do proprietário, issue #129, e CON-016, issue #132). A rotina não faz revisão, validação com dados reais nem decisões, nem retoma defeitos adiados sem autorização expressa.

**Retirados a 28/11 (sessão interativa «REM-003», valores, datas e validações):**
os lotes **RL-1, RL-4 e RL-5** saíram da tabela, porque o [R2.9](#r29) altera os
mesmos ficheiros. As partes de UI-004 e UI-021 que cobriam **continuam abertas**;
só voltam à lista por um PR próprio, depois de o R2.9 estar integrado.

**Retirado a 29/11 (sessão interativa, resto da DOM-014):** o lote **RL-6** saiu
da tabela, porque a correção do estado das faturas no painel altera o
`DashboardPage.tsx`. As partes de UI-004 que cobria **continuam abertas**; só
voltam à lista por um PR próprio, depois de esta correção estar integrada.

Em cada lote pode haver, além disso, um ficheiro de teste novo ao lado.

- **RL-3:** só apresentação, com o `formatDate` existente; a taxa troca o
  separador **no texto**, sem converter para `number` nem arredondar; não muda
  `lib/format.ts`. Por isso não depende do R2.9.
- A UI-004 continua aberta depois destes lotes: o [#134](https://github.com/guiazca/home-erp/pull/134) cobre o ecrã de
  entrada com a API parada, sem prova em browser; falta o que a auditoria não testou e o que o catálogo lista.
- O RL-3 só avança sem uma branch aberta sobre o `RatesPage.tsx`.

**Antes do merge de cada PR da rotina**, numa sessão interativa: revisão
independente (R2) e, nas alterações visíveis, prova em browser real (secção 3.5 do
[Standard](../engineering/01-engineering-standard.md)).

**Cartão alimentação:** nenhum lote. Os defeitos abertos pedem sessão interativa.

**Adiados (28/11; ratificado em 02/12/2026):** UI-011, UI-012, UI-013, UI-016 e UI-024. [Issue #129](https://github.com/guiazca/home-erp/issues/129), fora da fila ativa e da rotina até autorização expressa do proprietário. Continuam abertos no catálogo.

**Colisões:** o que está num lote fica reservado à rotina. Uma frente que precise
de um destes ficheiros **retira primeiro o lote da lista**, no seu primeiro PR; se
já houver um PR da rotina aberto nesse ficheiro, decide-se esse antes. A lista
**nunca** inclui livro, cálculo de dinheiro, o que muda o valor, a moeda ou a data
enviados ou gravados, serviços e API de movimentos, cartões, faturas, orçamentos,
recorrências, contratos ou relatórios, importação, autenticação, concorrência,
backups, restauro, `deploy/`, `scripts/`, `.github/`, esquema, migrations ou
dependências.

No FIN-013 corrige-se **só a descrição** para corresponder ao código; a decisão do
proprietário no documento 08 (a fatura da primeira prestação) não muda.

### Nas funcionalidades prioritárias, mas fora da lista

Para a sessão interativa. A classe, o pacote e as decisões continuam os deste
plano; estar aqui não autoriza nenhum pacote.

| Funcionalidade | Defeitos | Motivo |
| --- | --- | --- |
| Cartões e moeda | UI-015 | Pede decisão: juntar o campo de moeda ao novo cartão; muda a moeda enviada |
| Cartões e moeda | FIN-006, FIN-008, DOM-011, DOM-014, UI-028 | Cálculo ou apresentação de dinheiro, datas e estado das faturas |
| Cartões e moeda | UI-018 | Escrita sobre um registo desatualizado |
| Relatórios e exportações | FIN-002 (P1), FIN-001, FIN-003 | API de relatórios e de movimentos (R3). A FIN-003 faz o CSV perder o destino, o valor e a moeda |
| Cartão alimentação | UI-027 (também nas contas) | Falha sem aviso; a correção muda o saldo inicial enviado |
| Cartão alimentação | DOM-012, DOM-013 | Regras financeiras |
| Cartão alimentação | PRF-002 | Pede PostgreSQL com volume |
| Movimentos e contas | PRF-001, PRF-007, FIN-005, UI-008 | Listas cortadas: API e decisão (DE-12) |
| Movimentos e contas | FIN-007, FIN-009, CON-014 | Validação de montantes e datas; concorrência |

Os defeitos de importação (IMP, XIMP e TRC) estão reservados à sessão principal.

## Encerramento do desenvolvimento e publicação (ordem do proprietário, 02/12/2026)

- A fase de desenvolvimento intensivo encerra. Não se abrem novos lotes de correção sem nova ordem do proprietário.
- Publicação de uma versão de utilização experimental durante dezembro de 2026.
- Início da utilização oficial previsto para janeiro de 2027.
- Os defeitos não bloqueantes passam para manutenção evolutiva. Os defeitos adiados não contam como corrigidos.

### Validações mínimas antes da publicação experimental

Estas são as validações necessárias para publicar. Não são uma nova auditoria e não repetem testes já registados como passados. O agente não as executa em produção.

- **Segurança:** revisão e QA independentes de #87 (SEC-003 e SEC-004): imagem de produção sem dependências de desenvolvimento e limites de recursos. A medição em produção fica fora deste ambiente.
- **Integridade financeira:** revisão dirigida e QA de #73 e #90 (FIN-004, DOM-007, DOM-015), de #77 (CON-012), de #84 (DOM-014) e de #122 (TRC-019).
- **Backup:** correr `test-backup-restore.mjs` e `test-upgrade.mjs` (BKP-013), que não correram por falta de Docker nesta sessão.
- **Restauro:** validação dirigida de BKP-021 e de #115, em dois pontos: (a) colisões com bases `pre_restore` já existentes; (b) distinguir base inexistente de falha de consulta ao PostgreSQL, para que uma falha não seja tratada como base livre. Correr `test-bkp015-locking.sh`, que exige Docker.
- **Revisão dirigida** de UI-001: confirmar as quatro alterações pedidas pela revisão.
- **Transversal:** CI verde no PR de cada alteração que entre na publicação (validação geral, sem acompanhamento manual).

Validado durante a utilização experimental, por decisão do proprietário (02/12/2026): IMP-003, TRC-003 e XIMP-003, com extratos reais (D14). Não bloqueiam a publicação.

### Bloqueadores da publicação experimental (proposta revista a 02/12/2026)

| ID | Gravidade | Estado | Motivo |
| --- | --- | --- | --- |
| BKP-021 | P1 (proposta, fora da contagem) | pendente: fundido em #115; validação completa por fazer | Dois restauros com o mesmo segundo no nome podem apagar a base em uso; ver a validação dirigida acima |
| FIN-004 | P1 | integrado; revisão dirigida por fazer | Faturas mais recentes no histórico |
| UI-001 | P1 | integrado; revisão dirigida por fazer | Terminar sessão; confirmar as quatro alterações |

Propostos como não bloqueadores, a confirmar pelo proprietário: UI-004 (resto em #135), CON-016 (limpeza em #132) e os P2 e P3 abertos, que iriam para manutenção evolutiva.

## Índice

| Pacote | Classe | Título | Identificadores |
| --- | --- | --- | --- |
| [R1.1](#r11) | R3 | Pedido comprimido derruba a API | SEC-001 P0 |
| [R1.2](#r12) | R3 | Backup coerente: um só instante | BKP-001 P0, BKP-002 P1 |
| [R1.3](#r13) | R3 | Retenção nunca apaga o último restaurável | BKP-003 P0, BKP-004 P1, BKP-006 P1 |
| [R1.4](#r14) | R3 | Restauro interrompido e arranque que não cria base vazia | BKP-007 P0, BKP-010 P0, BKP-008 P1, BKP-011 P1, BKP-015† P2 |
| [R1.5](#r15) | R3 | Autenticação e sessões | BKP-005 P0, UI-001 P1, TST-003 P2, UI-005 P2, CON-010 P3 |
| [R1.6](#r16) | R3 | Compatibilidade de versões no restauro | BKP-014 P2, BKP-017 P2 |
| [R1.7](#r17) | R3 | Restos e documentação do backup | BKP-012 P2, BKP-009 P3, BKP-013 P3, BKP-016 P3 |
| [R1.8](#r18) | R3 | Imagens e Compose | SEC-003 P2, SEC-004 P2, CON-017 P3, TST-014 P3 |
| [R1.9](#r19) | R3 | CI e release que não saltam verificações | TST-001 P2, TST-009† P2, TST-011† P2, TST-012 P2, TST-013 P2, TST-010 P3, TST-015† P3 |
| [R2.1](#r21) | R3 | Rede de segurança do livro (só testes) | TST-002 P2, TST-004 P2, TST-005 P2, TST-006 P3 |
| [R2.2](#r22) | R3 | Validar e escrever na mesma transação | CON-001 P1, CON-015 P1, CON-005 P3, CON-006 P3, CON-007 P3, CON-014 P3 |
| [R2.3](#r23) | R3 | Auditoria completa e encadeada | CON-012 P3, CON-013 P3 |
| [R2.4](#r24) | R3 | Idempotência e resposta perdida | CON-008 P1, UI-003 P1, CON-018 P2, PRF-004 P2 |
| [R2.5](#r25) | R3 | Cobranças recorrentes identificadas pelo período | CON-002 P2, CON-004 P2, CON-009 P2, DOM-001 P2, DOM-002 P2, DOM-003 P2, DOM-004 P2, DOM-005 P2, CON-003 P3 |
| [R2.6](#r26) | R3 | Leitor de ficheiros estrito | IMP-003 P1, IMP-005 P1, TRC-003 P1, IMP-004 P2, IMP-006 P2, IMP-007 P2, IMP-015 P2, IMP-021 P2, TRC-010 P2, TRC-018 P2, IMP-016 P3, IMP-017 P3, IMP-019 P3, TRC-020 P3, XIMP-003 P3 |
| [R2.7](#r27) | R3 | Uma só regra de duplicados e confirmação rastreável | IMP-001 P1, IMP-002 P1, IMP-008 P1, TRC-004 P1, IMP-009 P2, IMP-011 P2, IMP-012 P2, IMP-014 P2, TRC-013 P2, TRC-014 P2, TRC-019 P2, TRC-021 P3 |
| [R2.8](#r28) | R3 | Ecrã de importação e destino de cada linha | XIMP-001 P1, IMP-010 P2, IMP-018 P2, IMP-022 P2, TRC-008 P2, XIMP-002 P2, IMP-020 P3, TRC-022 P3, UI-025 P3 |
| [R2.9](#r29) | R3 | Validação única de montantes, datas e entradas | UI-002 P1, FIN-006 P2, SEC-002 P2, UI-027 P2, DOM-011 P3, FIN-007 P3, FIN-008 P3, FIN-009 P3, FIN-011† P3, UI-028 P3 |
| [R2.10](#r210) | R3 | Relatórios e exportações | FIN-002 P1, FIN-001 P2, FIN-003 P2, FIN-013 P3 |
| [R2.11](#r211) | R3 | Listas cortadas sem aviso | FIN-004 P1, FIN-005 P2, PRF-001 P2, UI-008 P2, PRF-007 P3 |
| [R2.12](#r212) | R3 | Regras de contratos, cartões e benefícios | DOM-007 P2, DOM-008 P2, DOM-012 P3, DOM-013 P3, DOM-014 P3, DOM-015 P3 |
| [R2.13](#r213) | R3 | Emparelhar transferências sem perda | UI-019 P1 |
| [R3.1](#r31) | R2 | Estados de erro, vazio e formulários | UI-004 P2, UI-014 P2, UI-018 P2, UI-021 P3, UI-022 P3 |
| [R3.2](#r32) | R3 | Interface coerente com as permissões | UI-009 P2, UI-023 P3 |
| [R3.3](#r33) | R1 | Acessibilidade e disposição | UI-010 P2, UI-011 P2, UI-012 P2, UI-013 P2, UI-016 P2, UI-024 P2 |
| [R3.4](#r34) | R2 | Apresentação em português | UI-015 P2, UI-017 P3, UI-020 P3, UI-026 P3 |
| [R3.5](#r35) | R3 | Desempenho e operação | PRF-002 P2, PRF-003 P2, CON-016 P3, PRF-006 P3 |
| [R3.6](#r36) | R1 | Higiene dos testes | TST-007 P3, TST-008 P3 |

## Pacotes da REM-001

<a id="r11"></a>
### R1.1 — Pedido comprimido derruba a API

- **Identificadores** (R3): SEC-001 P0.
- **Causa raiz:** Versão vulnerável do `body-parser`.
- **Direção:** Atualizar a dependência e recusar corpos comprimidos no nginx. Feito em branch.
- **Depende de:** [#35](https://github.com/guiazca/home-erp/pull/35) integrado antes.
- **Ficheiros:** `pnpm-lock.yaml`, `deploy/nginx.conf`, `deploy/mitigations/`
- **Regressão:** `compressed-body.spec.ts`, `nginx-config.test.mjs`; ensaio contra nginx real.
- **Colisões:** Colide com a documentação QA-001 em `01-current-state.md`.
- **Resíduo (revisão do #36):** sem `pnpm.overrides`, o que impede voltar à versão vulnerável é o teste do *lockfile*; os testes do nginx verificam só o texto.
- **Decisões:** D5 (merge). ADR-0025 à parte. **PR previstos:** 1 ([#36](https://github.com/guiazca/home-erp/pull/36)).

<a id="r12"></a>
### R1.2 — Backup coerente: um só instante

- **Identificadores** (R3): BKP-001 P0, BKP-002 P1.
- **Causa raiz:** Ficheiros, dump e contagens são tirados em momentos diferentes.
- **Direção:** Contar e despejar no mesmo snapshot (`pg_export_snapshot`); arquivar depois do dump e conferir todos os `file_objects`.
- **Depende de:** —
- **Ficheiros:** `deploy/scripts/backup.sh`, `verify-backup.sh`, `lib.sh`; doc 09
- **Regressão:** Backups sob escrita contínua e importação entre passos, **cada um ensaiado**.
- **Colisões:** `lib.sh` partilhado com R1.3 e R1.4.
- **Decisões:** DE-1 (sucesso só após ensaio?). **PR previstos:** 1.

<a id="r13"></a>
### R1.3 — Retenção nunca apaga o último restaurável

- **Identificadores** (R3): BKP-003 P0, BKP-004 P1, BKP-006 P1.
- **Causa raiz:** A retenção confia na idade e no nome; nada confere os originais; cada hora perdida gera um backup.
- **Direção:** Conferir o SHA-256 dos originais no backup; proteger o último comprovadamente restaurável e o atual; ignorar pastas estranhas; uma só execução pelas horas perdidas.
- **Depende de:** R1.2 (define «comprovadamente restaurável»).
- **Ficheiros:** `apps/backup-agent/src/{main,backups,schedule,destinations}.ts`, `backup.sh`
- **Regressão:** Originais apagados e corrompidos; pastas com data futura; relógio falso com N horas perdidas.
- **Colisões:** `backup.sh` com R1.2.
- **Requisito do proprietário (27/11/2026):** o backup de segurança de um estado
  danificado **não é apresentado como um backup normalmente restaurável**. No
  ecrã, na API e no registo da operação tem de aparecer como incompleto, e o
  restauro pela interface recusa-o antes de alterar o que quer que seja.
- **Decisões:** DE-2 (restaurar com ficheiros em falta) continua por decidir; até lá,
  a interface recusa. A DE-1 também: a retenção usa a marca de ensaio como «último
  comprovadamente restaurável», sem mudar o que «com êxito» significa. **PR
  previstos:** 2; a verificação de originais foi no R1.2, falta o da retenção e da
  agenda.

<a id="r14"></a>
### R1.4 — Restauro interrompido e arranque que não cria base vazia

- **Identificadores** (R3): BKP-007 P0, BKP-010 P0, BKP-008 P1, BKP-011 P1, BKP-015† P2.
- **Causa raiz:** Uma cadeia: a base `homeerp` ausente é tratada como normal. `db_exists` lê erro como «não existe», a limpeza apaga a `pre_restore` alheia e a API cria uma base vazia e aberta. A BKP-008 é independente (bloqueio de escritas tardio).
- **Direção:** **Duas correções obrigatórias:** o restauro nunca deixa a base ausente nem apaga o que não criou; o arranque recusa criar base numa instalação já iniciada. Esperar pelo bloqueio sem pedidos em curso antes do backup de segurança. BKP-015: confirmar primeiro (suspeita).
- **Depende de:** R1.2; **D6** antes do arranque.
- **Ficheiros:** `deploy/scripts/{restore-live,restore-full,recover}.sh`, `reconcile-access.sql`, `api-entrypoint.sh`, `apps/backup-agent/src/jobs.ts`, `apps/api/src/maintenance/`
- **Regressão:** Injeção de falha em **cada fase**, com `kill -9` e queda do PostgreSQL, nas versões do estado anterior e do rollback; escritas contínuas durante o restauro. Instrumentos em `evidence/xbackup` e `coord/harness/verify-bkp`.
- **Colisões:** Não paralelizar com R1.2, R1.3 ou R1.6.
- **D6 decidida (27/11/2026):** instalação genuinamente nova inicializa uma base
  vazia; instalação já iniciada que perdeu a base **falha de forma segura**; o
  registo não se abre sozinho; nada se substitui nem se recupera destrutivamente
  de forma automática; há instruções claras de recuperação.
  [Texto completo](../reports/eng-001/decisoes-pendentes.md).
- **Achado novo, a tratar neste pacote:** BKP-018 (a API fica em 500 depois de um
  restauro se o `/health/ready` consultar a base durante a religação). Ver o
  [catálogo](../reports/qa/catalogo-de-defeitos.md#achados-posteriores).
- **Decisões:** DE-3 (como distinguir os dois casos; migrations por job). **PR previstos:** 3 (scripts; arranque; bloqueio de escritas).

<a id="r15"></a>
### R1.5 — Autenticação e sessões

- **Identificadores** (R3): BKP-005 P0, UI-001 P1, TST-003 P2, UI-005 P2, CON-010 P3.
- **Causa raiz:** Mitigação da 0.3.0 contornável; a web não termina sessão nem reage à revogação; duas ligações de recuperação válidas; o guard de só leitura não tem testes.
- **Direção:** Teste do `SessionGuard` primeiro. Anular ligações anteriores na mesma transação. Botão de saída sobre a rota existente e tratamento global do 401. BKP-005: regra no nginx e no `verify.sh`, **depois da revisão humana (D7)**.
- **Depende de:** R1.1 (mesmo `nginx.conf`).
- **Ficheiros:** `apps/api/src/auth/`, `apps/web/src/{App.tsx,lib/api.ts}`, `deploy/nginx.conf`, doc 20
- **Regressão:** Variantes de caminho contra nginx real; emissão em paralelo; browser: sair e sessão revogada limpa a cache.
- **Colisões:** `api.ts` com R2.4 e R3.1; `App.tsx` com UI-011.
- **Decisões:** D7 ([fechada a 28/11](../reports/rem-001/d7-bkp005.md), com a BKP-005 corrigida de outra forma que a prevista na «Direção»), D5 (ADR-0025). **PR previstos:** 3.

<a id="r16"></a>
### R1.6 — Compatibilidade de versões no restauro

- **Identificadores** (R3): BKP-014 P2, BKP-017 P2.
- **Causa raiz:** A versão instalada vem da etiqueta do Compose, com omissão `0.2.0`; versões não reconhecidas passam em silêncio.
- **Direção:** Gravar a versão real da build na imagem, comparar por semver, exigir `HOME_ERP_VERSION` e reconhecimento quando não se reconhece.
- **Depende de:** R1.4 (mesmos scripts).
- **Ficheiros:** `apps/backup-agent/src/compat.ts`, `deploy/compose.prod.yaml`, `deploy/Dockerfile.backup-agent`
- **Regressão:** Matriz de versões da auditoria e um restauro com etiqueta não semver.
- **Colisões:** `compose.prod.yaml` com R1.8.
- **Decisões:** D15 (BKP-017). **PR previstos:** 1.

<a id="r17"></a>
### R1.7 — Restos e documentação do backup

- **Identificadores** (R3): BKP-012 P2, BKP-009 P3, BKP-013 P3, BKP-016 P3.
- **Causa raiz:** Casos de administrador e rollback mal descritos; órfãos nunca limpos; doc 09 contradiz o comportamento.
- **Direção:** Documentar o comportamento **depois** de R1.2 a R1.6; limpeza de órfãos só do que é comprovadamente descartável; BKP-009 depende de decisão.
- **Depende de:** R1.2 a R1.4.
- **Ficheiros:** docs 09, 18; `restore-live.sh`
- **Regressão:** Órfãos após restauro interrompido; cópia de dados nunca apagada sem prova.
- **Colisões:** Doc 09 também em R1.2 e R1.3.
- **Decisões:** D15 (BKP-009). **PR previstos:** 1 a 2.

<a id="r18"></a>
### R1.8 — Imagens e Compose

- **Identificadores** (R3): SEC-003 P2, SEC-004 P2, CON-017 P3, TST-014 P3.
- **Causa raiz:** A poda de dependências falha em silêncio (`|| true`), faltam limites de recursos e a prontidão usa o *socket*.
- **Direção:** Corrigir a poda e fazer a build falhar; limites medidos; `pg_isready -h 127.0.0.1`.
- **Depende de:** —
- **Ficheiros:** `deploy/Dockerfile.api`, `compose.prod.yaml`, `docker-compose.yml`
- **Regressão:** Imagem sem dependências de desenvolvimento; primeira inicialização de volume; suite de backup na stack.
- **Colisões:** `compose.prod.yaml` com R1.6.
- **Decisões:** — **PR previstos:** 1 a 2.

<a id="r19"></a>
### R1.9 — CI e release que não saltam verificações

- **Identificadores** (R3): TST-001 P2, TST-009† P2, TST-011† P2, TST-012 P2, TST-013 P2, TST-010 P3, TST-015† P3.
- **Causa raiz:** O CI pode saltar ou cancelar a validação, a release não corre integração, o secret scan falha formas comuns.
- **Direção:** TST-001 ([#35](https://github.com/guiazca/home-erp/pull/35)) já. TST-009 e 010: falhar fechado. TST-011: release exige integração. TST-012: padrões. TST-013: decidir o que sobe para o CI (custo em minutos). Confirmar primeiro as suspeitas 009, 011 e 015. Da revisão do #36: uma alteração só em documentação salta o `test:release`, incluindo o teste que lê o documento 24.
- **Depende de:** TST-001 primeiro.
- **Ficheiros:** `.github/workflows/`, `scripts/{ci-scope,secret-scan}.sh`, `scripts/release/`
- **Regressão:** `test:release` com casos de falha do `git diff` e do secret scan.
- **Colisões:** Nenhuma frente de produto toca nestes ficheiros.
- **Decisões:** DE-4 (âmbito e custo do CI). **PR previstos:** 3.

## Pacotes da REM-002

<a id="r21"></a>
### R2.1 — Rede de segurança do livro (só testes)

- **Identificadores** (R3): TST-002 P2, TST-004 P2, TST-005 P2, TST-006 P3.
- **Causa raiz:** A suite continua verde com o livro desequilibrado, sem filtro de household ou a somar cancelados.
- **Direção:** **Antes de qualquer correção de dinheiro:** testes que matam as mutações M01, M03, M07, M08, M09, M21, M24 e M43. Sem alterar produto.
- **Depende de:** —
- **Ficheiros:** testes da API (`ledger`, `reports`, integração)
- **Regressão:** As mutações passam a falhar numa cópia.
- **Colisões:** Nenhum (ficheiros de teste).
- **Decisões:** — **PR previstos:** 1.

<a id="r22"></a>
### R2.2 — Validar e escrever na mesma transação

- **Identificadores** (R3): CON-001 P1, CON-015 P1, CON-005 P3, CON-006 P3, CON-007 P3, CON-014 P3.
- **Causa raiz:** Validação lida antes da transação ou antes do bloqueio e escrita sem condição.
- **Direção:** Uma ordem única de bloqueios (escrita num ADR curto), revalidação dentro da transação e escrita condicional. Os três P1 aqui incluem dois bloqueadores da RC.
- **Depende de:** R2.1.
- **Ficheiros:** `contracts/{bill-settlement,contract-audit.service,contracts.service,bill-adjustments.service}.ts`, `recurring.service.ts` (`matchCharge`), `transactions.service.ts`, `accounts.service.ts`, `providers.service.ts`
- **Regressão:** Um teste por par «operação contra o que a invalida», várias rondas, invariantes por consulta independente.
- **Colisões:** `recurring.service.ts` com R2.5; `transactions.service.ts` com R2.4, R2.9 e R2.11. **CON-007 pode pedir migration.**
- **Decisões:** DE-5 (ordem de bloqueios), DE-6 (unicidade de fornecedor). **PR previstos:** 3 (liquidação; CON-015; restantes).

<a id="r23"></a>
### R2.3 — Auditoria completa e encadeada

- **Identificadores** (R3): CON-012 P3, CON-013 P3.
- **Causa raiz:** Eventos lidos antes do bloqueio, escritas sem evento ou sem autor.
- **Direção:** Registar dentro da transação, com o autor; varrimento rota a rota.
- **Depende de:** R2.2.
- **Ficheiros:** quase todos os serviços que escrevem
- **Regressão:** Teste por rota de escrita que exige evento e autor; duas recategorizações em paralelo.
- **Colisões:** Toca em muitos serviços: **fazer sozinho**, entre pacotes.
- **Decisões:** — **PR previstos:** 1 a 2.

<a id="r24"></a>
### R2.4 — Idempotência e resposta perdida

- **Identificadores** (R3): CON-008 P1, UI-003 P1, CON-018 P2, PRF-004 P2.
- **Causa raiz:** Rotas que criam dinheiro ou obrigações não têm chave; o cliente só mostra `ApiError`.
- **Direção:** **ADR antes do código.** Chave por formulário, resposta repetível, recusa da mesma chave com outro conteúdo; no cliente, ler `response.ok` antes do JSON e mostrar «resultado incerto» num só sítio. PRF-004: tratar a importação longa sem perder o resultado.
- **Depende de:** ADR aprovado; R2.2.
- **Ficheiros:** controllers e serviços de criação, `schema.prisma` (provável migration), `apps/web/src/lib/api.ts`, formulários
- **Regressão:** Mesma chave em sequência, paralelo, após reinício e resposta perdida; browser com ligação cortada e 504 em HTML.
- **Colisões:** **O maior ponto de colisão:** `api.ts` (R1.5, R3.1), `TransactionsPage.tsx` (R2.11, R3.3), migrations.
- **Decisões:** DE-7 (desenho da idempotência). **PR previstos:** 4 (ADR; cliente web; movimentos; obrigações e restantes).

<a id="r25"></a>
### R2.5 — Cobranças recorrentes identificadas pelo período

- **Identificadores** (R3): CON-002 P2, CON-004 P2, CON-009 P2, DOM-001 P2, DOM-002 P2, DOM-003 P2, DOM-004 P2, DOM-005 P2, CON-003 P3.
- **Causa raiz:** Cobranças geradas, apagadas e repostas sem identificar o período e sem bloquear a regra.
- **Direção:** Identificar a cobrança pelo período, nunca apagar o que venceu, gerar sob bloqueio da regra; orçamento e alerta com a mesma regra de substituição do calendário.
- **Depende de:** **D10**; R2.2 (`matchCharge`).
- **Ficheiros:** `apps/api/src/recurring/`, `calendar/`, `budgets/`, `inbox/`
- **Regressão:** Testes com PostgreSQL (hoje a suite usa *mocks*): pausa, mudança de dia, paragem longa, geração contra edição. `recurring-update.spec.ts` fixa o apagamento e terá de mudar **com justificação**. Falhas de cobertura vistas na revisão do #35: nada deteta tratar o ano inteiro como um período nem deixar de gerar cobranças após a edição.
- **Colisões:** `recurring.service.ts` com R2.2. Uma unicidade por período seria migration com dados existentes.
- **Decisões:** D10, DE-8 (unicidade por período). **PR previstos:** 3.

<a id="r26"></a>
### R2.6 — Leitor de ficheiros estrito

- **Identificadores** (R3): IMP-003 P1, IMP-005 P1, TRC-003 P1, IMP-004 P2, IMP-006 P2, IMP-007 P2, IMP-015 P2, IMP-021 P2, TRC-010 P2, TRC-018 P2, IMP-016 P3, IMP-017 P3, IMP-019 P3, TRC-020 P3, XIMP-003 P3.
- **Causa raiz:** O leitor apaga ou adivinha o que não entende.
- **Direção:** Recusar o que não se entende; cada linha física com número do ficheiro, destino e motivo; preservar o original.
- **Depende de:** Corpus sintético de ficheiros primeiro. IMP-004 e 007: gravidade depende de extratos reais (D14).
- **Ficheiros:** `apps/api/src/imports/{csv-parser,brazil-banks,millennium-bcp,imports.service}.ts`, `benefit-cards/`
- **Regressão:** Corpus com os casos da auditoria; equação «linhas do ficheiro = importáveis + recusadas com motivo» **fechada pelo produto**.
- **Colisões:** `imports.service.ts` com R2.7 e R2.8: **em série**.
- **Decisões:** D14; DE-9 (EUR em conta BRL: recusar). **PR previstos:** 3 (CSV; valores e datas; layouts BR e originais).

<a id="r27"></a>
### R2.7 — Uma só regra de duplicados e confirmação rastreável

- **Identificadores** (R3): IMP-001 P1, IMP-002 P1, IMP-008 P1, TRC-004 P1, IMP-009 P2, IMP-011 P2, IMP-012 P2, IMP-014 P2, TRC-013 P2, TRC-014 P2, TRC-019 P2, TRC-021 P3.
- **Causa raiz:** Pré-visualização e confirmação usam regras diferentes e dependentes da ordem.
- **Direção:** Uma regra, independente da ordem de seleção, usada nas duas fases, sob o bloqueio da conta; motivo por linha; lote e auditoria certos mesmo com falha a meio.
- **Depende de:** R2.6; D9; R2.2.
- **Ficheiros:** `apps/api/src/imports/`, `cards/`
- **Regressão:** Os quatro critérios obrigatórios; ordens permutadas; corpo exatamente como a web o envia; pagamentos de cartão em paralelo; `kill -9`.
- **Colisões:** `imports.service.ts`. Guardar motivos pode pedir migration.
- **Decisões:** D9; DE-10 (onde guardar o destino de cada linha). **PR previstos:** 3.

<a id="r28"></a>
### R2.8 — Ecrã de importação e destino de cada linha

- **Identificadores** (R3): XIMP-001 P1, IMP-010 P2, IMP-018 P2, IMP-022 P2, TRC-008 P2, XIMP-002 P2, IMP-020 P3, TRC-022 P3, UI-025 P3.
- **Causa raiz:** Estado do ecrã passa entre ficheiros; o produto não diz o que aconteceu a cada linha.
- **Direção:** **XIMP-001 pode sair já e sozinho** (repor o mapeamento por ficheiro). Resultado por linha visível. IMP-010 e TRC-008 tocam na fronteira do congelamento: decidir o mínimo que corrige.
- **Depende de:** XIMP-001: nada. Restante: R2.7.
- **Ficheiros:** `apps/web/src/pages/{ImportPage,BenefitImport}.tsx`, `imports.controller.ts`
- **Regressão:** Componente com dois ficheiros seguidos; os quatro critérios demonstrados no ecrã.
- **Colisões:** `ImportPage.tsx` com R2.4 e R3.
- **Decisões:** DE-10, DE-11 (IMP-010), D9. **PR previstos:** 3 (XIMP-001; erros e estados; rastreabilidade).

<a id="r29"></a>
### R2.9 — Validação única de montantes, datas e entradas

- **Identificadores** (R3): UI-002 P1, FIN-006 P2, SEC-002 P2, UI-027 P2, DOM-011 P3, FIN-007 P3, FIN-008 P3, FIN-009 P3, FIN-011† P3, UI-028 P3.
- **Causa raiz:** Cada rota e formulário interpreta datas e números à sua maneira.
- **Direção:** Um validador partilhado (datas civis, casas por moeda, 400 em vez de 500) e uma só leitura e apresentação de montantes no ecrã. **UI-002 (P1) primeiro.** Sem reescrever valores já guardados.
- **Depende de:** **D8**.
- **Ficheiros:** `apps/api/src/shared/{money,dates,validation}.ts`, controllers, `apps/web/src/lib/format.ts`, formulários
- **Regressão:** Tabela de entradas por rota; «1.234» em cada campo monetário no browser; soma de prestações = total.
- **Colisões:** `format.ts` com R3.4; controllers com R2.4.
- **Decisões:** D8. **PR previstos:** 3.

<a id="r210"></a>
### R2.10 — Relatórios e exportações

- **Identificadores** (R3): FIN-002 P1, FIN-001 P2, FIN-003 P2, FIN-013 P3.
- **Causa raiz:** A linha da tarifa é tratada como capital; o CSV identifica contas pelo nome.
- **Direção:** Separar tarifa de capital; exportar por identificador; corrigir a documentação.
- **Depende de:** R2.1.
- **Ficheiros:** `apps/api/src/reports/`, `transactions.service.ts` (lista)
- **Regressão:** Oráculo por titular e por parcela; contas com o mesmo nome.
- **Colisões:** FIN-013 é só documentação (lote RL-2 da rotina).
- **Decisões:** — **PR previstos:** 2.

<a id="r211"></a>
### R2.11 — Listas cortadas sem aviso

- **Identificadores** (R3): FIN-004 P1, FIN-005 P2, PRF-001 P2, UI-008 P2, PRF-007 P3.
- **Causa raiz:** `take` fixo sem paginação; o cursor não desempata nem limita.
- **Direção:** FIN-004 (P1) primeiro e isolado (ordem e limite). Depois paginação com desempate por id, ou aviso explícito de lista cortada.
- **Depende de:** —
- **Ficheiros:** `bills.service.ts`, `contract-audit.service.ts`, `transactions.service.ts`, `cards.service.ts`, `TransactionsPage.tsx`
- **Regressão:** 37.ª fatura; 101 movimentos; empates com `limit=1`.
- **Colisões:** `transactions.service.ts` e `TransactionsPage.tsx`.
- **Decisões:** DE-12 (paginação ou aviso), D12. **PR previstos:** 2.

<a id="r212"></a>
### R2.12 — Regras de contratos, cartões e benefícios

- **Identificadores** (R3): DOM-007 P2, DOM-008 P2, DOM-012 P3, DOM-013 P3, DOM-014 P3, DOM-015 P3.
- **Causa raiz:** Regras isoladas mal aplicadas na variação de faturas, benefícios e estados.
- **Direção:** Corrigir uma a uma; as que mudem o que o utilizador vê como regra pedem confirmação.
- **Depende de:** R2.5.
- **Ficheiros:** `contracts/three-level-audit.ts`, `bills/`, `cards/statement-math.ts`, `benefit-cards/`
- **Regressão:** Cenários da auditoria com PostgreSQL.
- **Colisões:** `bills.service.ts` com R2.11.
- **Decisões:** DE-13 (DOM-008: sem linhas). **PR previstos:** 3.

<a id="r213"></a>
### R2.13 — Emparelhar transferências sem perda

- **Identificadores** (R3): UI-019 P1.
- **Causa raiz:** Um clique sem confirmação; anular não repõe os originais.
- **Direção:** Confirmação que diga o que se perde (proposta). «Desemparelhar» seria funcionalidade.
- **Depende de:** **D11**.
- **Ficheiros:** `TransferPairingPage.tsx`
- **Regressão:** Browser: confirmar e cancelar não envia pedido.
- **Colisões:** —
- **Decisões:** D11. **PR previstos:** 1.

## Pacotes da REM-003

<a id="r31"></a>
### R3.1 — Estados de erro, vazio e formulários

- **Identificadores** (R2): UI-004 P2, UI-014 P2, UI-018 P2, UI-021 P3, UI-022 P3.
- **Causa raiz:** Erros viram «sem dados»; mensagens genéricas; formulários desatualizados ou perdidos.
- **Direção:** Componente único de estado de consulta e de erro; versão do registo no formulário (UI-018 sobe a R3).
- **Depende de:** R2.4 (mesmo tratamento em `api.ts`).
- **Ficheiros:** `apps/web/src/{ui,lib/api.ts}`, páginas
- **Regressão:** Componente com `GET` falhado; browser com API parada.
- **Colisões:** `api.ts` com R1.5 e R2.4.
- **Decisões:** — **PR previstos:** 3.
- **Estado (02/12/2026):** UI-004 em branch no [#134](https://github.com/guiazca/home-erp/pull/134), por integrar. Cobre contas, cartões, câmbio, entrada, `PersonSelect`, contador de atenção, relatórios mensal e anual, calendário e importação. Ficou de fora o risco de dados em cache sem aviso, em [#135](https://github.com/guiazca/home-erp/issues/135). Toca `lib/people.tsx` e `App.tsx`, fora da lista de ficheiros acima.

<a id="r32"></a>
### R3.2 — Interface coerente com as permissões

- **Identificadores** (R3): UI-009 P2, UI-023 P3.
- **Causa raiz:** A web não conhece o papel de quem está ligado; convite ignorado em silêncio.
- **Direção:** Esconder ações sem permissão (o servidor continua a decidir, I2).
- **Depende de:** R1.5.
- **Ficheiros:** páginas e navegação
- **Regressão:** Componente por papel; o servidor mantém o 403.
- **Colisões:** Muitas páginas: depois de R3.1.
- **Decisões:** — **PR previstos:** 2.

<a id="r33"></a>
### R3.3 — Acessibilidade e disposição

- **Identificadores** (R1): UI-010 P2, UI-011 P2, UI-012 P2, UI-013 P2, UI-016 P2, UI-024 P2.
- **Causa raiz:** Títulos, contraste, foco e larguras estreitas.
- **Direção:** Correções pequenas e independentes. **UI-011, 012, 013, 016 e 024 estão adiadas (ordem de 28/11, ratificada em 02/12/2026, issue #129).**
- **Depende de:** —
- **Ficheiros:** `styles.css`, `ui/`, `App.tsx`, `CalendarPage.tsx`
- **Regressão:** Teste de contraste; teclado e larguras no browser.
- **Colisões:** `styles.css` entre si: um de cada vez.
- **Decisões:** — **PR previstos:** 6.

<a id="r34"></a>
### R3.4 — Apresentação em português

- **Identificadores** (R2): UI-015 P2, UI-017 P3, UI-020 P3, UI-026 P3.
- **Causa raiz:** Datas ISO, decimais com ponto, moeda preferida ignorada.
- **Direção:** Um só módulo de apresentação.
- **Depende de:** R2.9 (`format.ts`).
- **Ficheiros:** `lib/format.ts`, páginas
- **Regressão:** `format.test.ts`; browser.
- **Colisões:** `format.ts` com R2.9.
- **Decisões:** — **PR previstos:** 3.

<a id="r35"></a>
### R3.5 — Desempenho e operação

- **Identificadores** (R3): PRF-002 P2, PRF-003 P2, CON-016 P3, PRF-006 P3.
- **Causa raiz:** Consulta que excede o limite de parâmetros, transações com 5 s, pedidos sem registo, ficheiros órfãos.
- **Direção:** PRF-002: reescrever a consulta. PRF-003: reduzir o trabalho dentro da transação antes de alargar o prazo.
- **Depende de:** PRF-003 depois de R2.2 e R2.7.
- **Ficheiros:** `benefit-cards.service.ts`, `http/correlation.middleware.ts`, `storage/`
- **Regressão:** Volume de 50 000 com o gerador da auditoria, sem outra carga.
- **Colisões:** `imports.service.ts` (PRF-003).
- **Decisões:** D13 (limiares C-16). **PR previstos:** 4.

<a id="r36"></a>
### R3.6 — Higiene dos testes

- **Identificadores** (R1): TST-007 P3, TST-008 P3.
- **Causa raiz:** Um teste depende da ordem; a guarda não vê `confirm()`.
- **Direção:** Isolar o estado; alargar a guarda.
- **Depende de:** —
- **Ficheiros:** `people.itest.ts`, `confirmations.test.tsx`
- **Regressão:** Ordem baralhada com várias sementes; casos `confirm()` e `globalThis.confirm()`.
- **Colisões:** —
- **Decisões:** — **PR previstos:** 2.

## Como começar um pacote

1. Autorização da onda e decisões do pacote tomadas.
2. `git fetch`; ler PRs abertos, reservas e a zona de colisão.
3. Checkpoint em `docs/reports/rem-00X/CONTINUACAO.md`.
4. Reproduzir cada identificador na base atual. Se não se reproduzir, regista-se
   com a prova e não se «corrige».
5. Critérios de aceitação, teste a falhar, correção, revisão e, em R3, QA.
6. Atualizar o catálogo pelo gerador, **no próprio PR**, com a evidência e o estado
   «em branch»; abrir o PR e esperar pela aprovação. Só passa a «integrado» depois
   do *merge*.

<a id="backlog-rem-002"></a>
## Backlog da REM-002

Registado por decisão do proprietário a 28/11/2026
([decisões](../reports/rem-002/decisoes-do-proprietario.md)). **Não pertence à
[lista da rotina](#rotina)** e nenhum item está autorizado a começar.

| Item | Cenário | Origem | Situação |
| --- | --- | --- | --- |
| BL-REM002-01 | Mudar o dia para um já passado e depois **pausar e reativar** antes da data antiga: a pausa retira a cobrança por vencer e o dia novo já passou, e o mês fica sem cobrança | revisão (a base também) | aceite provisoriamente |
| BL-REM002-02 | **Pausar mudando o dia no mesmo pedido** e reativar depois de passado o dia novo: o mês fica sem cobrança | revisão | aceite provisoriamente |
| BL-REM002-03 | **Reativar depois do dia de vencimento:** o mês fica sem cobrança | QA (já na base) | aceite provisoriamente |
| BL-REM002-04 | **De semanal ou quinzenal para mensal com o dia novo já passado:** as datas por vencer saem e o resto do mês fica sem cobrança (se nada tiver vencido nesse mês, o mês inteiro) | revisão e QA; **novo**, vem da correção da REM-002 | aceite provisoriamente |
| BL-REM002-05 | Uma cobrança **vencida e por pagar deve continuar comprometida** no orçamento, também depois de passar a «em falta» | desenvolvimento e QA (já na base) | **a corrigir em PR próprio** (decisão) |

BL-REM002-01 a 04 aceitam-se **só** enquanto não eliminarem cobranças vencidas nem
pagamentos realizados.

<a id="backlog-rem-003"></a>
## Backlog da «REM-003» (R2.9)

Achados secundários de 28/11/2026, registados por ordem do proprietário para
tratamento posterior. **Nenhum está autorizado a começar** e nenhum pertence à
lista da rotina. «Origem» diz quem o viu.

| Item | Achado | Origem | Nota |
| --- | --- | --- | --- |
| BL-REM003-01 | Datas depois de 2999 **já gravadas** (por exemplo um fim `9999-12-31` em contrato ou evento) não se podem reenviar: os editores enviam sempre a data | revisão e QA | **Limite em 2999 aprovado (29/11).** Fica por fazer a compatibilidade com datas históricas já gravadas, em PR próprio |
| BL-REM003-02 | A regra das casas aplica-se também a saldo inicial, calendário, cartão alimentação, ligações a faturas, regularizações e reembolsos. Limite do cartão, orçamento e contratos **não** a têm na API | QA | **Alcance atual aprovado (29/11).** Nada a fazer; fica como registo |
| BL-REM003-03 | A API aceita até 12 casas em taxas e preços unitários; a D8 fala em 6 | desenvolvimento | Decidido não mexer (28/11) |
| BL-REM003-04 | Compra parcelada com `financedAmount` superior ao principal: o encargo entra na categoria da despesa, apesar de o esquema dizer que não é consumo | desenvolvimento | Regra financeira |
| BL-REM003-05 | Operações grandes podem dar 500 (`P2028`): a transação excede os 5 s do Prisma. A compra em 120 parcelas falhou nas 8 tentativas em cada lado numa volta do QA com a máquina carregada (noutras passou), e as compras de benefício em paralelo falham pelo mesmo limite. Já acontecia antes do R2.9 | desenvolvimento e QA | Liga-se à PRF-003. Pode acontecer num servidor lento |
| BL-REM003-06 | `/imports` continua a responder 500 a um byte NUL ou a meio par substituto | desenvolvimento e QA | Para a frente das importações |
| BL-REM003-07 | Um corpo com 40 000 níveis de aninhamento dá 500 (já na base) | QA | |
| BL-REM003-08 | A configuração do backup aceita `schedule`/`retention` sem exigir um objeto (**só lido no código**) | desenvolvimento | Área de backup |
| BL-REM003-09 | Moedas sem casas, como XOF, passam a ser apresentadas sem casas e arredondam na apresentação um valor histórico; o guardado não muda. CLF, UYI e UYW estão nas tabelas, mas o Node 24 não as lista e a API recusa-as. **Dados em CLF já gravados** continuam legíveis e a fatura antiga paga-se, mas deixam de aceitar despesas e parcelamentos novos (UYW com dados não testado) | QA | |
| BL-REM003-10 | Textos com ponto decimal no histórico de preços dos contratos | revisão | Cabe na UI-020 |
| BL-REM003-11 | Um registo histórico numa moeda inexistente (`ZZZ`) muda de nome, mas não aceita despesas | QA | Já era inutilizável nos relatórios (inferido) |
| BL-REM003-12 | O teste que garante a guarda do byte NUL só procura o texto em `main.ts`; uma linha comentada passaria | revisão | Pede um teste com a aplicação a arrancar |
| BL-REM003-13 | Com a máquina carregada, a integração local falha em testes sensíveis a tempo: «thirty purchases and refunds in parallel» (5 s do Prisma: 7 falhas em 9 rondas **sem** o #63 e 7 em 9 **com** ele, somando revisão e QA), o teste dos 300 movimentos (30 s) e unitários com o limite de 5 s. Na CI passam | revisão e QA | Fragilidade dos testes e do limite; ver BL-REM003-05 |

## O que este plano não cobre

- O **P0 de login em produção** anterior à auditoria: fecha só com a mitigação
  aplicada ou uma versão corrigida instalada **e verificada**. A mitigação atual
  contorna-se (BKP-005). Nenhum pacote toca na produção.
- Releases e deployment.
- Itens «não contados» do catálogo que são decisões (FIN-014, DOM-016, PRF-008) ou
  limitações (XSEC-005, FIN-015, DOM-017). As decisões estão na lista; CON-011 e
  IMP-013 tratam-se com PRF-003.
- As [limitações da auditoria](../reports/qa/limitacoes.md): áreas não testadas
  podem esconder defeitos que ainda não têm pacote.

<a id="backlog-spr29"></a>
## Backlog da sprint de 29/11

[Relatório](../reports/sprint-29-11/relatorio.md). **Nenhum item está autorizado a
começar** e nenhum pertence à lista da rotina.

| Item | Achado | Origem | Nota |
| --- | --- | --- | --- |
| BL-SPR29-01 | O filtro pela categoria da tarifa devolve a transferência sem mostrar a tarifa | revisão do #67 | aceite (decisão C-02); mostrá-la seria funcionalidade |
| BL-SPR29-02 | O painel mostra uma recorrência fora do total sem o dizer | desenvolvimento do #69 | |
| BL-SPR29-03 | Memória da API sobe de 464 para 1942 MiB com leituras e exportações em paralelo (15 000 movimentos) | desenvolvimento do #87 | um só volume medido |
| BL-SPR29-04 | `/tmp` em memória do `backup-agent` igual ao limite de 1g e conta para ele: o ensaio de uma base grande pode ficar sem memória (**não reproduzido**) | desenvolvimento e revisão do #87 | verificar antes de integrar |
| BL-SPR29-05 | `restore-isolated.sh` usa `pg_isready` pelo *socket* | desenvolvimento do #87 | mesmo padrão do CON-017 |
| BL-SPR29-06 | UI-004 por cobrir: `lib/people.tsx` e o contador do `App.tsx` falham sem aviso; um erro JSON sem `title` nem `detail` não mostraria mensagem (**só lido no código**) | desenvolvimento e revisão do #86 | Em branch em [#134](https://github.com/guiazca/home-erp/pull/134), por integrar |
| BL-SPR29-07 | Num par de fornecedores já duplicados, um `PATCH` com o próprio nome dá 409 (já na base) | revisão do #82 | |
| BL-SPR29-08 | Faturas com linhas e sem leituras continuam a gerar alerta de consumo (já na base) | desenvolvimento e revisão do #83 | |
| BL-SPR29-09 | A ordem de bloqueios de conta, cartão e comerciante não está no ADR-0027, só num comentário de código | revisão do #76 | registar em ADR |
| BL-SPR29-10 | Reavaliação incompleta depois de um preço retroativo não aparece no ecrã; repeti-la é pela API | desenvolvimento do #73 | |
| BL-SPR29-11 | Com texto a 200 % a 390 px, «Fechar» dos Reembolsos fica cortado (já na base) | revisão do #78 | |
| BL-SPR29-12 | Dois arquivamentos de fornecedor em paralelo: tratado no #82; as outras ações de arquivo não foram varridas | desenvolvimento | |
