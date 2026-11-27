# QA-001 — Matriz de cobertura

> Redigido por um agente que **não participou** na auditoria, a partir do mandato e dos relatórios originais; a coordenação conferiu contagens e caminhos.

**Como ler.** Commit auditado: `71db752`. Salvo indicação, tudo correu num Mac arm64, com dados sintéticos. PASSOU significa executado, sem defeito **no que foi executado**; não prova ausência de defeitos. Nas linhas de processo ou de restrição, significa cumprido segundo o registo. FALHOU significa executado com defeitos (IDs do [catálogo](catalogo-de-defeitos.md)), mesmo que parte da linha tenha passado. PARCIAL indica o que falta; «só código» não é execução. Um item sem relato de execução é NÃO TESTADO. Auditores, revisores e coordenação são o mesmo modelo de IA. Muitos resultados PASSOU vêm de um só auditor e de uma só execução. As contagens são de linhas, algumas agrupadas, e **não são uma percentagem de cobertura**.

## Resumo

| Secção | PASSOU | FALHOU | PARCIAL | NÃO TESTADO | BLOQUEADO | Linhas |
| --- | --- | --- | --- | --- | --- | --- |
| 4 Preparação | 9 | 0 | 4 | 3 | 0 | 16 |
| 5 Independência | 3 | 0 | 6 | 0 | 1 | 10 |
| 6 Aplicação no browser | 4 | 14 | 10 | 1 | 0 | 29 |
| 7 Simulação de cinco anos | 23 | 3 | 6 | 0 | 0 | 32 |
| 8 Finanças | 8 | 21 | 4 | 0 | 0 | 33 |
| 9 Importação | 15 | 36 | 3 | 0 | 0 | 54 |
| 10 Cartões de crédito | 14 | 5 | 5 | 0 | 0 | 24 |
| 11 Cartões alimentação | 5 | 4 | 0 | 0 | 0 | 9 |
| 12 Contratos e recorrências | 7 | 13 | 0 | 0 | 0 | 20 |
| 13 Segurança | 20 | 5 | 7 | 0 | 0 | 32 |
| 14 Concorrência e resiliência | 7 | 15 | 3 | 0 | 0 | 25 |
| 15 Backup e rollback | 8 | 19 | 4 | 0 | 0 | 31 |
| 16 Visual e utilização | 3 | 11 | 5 | 2 | 0 | 21 |
| 17 Acessibilidade | 6 | 5 | 5 | 1 | 0 | 17 |
| 18 Localização e tempo | 7 | 5 | 3 | 0 | 0 | 15 |
| 19 Desempenho | 7 | 4 | 8 | 0 | 0 | 19 |
| 20 Testes aleatórios | 12 | 2 | 2 | 0 | 0 | 16 |
| 21 Suite de testes | 2 | 6 | 8 | 0 | 0 | 16 |
| 22 CI | 3 | 4 | 7 | 0 | 0 | 14 |
| **Total** | **163** | **172** | **90** | **7** | **1** | **433** |

## Secção 4 — Preparação

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| 1. Ler o `AGENTS.md` | NÃO TESTADO | Sem registo escrito da leitura |
| 2. Roadmap, Gates, invariantes, política de desenvolvimento | PARCIAL | Invariantes no inventário e Gates ligados nos critérios; sem registo de leitura do conjunto |
| 3. Documento de congelamento | PARCIAL | O README liga-o e usa o commit de referência; sem registo de leitura |
| 4. ADRs aplicáveis | PARCIAL | Mapa no inventário e ADRs citados; sem registo de que todos foram lidos |
| 5. Regras financeiras e decisões aprovadas | PASSOU | `01-inventario.md`; C2–C11 e D13–D17 confrontadas pelos blocos |
| 6. Issues abertas | NÃO TESTADO | Nenhum relato |
| 7. Auditorias anteriores sem as assumir | NÃO TESTADO | Auditores instruídos a não ler o doc 23; sem consulta registada antes do fecho. A comparação está nas limitações |
| 8. Branch, commit local e remoto | PASSOU | Registo de execuções |
| 9. Alterações locais e preservação | PASSOU | Árvore limpa no arranque |
| 10. Ambientes, bases, contentores, volumes, processos | PASSOU | Registo de execuções |
| 11. Provar que os alvos são de desenvolvimento | PASSOU | Secção «Prova de que o alvo é desenvolvimento» |
| 12. Reservar áreas no registo diário | PASSOU | `334040b`; a reserva ainda tem de ser retirada |
| 13. Matriz de funcionalidades, regras, riscos e cobertura | PARCIAL | Inventário de ecrãs, rotas e regras; sem matriz de riscos e cobertura antes da execução |
| 14. Configuração inicial e versões | PASSOU | Registo de execuções |
| Referência `71db752` e commits posteriores | PASSOU | README e registo |
| Comparar documentação, código, base e comportamento | PASSOU | Feito; divergências em FIN-013, BKP-016, TST-015 |

