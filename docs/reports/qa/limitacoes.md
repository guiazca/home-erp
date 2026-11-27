# QA-001 — Limitações e áreas não testadas

> Redigido por um agente que **não participou** na auditoria, a partir do mandato e dos relatórios originais; a coordenação conferiu contagens e caminhos.

Esta auditoria **não é cobertura total**. Não apaga defeitos confirmados: o catálogo tem P0 e P1 abertos. Abaixo está o que continua desconhecido, ordenado pelo risco para quem guardar finanças reais da família.

## Por ordem de risco

| N.º | Limitação | Porque importa | O que a fecha |
| --- | --- | --- | --- |
| 1 | **Nada foi corrigido e reauditado**, salvo a SEC-001 e a XSEC-007 em branches isoladas. Fases 3 a 5 por fazer | Os defeitos continuam no código auditado; as correções podem criar regressões | Correções autorizadas, teste que falhe antes, reauditoria independente, candidata avaliada de novo |
| 2 | **Produção não acedida.** Versão, exposição de rede, proxy, TLS, mitigações e backups reais desconhecidos. Dois P0 conhecidos aplicáveis a versões publicadas (login e SEC-001) | Uma correção na `main` ou numa branch não protege a instalação | Ação e validação do proprietário, com autorização separada |
| 3 | **Recuperação:** faltam fases de interrupção, interromper o rollback, disco cheio nos volumes de ficheiros, agente e PostgreSQL, corte de energia, dumps maliciosos, muitos ficheiros e mais de 100 000 movimentos. BKP-015 não executada | O backup é a última defesa; já falha nos cenários corridos | Injeção de falhas em todas as fases, após as correções |
| 4 | **Oráculo de restauro com 19 de 50 tabelas vazias** (cartões, faturas de cartão, parcelas, orçamentos, câmbio, entre outras). Adulteração com somas recalculadas passa | A fidelidade desses dados não foi comparada tabela a tabela | Repetir sobre o conjunto de cinco anos, com todas as tabelas povoadas |
| 5 | **Sem hardware amd64, Debian nem Proxmox.** Emulação só em parte; suite de atualização do commit auditado nunca em amd64; imagens publicadas nunca testadas | É o destino previsto | Ensaio em hardware fora da produção, com as imagens que seriam instaladas |
| 6 | **Nenhum extrato bancário real.** Millennium, BB e Bradesco com ficheiros sintéticos. C8, adiantamentos e DOM-016 sem validação | A importação regular é o uso central; as gravidades de IMP-004, 007 e TRC-003 dependem do formato | Validação pelo proprietário em ambiente controlado, sem os dados entrarem no repositório nem nos agentes |
| 7 | **Cenários A e D «na web» são uma réplica em guião.** O mês diário não foi percorrido no browser; vários caminhos de importação nunca foram vistos no ecrã | O que a pessoa fará é no ecrã | Percurso diário real no browser, com oráculo |
| 8 | **Ecrãs não reconciliados com os cinco anos.** O conjunto nunca foi aberto no browser; valores na interface só por amostra | Um valor certo na API pode aparecer errado ou ficar fora de vista | Comparar ecrã a ecrã com o oráculo |
| 9 | **Reconciliação incompleta:** «comprometido», filtros de listas, exportações e calendário, extrato por conta, auditoria de contratos em volume. Fuzz sem edição geral, faturas, recorrências ou eventos, com três falhas conhecidas silenciadas. Determinismo só no volume pequeno | Podem existir divergências não vistas; falhas silenciadas podem esconder outras vizinhas | Alargar oráculo e fuzz depois das correções |
| 10 | **Segurança por fechar:** XSS só código; segredos em logs e divulgação de dados quase sem teste; cabeçalhos e fórmulas CSV em parte; enumeração por tempo não medida; CORS não repetido através do nginx. *(Convites expirados, CORS na API e o fim das sessões após reposição foram verificados pela coordenação depois do crítico: passaram.)* | São dados financeiros e familiares | Testes dirigidos a cada ponto |
| 11 | **BKP-005 sem reprodução independente às cegas** (bloqueada). Não há prova de que não existam outras variantes. A reauditoria orientada não a substitui | Afeta a contenção do login | Revisão humana |
| 12 | **Dependências:** só os avisos de produção têm triagem; os restantes do conjunto de 50 não, e a imagem leva dependências de desenvolvimento (SEC-003). Sem análise da imagem ou do sistema base. Pacotes classificados «não alcançáveis» sobretudo por leitura | A triagem envelhece e não cobre a imagem instalada | Auditoria da imagem candidata, na data |
| 13 | **Linha de base de ponta a ponta só no fecho:** os 17 smokes (685/0) e o e2e (66/66) correram em `71db752` **uma** vez, com a API direta e um proxy próprio, depois do crítico. Passam com todos os defeitos do catálogo presentes | Verde não significa correto; não foi a stack de produção | Repetir na stack da candidata |
| 14 | **Funcionamento prolongado:** nunca horas ou dias; temporizador de 6 h não observado; relógio do contentor não mudado | Recorrências, backups e memória dependem do tempo | Ensaio prolongado com relógio controlado |
| 15 | **Concorrência:** rotas de backup, importação contra arquivo de conta, categoria arquivada, mais de 20 pedidos, vários pares só pela API. P3 sem revisão. Causa da falha intermitente do PostgreSQL desconhecida | Pode reaparecer em uso real | Testes por par de operações; instrumentar a ligação |
| 16 | **Browser:** só Chrome sem interface; sem Safari, Firefox, telemóveis, toque ou cliques por coordenadas; muitos cliques por guião; backup só com respostas simuladas, sem agente real no ecrã; há botões, formulários e filtros por exercitar | O uso familiar inclui telemóvel; o restauro faz-se pelo ecrã | Percursos em dispositivos reais e com o agente real |
| 17 | **Acessibilidade:** sem leitor de ecrã, sem zoom real, sem revisão humana nem cruzada dos defeitos | Ver relatório próprio | Sessão com tecnologia de apoio |
| 18 | **Desempenho:** sem limites aprovados, sem hardware de destino, Mac com outras aplicações e swap alto; sem investimentos, backup, convites, tempo de restauro, mais de 50 000; sem revisão cruzada, salvo a parte de interface | Os tempos não se transferem para o servidor | Aprovar limites e medir no destino |
| 19 | **Testes e CI:** scripts shell não mutados; cobertura não medida; qualidade dos testes por amostra; proteção de branch não verificada; achados sem revisão cruzada (TST-001 repetido pela coordenação). Com o relógio deslocado para o futuro, 4 testes de acesso não são validáveis: o Prisma preenche as datas com o relógio real ([detalhe](evidence/tst-001-fix/README.md)) | A suite verde não prova as garantias | Mutar scripts, levar as verificações ao CI com autorização |
| 20 | **Independência:** um só modelo de IA; revisões receberam as alegações; vários resultados de um só auditor (a XIMP-001, P1, foi depois repetida pela coordenação) | Pontos cegos comuns; um PASSOU isolado vale menos | Revisão humana dos P0, P1 e das áreas «OK» |
| 21 | **Evidência:** relatórios integrais fora do git (arquivo local do Mac); parte das reproduções não versionada ou dependente de módulos locais; capturas não versionadas no bloco browser; nem todos os achados têm todos os campos da secção 24 | Sem isto, é difícil reproduzir mais tarde | Preservar uma versão sanitizada e autónoma |
| 22 | **Conduta e preparação:** houve contornos de restrições, sondagem, uma escrita de cerca de 3,66 GB, uma declaração de limpeza falsa (detetada) e tráfego do Chrome com destino não verificado. Sem registo de leitura do `AGENTS.md`, issues e auditorias anteriores | Afeta a confiança no processo; não encontrei indício de envio de dados da aplicação, o que não é prova | Mitigações já registadas nos incidentes; decisão do proprietário |

