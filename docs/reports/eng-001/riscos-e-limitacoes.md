# ENG-001 — Riscos e limitações

**Data:** 27/11/2026.

## Riscos, por ordem

| N.º | Risco | Efeito | O que o reduz | Estado |
| --- | --- | --- | --- | --- |
| R-01 | **A produção continua exposta.** SEC-001, BKP-005 e os P0 de backup existem nas versões publicadas; a produção não foi vista | Perda de dados ou acesso indevido | D2 (ação tua). **Integrar PR não protege nada** sem release instalada | Aberto |
| R-02 | **31/12/2026 pode não ser alcançável.** 34 dias; o plano propõe 68 a 71 PR em 28 pacotes, cerca de 2 por dia, **com um só aprovador**, e ainda a QA-002 e a validação em hardware. Não há base para estimar o esforço | Pressão para baixar critérios ou juntar correções em PR grandes | Ondas por risco, limite de trabalho em curso, ponto de controlo a 15/12 (DE-14). A qualidade prevalece | Aberto |
| R-03 | O #35 não ser integrado antes de **06/12** | CI vermelho nos dias 6 a 25, que esconde falhas reais | Integrado a 27/11 | **Fechado** |
| R-04 | **`main` sem proteção técnica.** O GitHub Pro não está ativo; a D17 na rotina é só *prompt*; a credencial da rotina pode escrever na `main` | Uma alteração entra sem revisão | P0-4; entretanto, verificar `git log origin/main` depois de cada execução | Aberto |
| R-05 | A configuração nova da rotina **ainda não correu** | Conectores, `gh` e cumprimento do *prompt* por confirmar; sem `gh`, publica a branch e o PR fica por abrir | Ler o registo de 28/11 | Aberto |
| R-06 | O `Bash` da rotina mantém acesso à rede | Instruções vindas de fora, junto de uma credencial com escrita | Conectores e ferramentas de web já retirados (27/11); o resto só pelo *prompt* e pela P0-4 | Reduzido |
| R-07 | **Um só modelo de IA** implementa, revê e faz QA | Pontos cegos comuns | Instrumentos independentes; revisão humana dos P0 e P1 | Permanente |
| R-08 | As correções criam regressões, sobretudo em dinheiro, restauro e importação | Novos defeitos com a suite verde (a QA-001 mostrou que ela não protege) | R2.1 antes de tocar no livro; QA independente em R3; auditoria por onda; zonas de colisão | Mitigado em plano |
| R-09 | Cada migration torna os backups anteriores «de esquema antigo» | Restauro mais delicado durante a remediação | Cadeia de restauro antes da primeira migration; uma de cada vez | Mitigado em plano |
| R-10 | **O CI não cobre** backup, browser, smokes nem imagens; uma alteração só em documentação salta o `test:release`, que inclui o teste do documento 24 | Verde sem validar o que importa | Testes locais obrigatórios pelo Standard; R1.9 | Aberto |
| R-11 | O repositório **apaga a branch depois do merge** | Perder histórico de evidência | O #37 sai de uma branch própria. **Não apagar `docs/qa-001-deep-audit`** | Mitigado |
| R-12 | Conflito entre o #36 e o #37 em `01-current-state.md`; o PR da ENG-001 assenta no #37 | Resolução mal feita | Ordem #35 → #36 → #37 → ENG-001; juntar a `main` na branch seguinte e deixar o CI correr, sem `push --force` | Conhecido |
| R-13 | A `main` passa a ter **guiões que reproduzem falhas abertas** | Perigoso se o repositório for tornado público ou partilhado | Rever antes de qualquer mudança de visibilidade | A aceitar com o #37 |
| R-14 | Parte da evidência bruta está **só no Mac** | Reproduções perdidas se o disco falhar | Cópia de `data/qa-001-raw/` (D15) | Aberto |
| R-15 | O Standard tornar-se burocracia ou não ser cumprido | Tempo gasto, ou regras só no papel | Classes de risco; revisão no fecho de cada frente | A observar |
| R-16 | Minutos do GitHub Actions: cada PR corre o CI, com integração quando toca na API | Quota esgotada trava as integrações | Medir na onda 1 | Por medir |

## Limitações desta sessão

- **Nenhum defeito foi reproduzido de novo** para o plano. O código da `main` é
  igual ao auditado (de `71db752` a `334040b` só mudou documentação), mas cada
  defeito reconfirma-se ao começar o pacote.
- **O agrupamento é uma hipótese.** Assenta nos achados, nas causas comuns do
  catálogo e em pesquisa dirigida no código, **não numa leitura completa** dele. As
  zonas de colisão podem estar incompletas.
- A lista de elegíveis da rotina **não foi validada** executando as correções na
  cloud.
- Os números do plano foram verificados contra o catálogo por um guião temporário,
  que **não** está no repositório. Alterações posteriores ao plano são à mão.
- **Revisão de dados sensíveis do #37:** por padrões e amostras. Os 1 089
  ficheiros não foram lidos um a um.
- **Rotina:** a remoção dos conectores está confirmada pela resposta da API, não
  por uma execução.
- **Node 22:** a reprodução local guardou só as contagens de ficheiros; as
  contagens de testes citadas são as do CI do #35. A revisão do #35 correu em
  Node 24.
- **Revisão do #36:** não construiu imagens a partir do PR, não correu o
  `nginx.conf` do produto ao vivo (só o da contenção, com a mesma regra), nem
  integração local, `amd64`, Debian, 0.2.0, Portainer, OnPromise ou proxy à
  frente. Depois da primeira revisão houve dois commits só de documentação
  (`e405724` e `9d68a28`), ambos revistos: **`APPROVE` em `9d68a28`**. As reversões
  foram ensaiadas numa stack 0.3.0 descartável.
- A versão **instalada** em produção e a sua topologia continuam desconhecidas.
- Na entrega inicial, o Standard, o plano, a reserva e os critérios da QA-002 não
  tinham revisão independente. A revisão do #38 fez-se antes da integração; o
  veredicto está nos comentários do PR. Não leu todos os achados, ADR e
  documentos da constituição.
- Continuam válidas as [limitações da QA-001](../qa/limitacoes.md).