## Secção 5 — Independência

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Distribuir por agentes especializados | PASSOU | Relatórios por bloco; mesmo modelo de IA |
| Investigar sem depender dos outros | PARCIAL | Uma pesquisa da concorrência incluiu o doc 23 (I-18); a reauditoria recebeu o mecanismo da BKP-005 (I-19) |
| Revisão cruzada: segurança | PARCIAL | SEC-001, mitigação e SEC-002 a 004 revistas; o isolamento usou o guião do repositório |
| Revisão cruzada: integridade financeira | PARCIAL | FIN-001 a 006, FIN-008 e DOM-001 a 010; a reconciliação, DOM-011 a 015 e outros FIN não |
| Revisão cruzada: importação e conciliação | PARCIAL | As 22 IMP e 7 TRC; os achados XIMP e os restantes TRC não |
| Revisão cruzada: backups e recuperação | PARCIAL | Os P0 e P1, exceto BKP-005, e a BKP-017; os outros P2 e P3 não. A coordenação repetiu P0 com guiões do revisor |
| Revisão cruzada: frontend | PARCIAL | 9 afirmações; os defeitos de acessibilidade e a maioria dos P2 e P3 não |
| Reprodução independente às cegas da BKP-005 | BLOQUEADO | Um classificador de segurança parou o revisor (I-16); não repetido |
| Declarar limitações de independência | PASSOU | README |
| Não apresentar revisão própria como independente | PASSOU | Catálogo e achados distinguem as repetições |

## Secção 6 — Executar a aplicação

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Iniciar a aplicação e abrir o frontend num browser | PASSOU | Chrome sem interface; Vite e `dist`; nginx só em fluxos específicos |
| Sem novas dependências estruturais | PASSOU | Controladores do repositório e próprios |
| Login | FALHOU | UI-003 (servidor inacessível sem mensagem); erros e limite passaram |
| Logout | FALHOU | UI-001 |
| Navegação entre páginas | PASSOU | 22 ecrãs sem exceções JS; só 503 do backup sem agente |
| Todos os menus | PARCIAL | Ligações e menu estreito; UI-013 |
| Todos os botões | PARCIAL | Há controlos por acionar; UI-027 |
| Todos os formulários | PARCIAL | Amostra larga, com faltas; UI-002, UI-003, UI-014, UI-018, UI-022, UI-027 |
| Todos os filtros | PARCIAL | Faltam combinações (calendário, entre outras) |
| Todos os diálogos | PARCIAL | 23 medições e 5 de foco; não todos |
| Confirmações e cancelamentos | FALHOU | UI-019; outras ações sem confirmação ficaram como observação |
| Seletores de datas | PARCIAL | Mês e ano usados (UI-017); o seletor nativo de data não foi aberto, as datas foram postas por guião |
| Paginação | FALHOU | PRF-001, FIN-004, UI-008 |
| Ordenação | NÃO TESTADO | Nenhum relato. Pesquisa de texto feita no fecho não encontrou controlos de ordenação na web (só código) |
| Pesquisa | FALHOU | UI-021 |
| Exportações | PARCIAL | Movimentos reconciliados (139 linhas); CSV anual descarregado e não reconciliado no browser |
| Importações | FALHOU | XIMP-001, IMP-001, IMP-010, IMP-021, IMP-022, TRC-004, TRC-018, TRC-022, UI-025 |
| Mensagens de sucesso e erro | FALHOU | UI-003, UI-013, UI-014, CON-018 |
| Estados vazios | FALHOU | UI-021, UI-004; o agregado vazio passou em 22 ecrãs |
| Estados de carregamento | FALHOU | UI-021, UI-004 (atraso simulado) |
| Estados de indisponibilidade | FALHOU | UI-004, UI-003 |
| Operações interrompidas | FALHOU | UI-003, CON-018, PRF-004 |
| Atualização da página | FALHOU | UI-022 |
| Navegar para trás e para a frente | FALHOU | UI-022 |
| Vários separadores | FALHOU | UI-018, IMP-008 |
| Monitorizar consola e rede | PARCIAL | Exceções e estados HTTP por cenário; sem registo completo da consola por fluxo; não captada no CON-018 |
| Capturar evidências dos defeitos | PARCIAL | Há capturas; no repositório não vi imagens do bloco browser, só no arquivo local |
| Inventariar ecrãs e controlos com resultado | PARCIAL | `inventory.json` e tabela por ecrã no relatório do bloco; sem estado versionado por controlo |
| Não declarar cobertura total | PASSOU | Lacunas declaradas |

## Secção 7 — Simulação de cinco anos

Os dados de cinco anos foram comparados pela API e pela base. **Nunca foram abertos no browser.**

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Dados exclusivamente sintéticos | PASSOU | Gerador do bloco finanças |
| Gerador determinístico com seed | PARCIAL | Seed registada; determinismo só no volume de 1 205 movimentos; datas fixas, não testado noutro dia |
| Vários households independentes | PASSOU | 3 |
| Pessoas com e sem login | PASSOU | Gerador |
| Administrador, acesso total e só leitura | PASSOU | MEMBER e VIEWER; uma escrita do VIEWER recusada |
| Contas portuguesas em EUR | PASSOU | Gerador e oráculo |
| Contas brasileiras em BRL | PASSOU | Idem |
| Contas arquivadas e reativadas | PASSOU | Gerador e cenário S1 |
| Cartões de crédito | PASSOU | Gerador |
| Cartões alimentação | PASSOU | Gerador |
| Carteiras e ativos (escopo atual) | PASSOU | Só registo |
| Salários, rendimentos e despesas | PASSOU | Código do gerador executado |
| Milhares de movimentos | PASSOU | 8 991 e 55 790 |
| Transferências nacionais e internacionais | FALHOU | FIN-001, FIN-002, FIN-003 |
| Tarifas bancárias | FALHOU | FIN-001, FIN-002 |
| Compras parceladas | PASSOU | Até 48 |
| Pagamentos antecipados | PASSOU | Gerador e oráculo |
| Pagamentos parciais | PASSOU | Idem |
| Excedentes em cartões | PASSOU | Idem |
| Reembolsos integrais e parciais; devoluções | PASSOU | S2; a limitação C8 observou-se |
| Contratos de serviços | PASSOU | Gerador |
| Alterações históricas de preços | PASSOU | S3 |
| Descontos com validade | PASSOU | S3 |
| Recorrências | PARCIAL | Geradas; no calendário só comparadas em cenário à parte (S4) |
| Orçamentos mensais | PARCIAL | «Comprometido» não verificado pelo oráculo |
| Faturas de eletricidade, água e outros | FALHOU | FIN-004 |
| Eventos financeiros manuais | PASSOU | Calendário comparado |
| Extratos sobrepostos | PARCIAL | Não estão nos cinco anos (uma importação de 25 linhas); testados no bloco de importação |
| Extratos com erros e duplicados | PARCIAL | Idem |
| Cancelamentos e correções auditadas | PARCIAL | Anulações reconciliadas; o rasto de auditoria não foi verificado na simulação |
| Várias escalas | PASSOU | À mão, 1 205, 8 991, 55 790; desempenho de 100 a 50 000 |
| Não entrar em Gates fechados | PASSOU | Investimentos só registo |

