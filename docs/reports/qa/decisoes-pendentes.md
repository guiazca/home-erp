# QA-001 — Decisões pendentes do proprietário

Agrupadas como pede o §28 do mandato. Só estão aqui as que **mudam o que se faz a
seguir**. Nenhuma recomendação é uma autorização.

**Os números D1 a D19 são da QA-001.** Não são os de rondas anteriores do projeto
(por exemplo «C11 e D12–D17», que [limitações](limitacoes.md) e
[matriz](matriz-de-cobertura.md) ainda citam).

**Atualizado em 27/11/2026, no fecho.** Já decidido: o NO-GO e as limitações
foram aceites; a TST-001 foi corrigida; as três branches foram publicadas
([D3](#d3)). A missão da rotina diária passou a ser a remediação de defeitos
simples.

| Ordem | Decisão | Prazo |
| --- | --- | --- |
| 1 | [D1](#d1) TST-001: publicar e integrar | **antes de 6/12/2026** |
| 2 | [D2](#d2) Proteger a produção | o mais cedo possível |
| 3 | [D17](#d17) Merge automático das correções da rotina | de preferência antes da execução de **28/11, 03:00**; sempre antes da D16 |
| 4 | [D16](#d16) Reserva da auditoria contra a nova missão | antes de a rotina poder corrigir código |
| 5 | [D18](#d18) Conectores da rotina | o mais cedo possível |
| 6 | [D19](#d19) Onde vive o catálogo | antes da primeira correção da rotina |
| 7 | [D4](#d4)–[D12](#d12) | antes da fase de correções |
| 8 | [D13](#d13)–[D15](#d15) | antes da Release Candidate |

## Urgentes

<a id="d1"></a>
### D1 — TST-001: publicar e integrar a correção
- **Contexto e comportamento atual:** a correção só no teste está feita e validada ([evidência](evidence/tst-001-fix/README.md)): commit `1ba68df`, branch `fix/tst-001-recurring-day-change`, **só neste Mac**. A autorização de push cobria três branches, e esta é a quarta. A `main` **continua exposta**.
- **Impacto:** a partir de **6/12/2026**, uma execução da integração no CI da `main` falha nos dias 6 a 25.
- **A saber:** a correção **não teve revisão de outro agente**. A branch parte de `334040b`; se a `main` tiver avançado (a rotina pode fazê-lo), já não há *fast-forward* e é preciso um `rebase` da branch ou um *merge commit*.
- **Alternativas:** (a) autorizar push e merge na `main` (um ficheiro de teste), que dispara o CI com integração; (b) autorizar push e abrir um PR, para ver o CI antes do merge; (c) esperar.
- **Riscos:** (a) o CI só se vê depois do merge; (b) consome minutos do CI; (c) CI vermelho, e perda da correção se o Mac falhar.
- **Recomendação:** **(b)**, e merge depois de o CI passar.

<a id="d2"></a>
### D2 — Produção: o que fazer já
- **Contexto:** a produção **não foi acedida**; não se sabe a versão instalada nem a exposição. Na 0.3.0 construída aqui reproduziram-se a SEC-001, o contorno da mitigação do login e defeitos P0 de backup.
- **Alternativas:** (a) limitar o acesso a redes de confiança e seguir os cuidados do [relatório executivo](relatorio-executivo.md); (b) (a) mais a contenção da SEC-001 (documento 24 da branch `fix/sec-001-body-parser`, publicada); (c) não fazer nada.
- **Riscos:** (b) não trata o contorno do limite de login (BKP-005); (c) um pedido sem conta derruba a API e repõe o limite.
- **Recomendação:** **(b)**, feita por ti. Nenhum agente tem autorização para tocar na produção.

<a id="d17"></a>
### D17 — Merge automático das correções da rotina
- **Contexto:** a autorização de 03/11 deixa a rotina integrar na `main` depois de lint, typecheck e testes unitários. É anterior à auditoria. A nova missão manda respeitar as regras existentes, por isso **mantém-se**.
- **Conflito de regras:** o `AGENTS.md` diz que a `main` é protegida e que nunca se faz commit direto nela; a autorização de 03/11 e a prática (também no *prompt* novo, para a reserva e o registo diário) fazem commits na `main`. Não resolvi o conflito: a decisão é tua.
- **Já pode acontecer:** com as regras atuais, a rotina pode integrar na `main` uma correção de documentação já na próxima execução.
- **Comportamento atual:** a rotina não tem PostgreSQL nem browser; uma correção entra na `main` sem integração prévia e sem a **reauditoria por outro agente** que o §25 do mandato pede.
- **Alternativas:** (a) manter; (b) para **código**, a rotina publica só a branch, e a integração é feita depois dos testes de integração e de revisão; a documentação continua automática; (c) tudo por branch.
- **Riscos:** (a) uma regressão na `main` sem ninguém a ver; (b) acumulam-se branches por rever; (c) o mesmo, também para texto.
- **Recomendação:** **(b)**.

<a id="d16"></a>
### D16 — A reserva da auditoria impede a nova missão
- **Contexto:** a reserva no [registo diário](../../operations/03-registo-diario.md) da `main` proíbe a rotina de alterar `apps/`, `scripts/`, `deploy/`, `.github/`, dependências, lockfile, migrations, `docs/reports/qa/` e outros documentos. Mandaste **não a retirar** nesta ronda, e a nova missão manda não corrigir o que exija uma área reservada.
- **Comportamento atual:** enquanto durar, a rotina **não corrige código**; só pode tratar documentação fora das áreas reservadas, se houver. Além disso, o registo diário ainda descreve a missão anterior (o *prompt* novo diz que a substitui).
- **Alternativas:** (a) manter; (b) **estreitar**: continuar a reservar as branches da auditoria e da SEC-001 e as áreas que a missão exclui (autenticação, permissões, backups, restauro, importação, livro e concorrência), libertar o resto e atualizar o texto da missão; (c) retirar toda.
- **Riscos:** (a) a rotina quase não produz; (b) exige manter a lista certa; a sessão de remediação tem de reservar as suas áreas; (c) conflitos com a sessão principal.
- **Recomendação:** **(b)**, num commit só de documentação na `main`, **depois** da D17. Pede autorização própria.

<a id="d18"></a>
### D18 — Conectores externos da rotina
- **Contexto:** a rotina tem associados os conectores Google Drive, Google Docs, Claude Docs, Shopify e Claude Code Remote. Já os tinha antes desta ronda; não os alterei.
- **Impacto:** um agente sem supervisão, que lê conteúdo do repositório, fica com acesso possível a serviços teus de que a missão não precisa. O *prompt* novo proíbe usar os quatro primeiros, mas **um texto não é um bloqueio técnico**.
- **Alternativas:** (a) retirar os quatro, na [página da rotina](https://claude.ai/code/routines/trig_01D7oELh4ZrpzNu63KAXKz4V); (b) manter.
- **Riscos:** (a) nenhum conhecido para a missão; não verifiquei se o aviso por notificação depende do Claude Code Remote, que por isso fica fora da proposta; (b) exposição desnecessária.
- **Recomendação:** **(a)**.

<a id="d19"></a>
### D19 — Onde vive o catálogo vivo
- **Contexto:** o catálogo está só na branch da auditoria, que a rotina não pode alterar. A missão pede que o atualize; o *prompt* manda registar «Catálogo por atualizar» no registo diário.
- **A saber:** a `main` **não** é antepassada desta branch (partem de `71db752`), por isso a integração pede um *merge commit*. No 1.º push, fora de `docs/reports/qa/` o conteúdo era igual; depois disso a branch mudou três documentos em `docs/` fora dessa pasta.
- **Alternativas:** (a) integrar a documentação da auditoria na `main` (face a ela, a branch só muda `docs/`); (b) manter na branch, com a sessão principal a transpor as atualizações.
- **Riscos:** (a) os guiões de reprodução passam para a `main` (repositório privado); (b) o catálogo e o registo divergem.
- **Recomendação:** **(a)**, depois de leres o catálogo. O catálogo é gerado por [`gen_catalogue.py`](evidence/coord/harness/gen_catalogue.py): as alterações fazem-se no gerador.

<a id="d3"></a>
### D3 — Push das branches de correção e de auditoria: **feito**
Autorizado e executado em 27/11/2026, sem merge ([publicação](relatorio-executivo.md#publicacao)). **Continua por decidir:** retirar ou alterar a reserva no registo diário, agora na [D16](#d16).

## Antes da fase de correções

<a id="d4"></a>
### D4 — Autorizar a fase de correções, e por que ordem
- **Contexto:** o mandato proíbe corrigir antes deste relatório e sem aprovação.
- **Recomendação:** as ondas do [relatório executivo](relatorio-executivo.md#ordem-proposta-para-a-fase-de-correções), uma de cada vez, com teste a falhar primeiro e reauditoria por outro agente. **Riscos de fazer tudo junto:** regressões cruzadas em dinheiro e em dados.

<a id="d5"></a>
### D5 — SEC-001: merge e release, e ADR-0025
- **Contexto:** correção reauditada em arm64 e amd64 **emulado**; limites de login persistentes no PostgreSQL (ADR-0025, **Proposto**).
- **Alternativas:** (a) integrar só a atualização da dependência e a regra do nginx; (b) integrar também o ADR-0025; (c) esperar.
- **Riscos:** o ADR-0025 acrescenta uma migration: um backup anterior passa a «esquema antigo», o desbloqueio por reinício deixa de existir e supõe **uma** instância (com duas, o limite duplica). A revisão dos backups está feita, mas **a cadeia de restauro que ela revelou continua por corrigir**.
- **Recomendação:** **(a) já**; decidir o ADR-0025 depois de corrigida a cadeia de restauro. Release e deployment são decisões à parte.

<a id="d6"></a>
### D6 — Invariante I13 e a base vazia (BKP-010)
- **Comportamento atual:** o I13 manda correr migrations por job explícito; a API corre-as em cada arranque e **cria uma base vazia e aberta** se a base faltar.
- **Alternativas:** (a) cumprir o I13; (b) ADR que o substitua, com o arranque a **recusar** criar a base numa instalação já iniciada.
- **Riscos:** (a) mais um passo na instalação; (b) é preciso distinguir primeira instalação de perda de base.
- **Recomendação:** **(b)**, mais simples de manter por uma pessoa, desde que o arranque falhe de forma restritiva. A escolha é tua.

<a id="d7"></a>
### D7 — BKP-005: fechar a revisão
- **Contexto:** a reprodução independente às cegas está **bloqueada**; um controlo de segurança parou-a e não se repete.
- **Alternativas:** (a) revisão humana com os passos documentados; (b) aceitar a evidência atual.
- **Recomendação:** **(a)** antes de dar a correção por boa.
- **Atualização de 28/11/2026:** fechada por uma terceira via, **sem** revisão
  humana nem reprodução independente às cegas: ver o
  [registo](../rem-001/d7-bkp005.md). A revisão humana continua recomendada.

<a id="d8"></a>
### D8 — Casas decimais abaixo da unidade mínima (FIN-014, FIN-008, UI-002)
- **Comportamento atual:** guardam-se 6 casas e mostram-se 2; «1.234» é aceite como 1,234; o parcelamento altera o total.
- **Alternativas:** (a) recusar em movimentos, faturas e recorrências mais casas do que a moeda tem, mantendo 6 em taxas e preços unitários; (b) aceitar e documentar.
- **Riscos:** (a) valores já guardados com casas a mais precisam de tratamento sem reescrever registos; (b) mantém valores mil vezes errados em UI-002.
- **Recomendação:** **(a)**.

<a id="d9"></a>
### D9 — Registo manual depois da pré-visualização (TRC-013)
- **Comportamento atual:** a confirmação duplica sem aviso.
- **Alternativas:** (a) recusar a linha, com opção explícita de «é outro movimento»; (b) só avisar; (c) manter.
- **Recomendação:** **(a)**. Relacionado: decidir se linhas «Talvez duplicado» devem vir por marcar (XIMP-002), desde que o resultado **diga** o que ficou de fora.
- **Estado: aprovada (1/12/2026).** O proprietário ratificou a decisão D9 registada a 29/11 em [REM-004](../rem-004/decisoes.md): alternativa (a), com os critérios existentes de conta, valor e tolerância de ±3 dias, e a declaração explícita de «é outro movimento» auditada. Não altera o comportamento de XIMP-002. O caso de movimentos manuais criados **antes** da pré-visualização não está coberto por esta decisão e fica num issue separado ([#120](https://github.com/guiazca/home-erp/issues/120)).

<a id="d10"></a>
### D10 — Cobranças recorrentes: o que é um registo (DOM-002, DOM-003)
- **Comportamento atual:** pausar apaga cobranças vencidas por pagar; mudar o dia para um já passado faz desaparecer o período.
- **Alternativas:** (a) uma cobrança vencida é um registo e nunca se apaga (a DOM-002 passa a **P1**); (b) é uma previsão descartável.
- **Recomendação:** **(a)**; no DOM-003, manter a cobrança do período, vencida na data nova.

<a id="d11"></a>
### D11 — Emparelhar transferências (UI-019): gravidade e remédio
- **Facto novo:** a revisão cruzada **refez o estado nos ecrãs**, mas só com registos **novos**; os originais ficam anulados e deixam de se ver.
- **Pergunta:** «recuperação» exige repor os originais? **Sim → P0. Não → P1** (proposta) ou P2 (revisão).
- **Alternativas de remédio:** (a) confirmação que diga o que se perde; (b) «desemparelhar» que reponha (funcionalidade, em congelamento); (c) mostrar os anulados com «registar de novo».
- **Recomendação:** **(a)** antes da 1.0.0.

<a id="d12"></a>
### D12 — Gravidades em que a proposta contraria a revisão cruzada
- **FIN-004** (histórico mostra as 36 faturas mais antigas): proposta **P1**; revisão P2.
- **UI-001** (não há *logout*): proposta **P1**; revisão P2.
- **PRF-001** (lista corta nas 100): proposta **P2**, seguindo a revisão; **P1** se rever o mês neste ecrã for essencial.
- **Recomendação:** manter as propostas. **Não muda o NO-GO** em nenhum cenário.

## Antes da Release Candidate

<a id="d13"></a>
### D13 — Critérios de saída da 1.0.0
Aprovar, alterar ou rejeitar cada linha da
[proposta](criterios-1.0.0-proposta.md); fixar o número de execuções sem falha
(C-09) e os limites de desempenho (C-16; [proposta](achados/desempenho.md), com
50 000 movimentos como volume suportado a confirmar). **Recomendação:** aprovar
os critérios já e os números depois de medir no hardware de destino.

<a id="d14"></a>
### D14 — Ambientes e validação com dados reais
- `linux/amd64` em **hardware real**, fora da produção: qual?
- Extratos reais: **nenhum agente os deve receber** nem podem entrar no repositório. **Alternativas:** validares tu, localmente, com uma lista de verificação; ou aceitar a limitação, escrita. O mesmo extrato serve a C8 e o vencimento no dia de fecho (DOM-016).
- **Recomendação:** validação feita por ti.

<a id="d15"></a>
### D15 — Comportamentos existentes por definir
| Tema | Hoje | Recomendação |
| --- | --- | --- |
| BKP-017: versão não reconhecida | Passa sem reconhecimento | Exigir reconhecimento e gravar a versão real da build |
| BKP-009: administrador após restauro | Herda o estado do backup | Designar o administrador no servidor |
| DOM-017: fuso do agregado | Sempre `Europe/Lisbon` | Documentar como limitação da 1.0.0 |
| Secret scan deixou ficheiros sintéticos fora do git | Só no arquivo local; parte das reproduções não corre a partir do repositório | Autorizar versões sem os literais, ou aceitar |
| Controlador do Chrome do repositório (I-22) | Não desativa a rede de fundo | Corrigir (é instrumento de teste) |
| Arquivo bruto `data/qa-001-raw/` | Só neste Mac, ignorado pelo git | Fazeres uma cópia de segurança tua; contém só dados sintéticos |
| P2 e P3 | Sem processo | Aceitar um a um, por escrito, com contorno |