## Comparação com a auditoria anterior (documento 23)

A anterior foi sobretudo por leitura de código, com sequências aleatórias pela API. «Contradiz» refere-se ao que esta auditoria observou em `71db752`; não significa que a correção específica nunca tenha funcionado.

| Afirmação do documento 23 | Resultado agora | Prova |
| --- | --- | --- |
| Sequências aleatórias sem divergências nem 5xx | **Não generaliza.** Com tarifas e outras entradas há divergências e erros 500 | FIN-001, 002, 005, 007; PRF-002 |
| Restauro já não devolve sessões, ligações e convites; ensaio 139/139 | Confirmado no restauro normal. **Contrariado** como garantia no rollback para 0.3.0 (sessão terminada volta) | BKP-012; suite atual 161/161 |
| Faturas além de 24 | Confirmado na API até 120 parcelas; ecrã não verificado. Há outros cortes de listas | FIN-004, PRF-001 |
| Mesmo pagamento já não se regista duas vezes (extrato do banco e do cartão) | Ordens sequenciais recusam. **Contrariado** como proteção geral | IMP-008, IMP-009 |
| Cobranças deixam de acabar ao fim de seis períodos | **Contrariado em parte:** após paragem longa ficam buracos; temporizador não observado | DOM-005 |
| Anular o pagamento liberta a cobrança | Confirmado em sequência; em corrida fica presa | CON-015 |
| CSRF verificada através do nginx | Confirmada na API; **não repetida através do nginx** | relatório de segurança |
| Transações permite anular | Confirmado, mas só para o que a lista mostra ou a pesquisa encontra | PRF-001 |
| Importação recusa categoria de tipo errado e não pré-seleciona | Recusa confirmada; pré-seleção não verificada | cenário G |
| «0,00» na coluna não usada já não impede créditos | **Não confirmado:** a combinação exata não aparece na evidência | cenário F |
| Linhas noutra moeda e BRL em conta EUR recusadas | Esses casos recusados. O inverso (EUR em conta BRL) grava 1:1; há ligação e mapeamento de moeda permissivos | IMP-015, TRC-019, TRC-020 |
| Backups agendados param com o sistema bloqueado | Confirmado para a manutenção | bloco backups |
| Script de restauro morto já não desbloqueia escritas | Morte do agente mantém bloqueio nas fases vistas. **Contrariado na classe do problema:** com o PostgreSQL em baixo há rollback falso e desbloqueio | BKP-010 |
| `recover.sh` já bloqueia antes do backup de segurança | Corrida não executada; pela interface há escritas fora do backup | BKP-015, BKP-008 |
| CSV anual inclui não convertidos | Só se contaram as linhas | bloco finanças |
| Pagar cobrança em falta fecha o alerta | Sequencial observado; em corrida reabre; há alerta falso com fatura paga | CON-004, DOM-004 |
| Fatura zero ou negativa já não fica vencida | Confirmado | domínio 07 |
| Mudar o dia já não cria segunda cobrança no período | **Contrariado.** E o teste de regressão relacionado falha entre os dias 6 e 25 | DOM-001, DOM-003, CON-009, TST-001 |
| Registo sem convite limitado; login contra mudança de palavra-passe; só leitura não renomeia a pessoa; ligação importada atómica; pesquisas fora dos logs; atrasos além de 60 dias | **Não confirmados** de forma específica (a rotação de sessão na mudança de palavra-passe passou) | — |
| D14: dashboard igual ao calendário | Confirmado no cenário; o orçamento não usa a mesma regra | DOM-004 |
| Botão de desbloqueio retirado; recuperação no servidor | O texto do ecrã não foi verificado; o caminho no servidor **falha** em fases testadas | BKP-007, BKP-011 |
| Restauro sem base de destino tratado e ensaiado | **Contrariado** após interrupção | BKP-007, 010, 011 |
| Investimentos registam o autor | Não verificado; há outras escritas sem autor | CON-013 |
| D12–D17 resolvidas | D12 contrariada em casos de rollback, interrupção e troca de administrador; D13, D15 e D17 com defeitos; D16 sem duplicar no par entre contas | BKP-009, 011, 012; DOM-015; FIN-001, 002; DOM-001; CON-004 |
| «Por corrigir»: só a enumeração de email, baixa | **Já não descreve o estado conhecido** | catálogo |

Do que o documento 23 declarou **não examinado**, foram agora vistos em parte os ecrãs, o câmbio, o relatório de benefícios (PRF-002) e as dependências de produção. **Continuam por examinar:** extratos reais, leitor de ecrã e hardware amd64.

Fora do documento 23, também se contrariam o *logout* dado como existente (UI-001) e a expressão «confirmação atómica» da importação (IMP-014).