## Secção 8 — Auditoria financeira

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Referência de cálculo independente | PASSOU | Oráculo em micro-unidades; 4 de 4 erros injetados detetados |
| Comparar com a base de dados | PASSOU | 0 transações desequilibradas nos cenários |
| Comparar com a API | FALHOU | FIN-001, FIN-002, FIN-005 |
| Comparar com o dashboard | PARCIAL | API igual ao relatório; no ecrã só amostras (um saldo grande) |
| Comparar com extratos de conta | PARCIAL | Saldos iguais; a lista filtrada por conta não foi executada |
| Relatórios mensais | FALHOU | FIN-002 |
| Relatórios anuais | PARCIAL | API e CSV iguais; linhas de categoria e não convertidos só contadas |
| Orçamentos | FALHOU | DOM-004; gasto e disponível iguais |
| Exportações CSV | FALHOU | FIN-003; contabilístico e JSON iguais |
| Calendário financeiro | FALHOU | DOM-001, DOM-003, DOM-005; filtros não verificados |
| Faturas de cartão | FALHOU | DOM-014 (estado), FIN-006; valores iguais |
| Compromissos futuros | FALHOU | DOM-001 a DOM-005, DOM-013, CON-002, CON-009 |
| Conservação dos valores | PASSOU | Por moeda, na base |
| Precisão decimal | FALHOU | UI-028, DOM-011, FIN-008; a API devolve texto exato |
| Arredondamentos | FALHOU | FIN-008; meio-par cambial passou |
| Valores negativos | PASSOU | Faturas negativas, saldo inicial negativo, montante negativo recusado |
| Zero | FALHOU | FIN-007, DOM-011 |
| Valores muito elevados | FALHOU | FIN-007, UI-028 |
| Taxas manuais e ausência de taxa | PASSOU | Regra dos 31/32 dias, sem inversa |
| Saldos históricos | PASSOU | Mensais; por pessoa de 6 em 6 meses |
| Moedas diferentes | FALHOU | FIN-003, DOM-012, IMP-015, TRC-019 |
| Tarifas em transferências | FALHOU | FIN-001, FIN-002 |
| Estornos | PASSOU | Benefícios e cenários de domínio |
| Saldos iniciais | FALHOU | CON-014; valores sequenciais iguais |
| Cancelamentos | FALHOU | CON-015, UI-019 |
| Reembolsos | FALHOU | CON-001; sequenciais iguais |
| Alterações de categorias | FALHOU | CON-012; valores iguais |
| Operações retroativas | FALHOU | DOM-015 (preço); movimentos retroativos sem cenário isolado |
| Movimentos de pessoas diferentes | FALHOU | FIN-002; totais filtrados iguais |
| Consistência entre todas as vistas | FALHOU | Pelos IDs acima; ecrãs só por amostra |
| Nunca somar EUR com BRL | PARCIAL | Separados na API; FIN-011 é suspeita não vista no ecrã; não percorrido ecrã a ecrã |
| Transferência fora de receita e despesa; tarifa uma vez | FALHOU | FIN-001, FIN-002; o total da despesa conta uma vez |
| Investigar qualquer diferença | PASSOU | As verificações falhadas foram atribuídas |

