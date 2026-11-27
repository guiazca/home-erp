# Critérios de saída da 1.0.0 — proposta

**Proposta da auditoria QA-001, por aprovar pelo proprietário.** Não é uma
recomendação GO/NO-GO e não autoriza nenhuma release. Os
[Gates](../../plans/00-roadmap-gates.md) continuam a aplicar-se. A data-alvo
(31/12/2026) não reduz nenhum critério.

A coluna «Hoje» descreve o que a auditoria **observou** até ao fecho, a 27/11, em
`71db752`. «Não cumpre» é uma observação; «Por avaliar» significa que
falta evidência, não que passa.

| N.º | Critério | Como se prova | Hoje |
| --- | --- | --- | --- |
| C-01 | **Zero P0 abertos** | Catálogo único de defeitos | **Não cumpre:** 5 P0 abertos no código auditado ou na operação, mais a SEC-001 corrigida só em branch; o P0 de login em produção continua aberto |
| C-02 | **Zero P1 abertos**, incluindo os [bloqueadores já decididos](bloqueadores-rc.md) | Idem | **Não cumpre:** 22 na proposta (entre 17 e 27 conforme as divergências) |
| C-03 | **Zero divergências financeiras**, até ao cêntimo, entre base, API, ecrãs, relatórios e exportações | Simulação de 5 anos com oráculo independente, sementes registadas, **EUR e BRL nunca somados**, comissão contada uma vez | **Não cumpre** (achados de finanças e de browser); a reconciliação geral coincidiu no resto |
| C-04 | **Nenhuma perda silenciosa nem duplicação** de movimentos | Importação, concorrência e resposta HTTP perdida | **Não cumpre** |
| C-05 | **Importação** (obrigatórios do proprietário): rastreabilidade de **cada linha**; nenhuma perda silenciosa; duplicações impedidas; pré-visualização = confirmação | Equação de reconciliação **fechada com dados do produto**, não por contagem externa; demonstrado também no ecrã | **Não cumpre** nos quatro |
| C-06 | **Operações financeiras atómicas** e corretas em concorrência | Um teste por cada par «operação contra o que a invalida», em várias rondas; invariantes verificados por instrumento independente | **Não cumpre** (CON-001, CON-015) |
| C-07 | **Idempotência** nas rotas que criam dinheiro ou obrigações, com **recuperação segura quando a resposta se perde** | Mesma chave em sequência, em paralelo, após reinício e após resposta perdida → um efeito; no browser, mensagem de resultado incerto | **Não cumpre** (CON-008, UI-003) |
| C-08 | **Isolamento entre households** e permissões | Matriz de rotas (anónimo, outro agregado, só leitura, revogado, membro, admin) com instrumento independente; interface coerente com as permissões | Sem violação encontrada no servidor; interface por corrigir; **repetir após as correções** |
| C-09 | **Backup:** um backup declarado com êxito **restaura sempre** | Backups sob escrita contínua, cada um ensaiado; contagem de falhas zero em N execuções a definir | **Não cumpre** (BKP-001, 002) |
| C-10 | **Retenção** nunca apaga o último backup comprovadamente restaurável | Originais danificados, pastas estranhas, paragens longas | **Não cumpre** (BKP-003, 004, 006) |
| C-11 | **Restauro, atualização e rollback seguros**: interrupção em **qualquer** fase, incluindo a do próprio rollback e a queda do PostgreSQL, deixa o estado anterior recuperável, **bloqueado** quando incerto, e **nunca** uma instância vazia e aberta | Injeção de falhas em cada fase, nas duas arquiteturas | **Não cumpre** (BKP-007, 008, 010, 011) |
| C-12 | **Autenticação:** limites que resistem a reinícios, a pedidos em simultâneo e a variantes do pedido; é possível terminar sessão | Ensaios contra nginx real; decisão sobre o ADR-0025 | **Não cumpre** (UI-001; BKP-005 na mitigação da 0.3.0); a `main` por corrigir da SEC-001 |
| C-13 | **Auditoria de dependências** triada, sem crítico ou alto explorável por resolver | `pnpm audit` e análise de alcance, na data da candidata | Por repetir na candidata |
| C-14 | **Percursos de browser** das funções essenciais, nos dois temas e nas larguras definidas | Suite no CI ou execução registada por candidata | **Por cumprir:** e2e 66/66 no commit auditado (fora do CI); larguras e temas percorridos com defeitos (UI-010, 012, 016); formulários abertos em tema claro e dispositivos reais por exercitar |
| C-15 | **Acessibilidade:** limitações **documentadas**; sem declarar conformidade sem prova | Verificações automáticas e manuais; leitor de ecrã real | **Parcial:** [limitações documentadas](acessibilidade.md); sem leitor de ecrã; seis defeitos P2 por avaliar pelo proprietário |
| C-16 | **Desempenho** medido isoladamente com 100, 1 000, 10 000 e 50 000 movimentos, com percentis e limites aprovados | Bloco de desempenho | **Por avaliar:** [medido](achados/desempenho.md) em arm64; **não há limites aprovados** (PRF-008) nem medição no hardware de destino. Contra os limites propostos, falham a importação grande, a memória e o ecrã de 5 000 linhas |
| C-17 | **CI** cobre o que estes critérios exigem, sem saltos silenciosos de verificações; **testes que falham quando a regra se parte** | [Matriz e mutação](achados/testes-ci.md); repetir a lista de mutações | **Não cumpre** (release sem integração; 9 mutações sobrevivem, incluindo o equilíbrio do livro) |
| C-18 | **Arquiteturas:** evidência em `linux/amd64` em **hardware real** (a produção prevista) | Ensaio em hardware, fora da produção | **Não cumpre** (só emulação) |
| C-19 | **Validação operacional** no ambiente de produção | **Só com autorização separada** | Não autorizada |
| C-20 | **Documentação** verdadeira e atualizada | Revisão contra o comportamento | **Não cumpre** (há afirmações contrariadas pelos achados) |
| C-21 | **Marca e Design System** tratados em separado, sem bloquear nem ser bloqueados por esta lista | — | Fora do âmbito |
| C-22 | **P2 e P3** só passam com **risco aceite e escrito**, um a um, com contorno | Registo de aceitação assinado pelo proprietário | Por fazer |
| C-23 | **Aprovação expressa do proprietário** | Registo | Por pedir |

**Nunca:** publicar só para cumprir 31/12/2026.

## Decisões que esta proposta pede

1. Aprovar, alterar ou rejeitar cada critério.
2. Para C-09 e C-16, fixar os números (execuções sem falha; limites de tempo).
3. C-18: que hardware `amd64`, fora da produção, pode ser usado.
4. C-11: aceitar o invariante **I13** como está (migrations por job explícito, que
   o arranque da API hoje não cumpre) ou substituí-lo por um ADR.