## Secção 9 — Importação e deduplicação

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| A: importação diária de um mês (dias 06, 07, 08 em diante), com contagem e saldos | PASSOU | Pela API sem declarações; sementes 20261126, 4242, 99 (créditos por escolher, como previsto) |
| A: o mesmo com as escolhas por omissão da web | FALHOU | IMP-001, XIMP-002. **Réplica em guião, não browser** |
| A: só entram movimentos genuinamente novos após confirmação | FALHOU | IMP-001, XIMP-002 |
| B: mesmo ficheiro duas vezes | FALHOU | IMP-008 (linha de pagamento de cartão); despesas passaram |
| B: dez vezes | PASSOU | Extrato bancário, 85/85, pela API |
| B: sessões diferentes | PASSOU | Duas sessões e dois membros, pela API |
| B: separadores diferentes | FALHOU | IMP-008, IMP-001 |
| B: em simultâneo | FALHOU | IMP-008, IMP-009; 20 e 600 linhas, 2 e 10 pedidos, corretas |
| C: duas compras legítimas iguais | FALHOU | IMP-001 |
| C: nada eliminado em silêncio | FALHOU | TRC-004, IMP-001, XIMP-002 |
| C: investigar a impressão digital | FALHOU | IMP-001, IMP-012 |
| C: preservar a decisão humana | FALHOU | IMP-001 (a web envia a declaração sem a mostrar) |
| D: 01–15, 10–20, 15–31, mês, mês de novo (API) | PASSOU | 48, 65, 85, 85, 85; diferença 0 |
| D: o mesmo com escolhas por omissão (réplica) | FALHOU | IMP-001, XIMP-002 |
| E: descrição alterada | PASSOU | «Talvez», por marcar; pela API sem declaração cria 2.º movimento |
| E: data contabilística diferente | PARCIAL | +1 dia «Talvez»; +4 dias «Novo»; sem regra decidida nem ID |
| E: data-valor diferente | PASSOU | Reconhecida como duplicado |
| E: identificador ausente | PASSOU | Reconhecido como duplicado |
| E: identificador repetido ou inconsistente | FALHOU | IMP-002 |
| E: ordenação diferente | FALHOU | TRC-004; reimportação em ordem inversa passou |
| E: espaços ou acentuação | FALHOU | IMP-012 (pontuação, texto não latino); espaços e acentos passaram |
| E: sinal incorreto | PARCIAL | Chega como «Novo»; sem regra nem ID |
| E: moeda incorreta | FALHOU | IMP-015, TRC-019, TRC-020; a coluna USD foi recusada na confirmação |
| F: CSV vazio | PASSOU | 400, com mensagem genérica |
| F: linhas incompletas | FALHOU | IMP-018, IMP-004 |
| F: cabeçalhos diferentes | FALHOU | IMP-006, TRC-020; coluna em falta recusada |
| F: separadores diferentes | FALHOU | TRC-018; `;`, `,`, tabulação e barra vertical passaram |
| F: BOM | PASSOU | API e ecrã |
| F: codificações suportadas | FALHOU | IMP-016 (UTF-16), IMP-021 |
| F: vírgula e ponto decimal | FALHOU | IMP-005, XIMP-001 |
| F: valores entre aspas | FALHOU | IMP-003, TRC-003 (CR); aspas bem formadas passaram |
| F: datas inválidas | FALHOU | IMP-019 |
| F: colunas extra | FALHOU | IMP-006, IMP-017 |
| F: linhas truncadas | FALHOU | IMP-018; o erro é detetado na 1.ª leitura |
| F: ficheiros demasiado grandes | FALHOU | PRF-003, PRF-004; 5 001 linhas e excesso de tamanho recusados |
| F: conteúdo inesperado | FALHOU | IMP-016; HTML e binário recusados |
| G: manual antes da importação | FALHOU | IMP-010 |
| G: importação antes do manual | PARCIAL | Ficam 2 sem aviso; a TRC-013 cobre só o manual após a pré-visualização |
| G: conciliação posterior | FALHOU | IMP-010; ligar funciona pela API |
| G: cancelamento antes de reimportar | PASSOU | API |
| G: alteração de categoria | PASSOU | API |
| G: movimento já reembolsado | PASSOU | API |
| G: pagamento de cartão já registado | FALHOU | IMP-008, TRC-014 |
| G: movimento ignorado | FALHOU | IMP-011, XIMP-002 |
| G: importação abandonada | PASSOU | API |
| G: confirmação parcial | FALHOU | IMP-011, TRC-008; a nova leitura ficou correta |
| G: falha durante a confirmação | FALHOU | IMP-014 |
| G: repetição após falha | PASSOU | Sem duplicar, incluindo após `SIGKILL` |
| H: conciliar dois extratos e reimportar ambos | PASSOU | API: EUR/EUR, EUR/BRL, ambíguos, concorrência |
| H: proveniência das duas linhas e sem duplicação (D16) | FALHOU | IMP-008 (par banco e cartão), TRC-008; no par entre contas não houve duplicação |
| Aprovação: nenhum movimento desaparece em silêncio | FALHOU | IMP-002, IMP-003, IMP-004, TRC-003, TRC-004, XIMP-002 |
| Aprovação: nenhum duplicado indevido | FALHOU | IMP-001, IMP-008, IMP-009, IMP-010 |
| Aprovação: nenhuma decisão ambígua automática contra as regras | FALHOU | IMP-001, IMP-008 |
| Aprovação: confirmação atómica e rastreável | FALHOU | IMP-014, IMP-011, TRC-008, TRC-010 |

## Secção 10 — Cartões de crédito

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Datas de fecho e de vencimento | PASSOU | 594 compras de fronteira; DOM-016 é decisão pendente |
| Compras antes, durante e depois do fecho | FALHOU | FIN-006 (data com hora); datas simples passaram |
| Fevereiro, bissextos, mudança de ano | PASSOU | Domínio 01 |
| Parcelas durante vários anos | PASSOU | Até 120; limites em DOM-011 e FIN-008 |
| Pagamento parcial, antecipado, total e superior à dívida | PASSOU | Domínio 03 |
| Faturas vencidas e futuras | FALHOU | DOM-014; o calendário está certo |
| Saldos a favor | PASSOU | Domínio 03 e 05 |
| Devolução antes do registo da compra e após o pagamento | PASSOU | Domínio 03 |
| Cancelamento de parcelas | PASSOU | O plano não fica marcado cancelado ao anular uma só |
| Pagamentos importados | FALHOU | IMP-008, TRC-014, TRC-021 |
| Conciliação bancária | FALHOU | IMP-009, UI-019 |
| Duplo pagamento | FALHOU | IMP-008; pela API direta passou |
| Cartões arquivados | PASSOU | Domínio 03 |
| Transferências para cartões proibidas | PASSOU | 11 variantes; exceção documentada |
| Transferências a partir de cartões proibidas | PASSOU | Domínio 04 |
| Devoluções pela data efetiva da compra | PASSOU | C10 |
| C2, C5, C8, C10, C11 | PASSOU | API; C8 como aprovada |
| C3 | PARCIAL | Só API; legado simulado por SQL; não se criou o estado no ecrã |
| C4 | PARCIAL | Verificação mínima; ver IMP-008 |
| C6 | PASSOU | API; ver UI-019 |
| C7 | PARCIAL | Dois limites não isolados |
| C9 | PARCIAL | Só API |
| Interpretações aprovadas | PARCIAL | Ligar um duplicado existente e a 3.ª variante não executados |
| C8 e adiantamentos assinalados; sem inventar regras bancárias | PASSOU | Mantidos como limitação |

## Secção 11 — Cartões alimentação

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Carregamentos | PASSOU | Domínio 06 |
| Carregamentos recorrentes | PASSOU | Previstos ao dia 31 |
| Compras, pagamentos mistos e estornos | PASSOU | Domínio 06 |
| Vários cartões por pessoa e titularidade | PASSOU | Domínio 06 |
| Importações | FALHOU | IMP-021 |
| Deduplicação | FALHOU | TRC-013; sobreposição pela API correta |
| Relatórios de benefícios | FALHOU | PRF-002 |
| Separação entre banco e benefício | PASSOU | Domínio 06 e finanças |
| Não distorcem saldos nem despesas consolidadas | FALHOU | DOM-012, DOM-013 |

## Secção 12 — Contratos, faturas e recorrências

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Contratos fixos e variáveis | PASSOU | Domínio 07 |
| Preços com vigência | PASSOU | Domínio 07 |
| Descontos temporários | PASSOU | Fronteira testada |
| Alterações retroativas autorizadas | FALHOU | DOM-015 |
| Comparações históricas | FALHOU | FIN-004, DOM-007, DOM-008 |
| Faturas positivas, negativas e zero | PASSOU | Domínio 07 |
| Pagamento repartido por várias faturas | FALHOU | UI-002; pela API passou |
| Reembolsos associados | FALHOU | CON-001 |
| Regularizações pendentes | FALHOU | CON-001, UI-002 |
| Faturas reduzidas e reabertas | FALHOU | CON-001, UI-002; sequenciais passaram |
| Estornos | PASSOU | Domínio 07 |
| Cobranças descartadas | FALHOU | DOM-001, CON-004 |
| Motivos e auditoria | FALHOU | CON-012, CON-013 |
| Recorrências de longa duração | FALHOU | DOM-005; 27 meses contínuos passaram |
| Pausa e reativação | FALHOU | DOM-002 |
| Faturas pagas não reaparecem | FALHOU | DOM-001, DOM-004 |
| D13 | FALHOU | DOM-015; regras de preço passaram |
| D14 | PASSOU | Dashboard igual ao calendário no cenário; ambos herdam a DOM-001 |
| D17 | FALHOU | DOM-001, CON-004; sequencial passou |
| Percursos de browser: preço e descarte | PASSOU | Domínio 13, 18/18 |

## Secção 13 — Segurança

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Autenticação | FALHOU | SEC-001; BKP-005 (0.3.0) |
| Sessões expiradas | PASSOU | Expiração forçada por SQL; na interface, UI-005 |
| Sessões revogadas | PASSOU | Servidor; interface, UI-005 |
| Alteração de palavra-passe | PASSOU | Roda a sessão e termina as outras |
| Recuperação de palavra-passe | FALHOU | CON-010. Coordenação, 27/11, depois do crítico: a reposição termina as duas sessões, recusa a palavra-passe antiga e a reutilização da ligação |
| Reutilização de ligações de recuperação | PASSOU | Um só êxito em pedidos paralelos |
| Convites já usados | PASSOU | Um só êxito em pedidos paralelos |
| Convites expirados | PASSOU | Coordenação, 27/11, depois do crítico: pré-visualização e registo recusados, sem utilizador criado; convite válido como controlo (expiração forçada por SQL) |
| Controlo de acessos | PASSOU | Matriz de 155 rotas; ver relatório de segurança |
| Utilizadores só de leitura | PASSOU | Servidor; interface, UI-009 |
| Acessos revogados | PASSOU | Matriz e concorrência |
| Isolamento entre households | PASSOU | Oráculo SQL em 65 relações; ver TST-004 |
| Acesso direto, manipulação de IDs, IDOR/BOLA | PASSOU | 168 substituições |
| CSRF | PASSOU | Origem alheia e nula recusadas, na API. `Sec-Fetch-Site` cruzado com origem permitida deu 200, julgado conforme o desenho. Não repetido via nginx |
| XSS | PARCIAL | Só código |
| Injeções | PARCIAL | SQL com cargas reais; fórmulas CSV só código na exportação |
| Validação de entrada | FALHOU | SEC-002, FIN-006, FIN-007, FIN-009, IMP-016, DOM-012 |
| Cabeçalhos HTTP | PARCIAL | `X-Powered-By`; cabeçalhos nos 415 da branch; sem auditoria completa das respostas |
| Cookies | PASSOU | `HttpOnly`, `Secure`, `SameSite` em modo de produção, sem TLS real |
| CORS | PASSOU | Coordenação, 27/11, depois do crítico: 3 origens alheias não leem nem escrevem; a origem declarada sim. API direta, **não** via nginx |
| Limites de autenticação | FALHOU | SEC-001, BKP-005; o código atual resistiu a rajadas e variantes sem reinício |
| Pedidos concorrentes | PASSOU | Corridas de login, convite e reposição; ver CON-010 |
| Cabeçalhos de origem e proxy manipulados | PASSOU | Através do nginx |
| Exposição de erros | FALHOU | SEC-002, FIN-007, IMP-016 (desenvolvimento); em produção só a SEC-002 foi exercitada, sem fuga |
| Divulgação de informação sensível | PARCIAL | Sem percurso sistemático |
| Segredos em logs | PARCIAL | Só um revisor procurou cookie e palavra-passe nos registos dele; sem teste de tokens ou dados |
| Enumeração de utilizadores | PARCIAL | Mensagem de login igual; registo aberto é limitação conhecida; tempos não medidos |
| Endpoints diretos; só leitura por métodos alternativos | PASSOU | Matriz e varrimento 37/37; o CI não o corre (TST-003) |
| Revogação com sessões abertas | PASSOU | 10 rondas; escritas já autorizadas podem terminar depois |
| Auditoria de dependências com triagem | PARCIAL | Crítico e altos de produção triados e os pacotes dos restantes referidos; avisos só de desenvolvimento sem triagem; repetir na candidata |
| Documentar limitações de rede e ferramentas | PASSOU | Registo e relatórios |
| Sem testes ofensivos externos ou à produção | PASSOU | Nenhum relatado; tráfego próprio do Chrome com destino não verificado (I-22) |

## Secção 14 — Concorrência e resiliência

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Duplo clique | FALHOU | CON-008; no browser 48/48 corretos em 8 formulários |
| Dois pagamentos da mesma fatura | PASSOU | API direta; por importação, IMP-008 |
| Dois estornos | PASSOU | 20/20 |
| Duas importações iguais | FALHOU | IMP-008 |
| Confirmações simultâneas | FALHOU | IMP-008, IMP-009 |
| Criação simultânea de movimentos | FALHOU | CON-005 |
| Cancelamento durante pagamento | FALHOU | CON-001, CON-015; no pagamento de cartão passou |
| Arquivo de conta durante operação | PASSOU | 20/20 conta e cartão |
| Revogação durante alteração | PASSOU | 10 rondas |
| Categorias em simultâneo | FALHOU | CON-012 |
| Contratos em simultâneo | FALHOU | CON-006 |
| Recorrências em paralelo | FALHOU | CON-002, CON-003, CON-004, CON-009 |
| Perda de ligação à base | PASSOU | 6 modos; sem parciais; devolve 500 |
| Reinício da API | PASSOU | `kill -9` e SIGTERM durante escritas; importação à parte |
| Reinício do frontend | PASSOU | nginx reiniciado durante escritas (`webrestart.jsonl`) |
| Reinício dos contentores | PARCIAL | nginx e PostgreSQL; a stack inteira só em cenários de restauro |
| Falha durante transação | FALHOU | IMP-014; as operações isoladas não ficaram a meio |
| Timeout | FALHOU | PRF-003, PRF-004 |
| Resposta incompleta | FALHOU | CON-008, CON-018, UI-003 |
| Pedido repetido | FALHOU | CON-008 |
| Espaço insuficiente simulado | FALHOU | CON-016; base cheia passou |
| Falha durante importação | FALHOU | IMP-014 |
| Falha durante backup | PARCIAL | Destino cheio e só de leitura; outros volumes não; interrupção só pela suite |
| Atomicidade, idempotência, recuperação sem corrupção | FALHOU | CON-001, CON-008, CON-015, BKP-007, BKP-010 |
| Não esgotar o Mac; ambientes descartáveis | PARCIAL | Uma violação não intencional: cerca de 3,66 GB escritos (I-9) |

## Secção 15 — Backup, restauro e rollback

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Repetir os cenários na versão final auditada | PARCIAL | Corridos em `71db752`; não há versão corrigida final |
| Backup manual | FALHOU | BKP-001, BKP-002 |
| Backup agendado isolado | FALHOU | BKP-004; DST e manutenção passaram |
| Backup incompleto | FALHOU | BKP-002; componente em falta é recusado |
| Backup corrompido | FALHOU | BKP-003; 12/12 variantes recusadas; adulteração com somas recalculadas passa |
| Falha de armazenamento | PARCIAL | Só o destino (10/10) |
| Verificação de integridade | FALHOU | BKP-001, BKP-002, BKP-003 |
| Restauro completo | FALHOU | BKP-008; parado passou |
| Restauro isolado (ensaio) | PASSOU | Recusou os conjuntos não restauráveis; não deteta adulteração com somas recalculadas |
| Restauro repetido | PASSOU | Resultado igual |
| Restauro sem base de destino | FALHOU | BKP-007, BKP-010, BKP-011; a suite passa sem interrupção |
| Restauro após alterações de esquema | PASSOU | Antigo e mais recente tratados |
| Atualização desde 0.3.0 | PASSOU | 86/86, uma vez, arm64 |
| Rollback | FALHOU | BKP-012 |
| Interrupção durante restauro | FALHOU | BKP-007, BKP-010, BKP-011; faltam fases e interromper o rollback |
| Bloqueio e recuperação pelo servidor | FALHOU | BKP-010, BKP-011; BKP-015 é suspeita |
| Compatibilidade entre versões | FALHOU | BKP-014, BKP-017 |
| D12: acessos revogados não regressam | FALHOU | BKP-012, BKP-009; a matriz de restauro normal passou |
| D12: permissões não se elevam | FALHOU | BKP-009 (exige SQL) |
| D12: palavras-passe atuais preservadas | FALHOU | BKP-011, BKP-012 |
| D12: sessões antigas não voltam | FALHOU | BKP-012; no restauro normal passou |
| D12: convites usados não reutilizáveis | PASSOU | Restauro normal; após rollback não verificado |
| D12: ligações de recuperação antigas | PASSOU | Restauro normal |
| D12: registo público fechado | FALHOU | BKP-010, BKP-012 |
| D12: falhar de forma restritiva | FALHOU | BKP-010 |
| D12: caminho seguro do administrador | FALHOU | BKP-009, BKP-011 |
| Comparação independente antes e depois | PARCIAL | 50 tabelas; **19 vazias**, incluindo cartões, faturas, parcelas, orçamentos e câmbio |
| Executar em ARM64 | FALHOU | Executado; defeitos acima |
| Executar em Linux AMD64 | PARCIAL | Suite 161/161 **emulada**; hardware real nunca |
| Distinguir emulação de hardware | PASSOU | Declarado |
| Não validar só por o comando terminar bem | PASSOU | Ensaios, oráculo e HTTP |

## Secção 16 — Qualidade visual e utilização

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| 320, 390, 430, 768, 1024, 1440, 1920 px | FALHOU | UI-010 |
| Temas claro e escuro | FALHOU | UI-012, UI-016; formulários abertos só no escuro |
| Scroll horizontal inesperado | PASSOU | 223 e 154 estados, ao nível da página; cortes internos podem escapar |
| Elementos cortados | FALHOU | UI-010, UI-024 |
| Botões inacessíveis | PARCIAL | Sem cortes interativos na medição de zoom; não verificado botão a botão |
| Tabelas ilegíveis | FALHOU | UI-010 |
| Textos sobrepostos | NÃO TESTADO | Nenhum relato desta verificação |
| Campos demasiado pequenos | PARCIAL | Avaliados sobretudo os alvos do calendário |
| Diálogos maiores que o ecrã | PARCIAL | 23 medições cabem; nem todos (a medição na Família falhou no guião) |
| Estados vazios confusos | FALHOU | UI-004, UI-021 |
| Erros incompreensíveis | FALHOU | UI-014, IMP-022, IMP-016 |
| Confirmações destrutivas | FALHOU | UI-019 |
| Perda de dados ao navegar | FALHOU | UI-018, UI-022 |
| Formulários parcialmente preenchidos | FALHOU | UI-022 |
| Duplo clique | PARCIAL | 48/48 em 8 formulários; não todos os botões; a 0 ms duplica |
| Formatação monetária consistente | FALHOU | UI-020, UI-028 |
| Consistência de componentes | NÃO TESTADO | Nenhum relato |
| Navegação intuitiva | PARCIAL | UI-001, UI-023; sem teste com pessoas |
| Feedback em operações demoradas | FALHOU | PRF-004, UI-003, UI-004 |
| Sem redesenho visual | PASSOU | Cumprido |
| Não alterar a marca | PASSOU | Cumprido |

## Secção 17 — Acessibilidade

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Critérios aplicáveis WCAG 2.2 AA | PARCIAL | Sem percurso critério a critério |
| Navegação só por teclado | FALHOU | UI-013, UI-017; só fluxos principais, no escuro |
| Ordem de foco | PARCIAL | Sem veredicto sistemático |
| Foco visível | PARCIAL | 8 ecrãs; um campo inconclusivo |
| Retenção e devolução de foco em diálogos | PASSOU | 5 diálogos na build |
| Nomes acessíveis | PASSOU | Árvore de acessibilidade, automático |
| Labels | PASSOU | 0 campos sem rótulo nos estados medidos |
| Erros associados aos campos | FALHOU | UI-014 |
| Contraste | FALHOU | UI-012, UI-016; restante texto passou |
| Zoom a 200% | PARCIAL | Emulação 320×256 e texto a 200%; zoom do browser ou sistema não |
| Redimensionamento de texto | FALHOU | UI-024 |
| Informação só por cor | FALHOU | UI-024 |
| Áreas de toque | PARCIAL | Calendário; falha inicial retirada; sem toque real |
| Leitor de ecrã real | NÃO TESTADO | Declarado indisponível pelo auditor |
| Movimento reduzido | PASSOU | Não aplicável: sem transições nem animações observadas |
| Não declarar conformidade | PASSOU | Não declarada |
| Separar verificações manuais e automáticas | PASSOU | Relatório do bloco |

## Secção 18 — Localização e tempo

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Português de Portugal | FALHOU | UI-014, UI-020 |
| Português do Brasil, onde suportado | PARCIAL | Só formatos, por amostra; textos em pt-PT |
| EUR e BRL | FALHOU | UI-015, IMP-015 |
| Separadores decimais e de milhares | FALHOU | UI-002, IMP-005, IMP-006 |
| Formatos de data | FALHOU | UI-020, IMP-019, FIN-006 |
| Europe/Lisbon | PASSOU | Domínio 11, relógio controlado |
| America/Sao_Paulo | PASSOU | Fuso definido por SQL; não é configurável (DOM-017) |
| Horário de verão | PASSOU | Instantes de Lisboa e agendador |
| Meia-noite | PASSOU | 25/25 por servidor; 48/48 no browser |
| Último e primeiro dia do mês | PASSOU | Domínio e finanças |
| Fevereiro e bissextos | PASSOU | Idem |
| Mudança de ano | PASSOU | Idem |
| Datas de vencimento | FALHOU | DOM-014; DOM-016 pendente |
| Data efetiva, contabilística e de registo | PARCIAL | Efetiva contra criação passou; data-valor só na importação |
| Relógio controlado | PARCIAL | Sim no domínio; outros blocos usaram a data real; temporizador de 6 h não observado |

## Secção 19 — Desempenho

Não há limites aprovados: PASSOU é «medido, sem erro».

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| 100, 1 000, 10 000 e 50 000 movimentos | PASSOU | 29/29 verificações do livro em cada |
| Carregamento do dashboard | PARCIAL | API nos 4 volumes; ecrã só 1 000 e 50 000 |
| Relatórios mensais e anuais | PASSOU | Medidos |
| Histórico de movimentos | FALHOU | PRF-001, PRF-007 |
| Importações | FALHOU | PRF-003, PRF-004 |
| Pesquisa e filtros | PARCIAL | Pesquisa medida; filtros sem medição isolada |
| Calendário | PASSOU | Medido |
| Conciliação | PASSOU | Candidatos medidos; escrita do par não medida em separado; ver IMP-020 |
| Consultas lentas | PASSOU | `EXPLAIN` e tempos |
| Consultas N+1 | FALHOU | PRF-003, PRF-004 |
| Índices | PARCIAL | Candidatos só num clone, sem efeito no pedido completo |
| Paginação | FALHOU | PRF-001, PRF-007 |
| Memória | PARCIAL | Pico de cerca de 2,16 GB; execução curta; PRF-008 |
| CPU | PARCIAL | Valores nas saídas brutas; sem análise nem perfil |
| Crescimento da base | PARCIAL | 13 a 69 MB por volume; sem ficheiros, backups ou tempo |
| Tempo de backup e restauro | PARCIAL | Só um backup de cerca de 2,2 s com 100 000; tempo de restauro não relatado |
| Registar hardware, configuração, método | PASSOU | Relatório do bloco |
| Percentis e variação | PARCIAL | Leituras e escritas sim; importações com 1 a 10 repetições |
| Não inventar objetivos; propor limites | PASSOU | PRF-008 pendente |

## Secção 20 — Aleatórios e propriedades

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Sequências reproduzíveis válidas e inválidas | PASSOU | `fuzz.mjs`, sementes 1–18 e outras; mais 6×110 em cartões |
| Criar | PASSOU | Fuzz |
| Editar | PARCIAL | Só recategorizar |
| Cancelar | PASSOU | Fuzz |
| Transferir | FALHOU | FIN-001, FIN-002 |
| Pagar | PASSOU | Fuzz e domínio |
| Reembolsar | PASSOU | Ligar, desligar e devolver |
| Estornar | PASSOU | Fuzz |
| Importar | FALHOU | TRC-004 (aleatório de rastreabilidade) |
| Conciliar | PASSOU | Emparelhar |
| Arquivar | PASSOU | Fuzz |
| Reativar | PASSOU | Fuzz |
| Invariantes financeiros e de segurança | PARCIAL | Finanças e household vizinho; permissões não; três falhas conhecidas silenciadas; sem faturas, recorrências ou eventos |
| Várias sementes e volume crescente | PASSOU | 40, 120, 300 passos |
| Registar sementes com falha | PASSOU | 7, 14, 32 |
| Reduzir ao menor cenário | PASSOU | Uma operação nas três |

## Secção 21 — Auditoria dos testes

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Testes que passam sem validar | FALHOU | TST-002, TST-004, TST-008; por amostra |
| Mocks excessivos | PARCIAL | Casos observados; amostra |
| Testes que só confirmam a implementação | PARCIAL | Exemplo ligado à DOM-002; amostra |
| Falta de asserções | FALHOU | TST-005, TST-006 |
| Caminhos de erro sem cobertura | PARCIAL | Cobertura não medida |
| Dependência da ordem | FALHOU | TST-007 |
| Falhas intermitentes | PARCIAL | 0 em 42; expiração de 5 s observada fora da suite |
| Relógio real | FALHOU | TST-001 |
| Dados existentes | PASSOU | Base reutilizada 10/10 |
| Testes sem isolamento | FALHOU | TST-003, TST-004 |
| Integração sem PostgreSQL real | PARCIAL | A suite correu com PostgreSQL; sem verificação ficheiro a ficheiro |
| Diferenças local e CI | PARCIAL | Inventariadas; a auditoria não correu a suite em Node 22 |
| Reproduzir a falha intermitente de PostgreSQL | PARCIAL | Não reproduzida; causa desconhecida |
| Suites obrigatórias repetidas e em ambiente limpo | PARCIAL | Unitários 3×, integração em 3 bases novas e mais. Coordenação, 27/11, depois do crítico: 17 smokes (685/0) e e2e (66/66) em `71db752`, **uma** vez cada, API direta com proxy próprio, sem a stack de produção |
| Não apagar falha intermitente | PASSOU | Registadas |
| Defeitos plantados | FALHOU | 48 mutações; sobreviventes em TST-002 a TST-006; scripts shell não mutados |

## Secção 22 — CI

Evidência: leitura dos workflows e histórico de execuções só de leitura. Não se disparou o CI.

| Requisito | Estado | O que o prova ou o que falta |
| --- | --- | --- |
| Lint, typecheck, unitários, testes de release | FALHOU | TST-010 (executado localmente); condicionais; TST-009 é suspeita |
| Integração PostgreSQL | FALHOU | TST-001; fora da release (TST-011, só código) |
| Pesquisa de segredos | FALHOU | TST-012 |
| Build | PARCIAL | Só código; não é passo da release; TST-014 suspeita |
| Browser | PARCIAL | Só código: fora do CI (TST-013) |
| Smoke tests | PARCIAL | Só código: fora do CI |
| Isolamento | FALHOU | TST-003, TST-004 |
| Imagens Docker | PARCIAL | Só código: só ao publicar, amd64 |
| Backup e restauro | PARCIAL | Só código: fora do CI (TST-013) |
| Atualização e rollback | PARCIAL | Só código: fora do CI |
| Auditoria de dependências | PARCIAL | Só código: não existe; TST-015 |
| Não presumir cobertura do CI | PASSOU | Matriz do bloco |
| Diferenças face à 1.0.0 | PASSOU | `achados/testes-ci.md` e critérios |
| Não modificar workflows | PASSOU | Sem diferenças em `.github` |
