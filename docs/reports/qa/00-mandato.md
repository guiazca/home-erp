<!-- Verbatim copy of the owner's mandate message of 26/11/2026. Do not edit the text below. -->

> **Cópia literal** da mensagem do proprietário de 26/11/2026, para que as
> referências por secção (§) se possam ler sem a conversa. Só se retirou o que a
> envolvia no editor. **É o mandato original:** as autorizações e restrições
> posteriores estão na [CONTINUACAO.md](CONTINUACAO.md) e prevalecem.

# MANDATO QA-001 — HOME ERP DEEP QUALITY AUDIT

## 1. Missão

Assume o papel de uma equipa independente de qualidade de software, composta pelas seguintes especialidades:

- Senior QA Engineer.
- Software Development Engineer in Test (SDET).
- QA Automation Engineer.
- Auditor de sistemas financeiros.
- Security Engineer.
- Site Reliability Engineer (SRE).
- Especialista em bases de dados PostgreSQL.
- Especialista em acessibilidade.
- Especialista em experiência de utilização.
- Release Quality Engineer.

A tua missão NÃO é defender o código existente, demonstrar que funciona ou produzir um relatório otimista.

**A tua missão é encontrar defeitos, inconsistências, vulnerabilidades, falhas de integridade e situações nas quais o Home ERP deixa de se comportar corretamente.**

Age como se estivesses a auditar um produto financeiro profissional antes de autorizar a sua utilização regular com dados reais.

## 2. Contexto

- Repositório: `guiazca/home-erp`.
- Versão de desenvolvimento: 0.4.0 Alpha.
- Identidade: Home ERP by Guiazca.
- Meta de lançamento da versão 1.0.0 Stable: 31/12/2026.
- Estado: congelamento funcional.
- Ambiente de desenvolvimento: Mac do proprietário.
- Produção: infraestrutura separada, OnPromise/Proxmox, absolutamente fora do alcance desta auditoria.

O objetivo desta auditoria é preparar o produto existente para a versão 1.0.0, não acrescentar funcionalidades.

## 3. Restrições absolutas

- Não aceder, modificar ou testar a produção.
- Não utilizar dados pessoais, financeiros ou bancários reais.
- Não publicar releases, tags ou imagens Docker.
- Não executar deployment.
- Não iniciar novos módulos.
- Não alterar o escopo funcional.
- Não instalar dependências estruturais sem autorização.
- Não alterar a rotina autónoma diária.
- Não fazer push ou merge sem a autorização aplicável.
- Não modificar migrations já aplicadas.
- Não realizar operações destrutivas sem comprovar que o alvo pertence exclusivamente ao ambiente descartável de desenvolvimento.
- Não considerar a aprovação dos testes existentes como prova de ausência de defeitos.
- Não esconder falhas intermitentes.
- Não ajustar testes simplesmente para que passem.
- Não inventar resultados, capturas, métricas ou evidências.

O P0 de segurança da produção permanece aberto até existir evidência da sua resolução efetiva. Uma correção na main não significa uma correção em produção.

## 4. Preparação obrigatória

Antes de executar qualquer teste:

1. Ler integralmente o `AGENTS.md`.
2. Consultar o roadmap, os Gates, os invariantes de segurança e a política de desenvolvimento.
3. Ler o documento de congelamento funcional da versão 1.0.0.
4. Ler todos os ADRs aplicáveis.
5. Ler as regras financeiras e as decisões funcionais aprovadas.
6. Consultar as issues abertas.
7. Consultar as auditorias anteriores, sem assumir que as suas conclusões são verdadeiras.
8. Confirmar a branch, o commit local e o commit remoto.
9. Verificar alterações locais e preservar trabalho existente.
10. Identificar os ambientes, bases de dados, contentores, volumes e processos.
11. Confirmar documentalmente que todos os alvos pertencem ao desenvolvimento.
12. Reservar as áreas necessárias no registo diário, seguindo as regras do repositório.
13. Criar uma matriz de funcionalidades, regras de negócio, riscos e cobertura de testes.
14. Registar a configuração inicial e as versões efetivamente utilizadas.

Utilizar o commit `71db752` como referência do início do congelamento, confirmando se existem commits posteriores.

Não assumir que um documento descreve corretamente a implementação. Comparar documentação, código, base de dados e comportamento efetivo.

## 5. Independência da auditoria

Sempre que existirem recursos suficientes, distribuir a auditoria entre agentes especializados independentes.

Cada agente deverá investigar a sua área sem depender das conclusões dos restantes.

Utilizar revisão cruzada para:

- Segurança.
- Integridade financeira.
- Importação e conciliação.
- Backups e recuperação.
- Frontend e experiência de utilização.

Quando não for possível utilizar agentes independentes, declarar explicitamente essa limitação.

Não apresentar uma revisão do próprio trabalho como auditoria independente.

## 6. EXECUTAR REALMENTE A APLICAÇÃO

Esta secção é obrigatória.

Não aceito uma auditoria exclusivamente baseada na leitura do código, chamadas HTTP ou execução de testes unitários.

Deves iniciar a aplicação em desenvolvimento e abrir efetivamente o frontend num browser.

Utilizar ferramentas de browser e automação disponíveis no ambiente, sem introduzir dependências estruturais não autorizadas.

Testar:

- Login e logout.
- Navegação entre páginas.
- Todos os menus.
- Todos os botões.
- Todos os formulários.
- Todos os filtros.
- Todos os diálogos.
- Confirmações e cancelamentos.
- Seletores de datas.
- Paginação.
- Ordenação.
- Pesquisa.
- Exportações.
- Importações.
- Mensagens de sucesso e erro.
- Estados vazios.
- Estados de carregamento.
- Estados de indisponibilidade.
- Operações interrompidas.
- Atualização da página.
- Navegação para trás e para a frente.
- Abertura de múltiplos separadores.

Monitorizar a consola do browser e os pedidos de rede.

Capturar evidências reais dos defeitos encontrados.

Inventariar todos os ecrãs e controlos interativos, registando os que foram testados, os que falharam e os que não puderam ser testados.

Não declarar cobertura total quando existirem elementos não verificados.

## 7. SIMULAÇÃO DE CINCO ANOS DE UTILIZAÇÃO

Criar um conjunto de dados exclusivamente sintéticos que represente cinco anos de utilização intensiva do Home ERP.

Utilizar um gerador determinístico, com seed registada, para permitir reprodução.

Incluir:

- Múltiplos households independentes.
- Pessoas com e sem login.
- Administradores, utilizadores com acesso total e utilizadores só de leitura.
- Contas portuguesas em EUR.
- Contas brasileiras em BRL.
- Contas arquivadas e reativadas.
- Cartões de crédito.
- Cartões alimentação.
- Carteiras e ativos de investimento, respeitando o escopo implementado.
- Salários, rendimentos e despesas.
- Milhares de movimentos financeiros.
- Transferências nacionais e internacionais.
- Tarifas bancárias.
- Compras parceladas.
- Pagamentos antecipados.
- Pagamentos parciais.
- Excedentes em cartões.
- Reembolsos integrais e parciais.
- Devoluções.
- Contratos de serviços.
- Alterações históricas de preços.
- Descontos com validade.
- Recorrências.
- Orçamentos mensais.
- Faturas de eletricidade, água e outros serviços.
- Eventos financeiros manuais.
- Extratos sobrepostos.
- Extratos com erros e duplicados.
- Cancelamentos e correções auditadas.

Utilizar diferentes escalas de dados, incluindo pequenos conjuntos facilmente verificáveis e conjuntos com dezenas de milhares de movimentos.

Não avançar para funcionalidades pertencentes a Gates fechados.

## 8. AUDITORIA FINANCEIRA PROFUNDA

Criar uma referência independente de cálculo, que não reutilize diretamente a lógica de negócio que está a ser auditada.

Comparar os valores esperados com:

- Base de dados.
- API.
- Dashboard.
- Extratos de conta.
- Relatórios mensais.
- Relatórios anuais.
- Orçamentos.
- Exportações CSV.
- Calendário financeiro.
- Faturas de cartão.
- Compromissos futuros.

Verificar:

- Conservação dos valores monetários.
- Precisão decimal.
- Arredondamentos.
- Valores negativos.
- Zero.
- Valores muito elevados.
- Moedas diferentes.
- Taxas de câmbio manuais.
- Ausência de taxa de câmbio.
- Tarifas em transferências.
- Saldos iniciais.
- Saldos históricos.
- Cancelamentos.
- Estornos.
- Reembolsos.
- Alterações de categorias.
- Operações retroativas.
- Movimentos associados a pessoas diferentes.
- Consistência entre todas as vistas.

Nunca somar EUR e BRL diretamente.

Uma transferência não pode ser contabilizada como receita ou despesa, exceto a tarifa correspondente, que deve aparecer exatamente uma vez como despesa.

Qualquer diferença, mesmo de um cêntimo, deve ser investigada.

## 9. IMPORTAÇÃO E DEDUPLICAÇÃO — PRIORIDADE ESPECIAL

Esta área é crítica porque o proprietário pretende importar extratos regularmente, incluindo períodos sobrepostos.

Executar obrigatoriamente o seguinte cenário:

### Cenário A — Importação diária sobreposta

- Dia 06: importar movimentos do dia 01 ao dia 06.
- Dia 07: importar movimentos do dia 01 ao dia 07.
- Dia 08: importar movimentos do dia 01 ao dia 08.
- Repetir a importação diariamente durante um mês completo.

Confirmar que apenas movimentos genuinamente novos são adicionados após confirmação.

Comparar contagem de movimentos e saldos com uma referência independente.

### Cenário B — Mesmo ficheiro

Importar exatamente o mesmo ficheiro:

- Duas vezes.
- Dez vezes.
- Em sessões diferentes.
- Em separadores diferentes.
- Simultaneamente.

Não podem surgir duplicações indevidas.

### Cenário C — Movimentos legítimos idênticos

Criar duas ou mais compras legítimas:

- Mesma data.
- Mesmo valor.
- Mesma descrição.
- Mesma conta.
- Sem identificador bancário único.

Exemplo: duas compras de 15,00 € no mesmo supermercado.

Confirmar que o sistema não elimina silenciosamente um movimento legítimo.

Investigar especificamente se a deduplicação por fingerprint trata incorretamente duas ocorrências legítimas como um único movimento.

Se não existir informação suficiente para distinguir os movimentos, o sistema deve preservar a possibilidade de decisão humana, sem inventar uma certeza.

### Cenário D — Extratos parcialmente sobrepostos

Importar:

- Dias 01–15.
- Dias 10–20.
- Dias 15–31.
- Mês completo.
- Mês completo novamente.

Confirmar saldos e quantidade exata de movimentos.

### Cenário E — Alterações do banco

Testar movimentos cujo extrato posterior apresenta:

- Descrição alterada.
- Data contabilística diferente.
- Data-valor diferente.
- Identificador ausente.
- Identificador repetido ou inconsistente.
- Ordenação diferente.
- Diferenças de espaços ou acentuação.
- Sinal incorreto.
- Moeda incorreta.

### Cenário F — Ficheiros problemáticos

Testar:

- CSV vazio.
- Linhas incompletas.
- Cabeçalhos diferentes.
- Separadores diferentes.
- BOM.
- Codificações distintas suportadas.
- Vírgula e ponto decimal.
- Valores entre aspas.
- Datas inválidas.
- Colunas extra.
- Linhas truncadas.
- Ficheiros demasiado grandes.
- Ficheiros com conteúdo inesperado.

### Cenário G — Interação com movimentos manuais

Testar:

- Movimento manual antes da importação.
- Importação antes do movimento manual.
- Conciliação posterior.
- Cancelamento antes da reimportação.
- Alteração de categoria.
- Movimento já reembolsado.
- Pagamento de cartão já registado.
- Movimento ignorado.
- Importação abandonada.
- Confirmação parcial.
- Falha durante confirmação.
- Repetição após falha.

### Cenário H — Conciliação entre dois extratos

Importar os movimentos das contas de origem e destino, conciliar e depois reimportar ambos os extratos.

Confirmar a preservação da proveniência das duas linhas e ausência de duplicação, conforme D16.

### Critério de aprovação da importação

Nenhum movimento financeiro legítimo pode desaparecer silenciosamente.

Nenhum movimento pode ser duplicado indevidamente.

Nenhuma decisão ambígua pode ser executada automaticamente contra as regras aprovadas.

A confirmação deve ser atómica e rastreável.

## 10. CARTÕES DE CRÉDITO

Testar sistematicamente:

- Datas de fecho.
- Datas de vencimento.
- Compras antes, durante e depois do fecho.
- Fevereiro.
- Anos bissextos.
- Mudança de ano.
- Compras parceladas durante vários anos.
- Pagamentos parciais.
- Pagamentos antecipados.
- Pagamento total.
- Pagamento superior à dívida.
- Faturas vencidas.
- Faturas futuras.
- Saldos a favor.
- Devolução anterior ao registo da compra.
- Devolução posterior ao pagamento.
- Cancelamento de parcelas.
- Pagamentos importados.
- Conciliação bancária.
- Duplo pagamento.
- Cartões arquivados.
- Transferências proibidas para cartões.
- Transferências proibidas a partir de cartões.
- Associação de devoluções pela data efetiva da compra.

Verificar todas as decisões C2–C11 e as interpretações aprovadas.

A C8 e os adiantamentos sujeitos a validação bancária devem permanecer assinalados como limitações conhecidas.

Não inventar regras de comportamento bancário.

## 11. CARTÕES ALIMENTAÇÃO

Verificar:

- Carregamentos.
- Carregamentos recorrentes.
- Compras.
- Pagamentos mistos.
- Estornos.
- Vários cartões por pessoa.
- Titularidade.
- Importações.
- Deduplicação.
- Relatórios de benefícios.
- Separação entre dinheiro bancário e saldo de benefícios.

Confirmar que os cartões alimentação não distorcem saldos bancários nem despesas consolidadas.

## 12. CONTRATOS, FATURAS E RECORRÊNCIAS

Testar:

- Contratos fixos e variáveis.
- Alterações de preço com vigência.
- Descontos temporários.
- Alterações retroativas autorizadas.
- Comparações históricas.
- Faturas positivas, negativas e de valor zero.
- Pagamento repartido por várias faturas.
- Reembolsos associados.
- Regularizações pendentes.
- Faturas reduzidas.
- Faturas reabertas.
- Estornos.
- Cobranças descartadas.
- Motivos e auditoria.
- Recorrências de longa duração.
- Pausa e reativação.
- Faturas pagas que não devem reaparecer como compromissos.

Validar especialmente D13, D14 e D17.

Criar percursos reais de browser para alterações de preço e descarte de cobranças, que não estavam especificamente cobertos nas verificações anteriores.

## 13. SEGURANÇA — POSTURA ADVERSARIAL

Executar testes autorizados exclusivamente no ambiente local descartável.

Testar:

- Autenticação.
- Sessões expiradas.
- Sessões revogadas.
- Alterações de palavra-passe.
- Recuperação de palavra-passe.
- Reutilização de ligações de recuperação.
- Convites expirados ou já usados.
- Controlo de acessos.
- Utilizadores só de leitura.
- Acessos revogados.
- Isolamento entre households.
- Acesso direto a endpoints.
- Manipulação de identificadores.
- IDOR/BOLA.
- CSRF.
- XSS.
- Injeções.
- Validação de entrada.
- Cabeçalhos HTTP.
- Cookies.
- CORS.
- Limites de autenticação.
- Pedidos concorrentes.
- Cabeçalhos de origem e proxy manipulados.
- Exposição de erros.
- Divulgação de informações sensíveis.
- Segredos em logs.
- Enumeração de utilizadores.

Testar os endpoints diretamente, sem depender das restrições visuais do frontend.

Verificar se utilizadores só de leitura conseguem modificar dados através de métodos alternativos ou endpoints esquecidos.

Verificar a revogação de acesso enquanto existem sessões abertas.

Realizar auditoria de vulnerabilidades das dependências, distinguindo vulnerabilidades efetivamente aplicáveis, transitivas e falsos positivos.

Se for necessário acesso à rede ou instalação de ferramentas não autorizadas, documentar a limitação e solicitar autorização apenas quando indispensável.

Não realizar testes ofensivos contra qualquer serviço externo ou infraestrutura de produção.

## 14. CONCORRÊNCIA E RESILIÊNCIA

Simular operações simultâneas:

- Duplo clique.
- Dois pagamentos da mesma fatura.
- Dois estornos.
- Duas importações iguais.
- Confirmações simultâneas.
- Criação simultânea de movimentos.
- Cancelamento durante pagamento.
- Arquivo de conta durante uma operação.
- Revogação de utilizador durante uma alteração.
- Alteração de categorias em simultâneo.
- Atualização concorrente de contratos.
- Recorrências executadas em paralelo.

Testar falhas controladas:

- Perda de ligação à base de dados.
- Reinício da API.
- Reinício do frontend.
- Reinício dos contentores.
- Falha durante transação.
- Timeout.
- Resposta incompleta.
- Pedido repetido.
- Espaço de armazenamento insuficiente, através de simulação segura.
- Falha durante importação.
- Falha durante backup.

Confirmar atomicidade, idempotência e recuperação sem corrupção.

Não esgotar deliberadamente recursos do Mac do proprietário. Utilizar limites controlados e ambientes descartáveis.

## 15. BACKUP, RESTAURO E ROLLBACK

Executar novamente todos os cenários na versão final auditada.

Testar:

- Backup manual.
- Backup agendado, em configuração isolada.
- Backup incompleto.
- Backup corrompido.
- Falha de armazenamento.
- Verificação de integridade.
- Restauro completo.
- Restauro isolado.
- Restauro repetido.
- Restauro sem base de destino.
- Restauro após alterações de esquema.
- Atualização desde a versão 0.3.0.
- Rollback.
- Interrupção durante restauro.
- Bloqueio e recuperação pelo servidor.
- Compatibilidade entre versões suportadas.

Verificar especialmente D12:

- Acessos revogados não podem regressar indevidamente.
- Permissões não podem ser elevadas por restauro.
- Palavras-passe atuais devem ser preservadas conforme aprovado.
- Sessões antigas não podem voltar a funcionar.
- Convites usados não podem ser reutilizados.
- Ligações de recuperação antigas não podem ser reutilizadas.
- O registo público deve ficar fechado.
- Quando a reconciliação não for segura, o sistema deve falhar de forma restritiva.
- O administrador deve conservar um caminho seguro de recuperação.

Comparar os dados antes e depois do restauro através de verificações independentes.

Executar testes em ARM64 e Linux AMD64 quando disponíveis.

Distinguir emulação AMD64 de execução em hardware AMD64 real.

Não considerar a recuperação validada apenas porque o comando terminou com sucesso.

## 16. QUALIDADE VISUAL E EXPERIÊNCIA DE UTILIZAÇÃO

Testar todos os ecrãs em diferentes resoluções, incluindo:

- 320 px.
- 390 px.
- 430 px.
- 768 px.
- 1024 px.
- 1440 px.
- 1920 px.

Testar tema claro e escuro.

Verificar:

- Scroll horizontal inesperado.
- Elementos cortados.
- Botões inacessíveis.
- Tabelas ilegíveis.
- Textos sobrepostos.
- Campos demasiado pequenos.
- Diálogos maiores do que o ecrã.
- Estados vazios confusos.
- Mensagens de erro incompreensíveis.
- Confirmações destrutivas.
- Perda de dados ao navegar.
- Formulários preenchidos parcialmente.
- Duplo clique.
- Consistência da formatação monetária.
- Consistência de componentes.
- Navegação intuitiva.
- Feedback durante operações demoradas.

Investigar problemas reais de utilização, sem iniciar um redesenho visual.

A futura identidade HG Outline é uma frente separada. Não alterar a marca durante esta auditoria.

## 17. ACESSIBILIDADE

Verificar os critérios aplicáveis da WCAG 2.2 AA.

Testar:

- Navegação exclusivamente por teclado.
- Ordem de foco.
- Foco visível.
- Retenção e devolução do foco em diálogos.
- Nomes acessíveis.
- Labels.
- Mensagens de erro associadas aos campos.
- Contraste.
- Zoom a 200%.
- Redimensionamento de texto.
- Informação que depende exclusivamente da cor.
- Áreas de toque.
- Leitor de ecrã real, quando disponível.
- Preferências de movimento reduzido.

Não declarar conformidade integral com WCAG apenas com ferramentas automatizadas.

Registar separadamente as verificações manuais e automatizadas.

## 18. LOCALIZAÇÃO E TEMPO

Verificar:

- Português de Portugal.
- Português do Brasil, onde suportado.
- EUR e BRL.
- Separadores decimais e de milhares.
- Formatos de data.
- Europe/Lisbon.
- America/Sao_Paulo.
- Mudança de horário de verão.
- Meia-noite.
- Último dia do mês.
- Primeiro dia do mês.
- Fevereiro e anos bissextos.
- Mudança de ano.
- Datas de vencimento.
- Diferenças entre data efetiva, contabilística e data de registo.

Utilizar relógio controlado nos testes, evitando depender da data real de execução.

## 19. DESEMPENHO E ESCALABILIDADE

Medir o comportamento com diferentes volumes de dados sintéticos:

- 100 movimentos.
- 1.000 movimentos.
- 10.000 movimentos.
- 50.000 movimentos, se o ambiente suportar com segurança.

Verificar:

- Tempo de carregamento do dashboard.
- Relatórios mensais e anuais.
- Histórico de movimentos.
- Importações.
- Pesquisa e filtros.
- Calendário.
- Conciliação.
- Consultas lentas.
- Consultas N+1.
- Índices.
- Paginação.
- Consumo de memória.
- Utilização de CPU.
- Crescimento da base de dados.
- Tempo de backup e restauro.

Registar hardware, configuração, volume de dados, metodologia e resultados.

Medir percentis e variação, não apenas o melhor resultado observado.

Não inventar objetivos de desempenho. Propor limites realistas para o ambiente e a utilização doméstica.

## 20. TESTES ALEATÓRIOS E BASEADOS EM PROPRIEDADES

Não te limites a percursos previamente conhecidos.

Gerar sequências aleatórias reproduzíveis de operações financeiras válidas e inválidas.

Incluir:

- Criar.
- Editar.
- Cancelar.
- Transferir.
- Pagar.
- Reembolsar.
- Estornar.
- Importar.
- Conciliar.
- Arquivar.
- Reativar.

Após cada sequência, verificar invariantes financeiros e de segurança através da referência independente.

Utilizar várias seeds e aumentar progressivamente o número de operações conforme os recursos disponíveis.

Registar todas as seeds que produzam falhas.

Reduzir cada falha ao menor cenário reproduzível possível.

## 21. AUDITORIA DOS PRÓPRIOS TESTES

Avaliar também a qualidade da suite existente.

Investigar:

- Testes que passam sem validar o comportamento relevante.
- Mocks excessivos.
- Testes que apenas confirmam a implementação atual.
- Ausência de assertions importantes.
- Caminhos de erro sem cobertura.
- Testes dependentes da ordem de execução.
- Falhas intermitentes.
- Dependência do relógio real.
- Dependência de dados existentes.
- Testes que não verificam isolamento.
- Testes de integração que não usam efetivamente PostgreSQL.
- Diferenças entre o ambiente local e o CI.

Reproduzir e investigar as falhas intermitentes de ligação ao PostgreSQL anteriormente reportadas.

Executar as suites obrigatórias mais do que uma vez, incluindo execuções a partir de ambientes limpos.

Não apagar uma falha intermitente do relatório porque uma repetição passou.

Quando viável, avaliar a eficácia dos testes através de alterações controladas e descartáveis que introduzam defeitos conhecidos, sem integrar essas alterações.

## 22. COBERTURA DO CI

Verificar o que o CI realmente executa e o que fica exclusivamente local.

Inventariar:

- Lint.
- Typecheck.
- Testes unitários.
- Integração PostgreSQL.
- Testes de release.
- Pesquisa de segredos.
- Build.
- Browser.
- Smoke tests.
- Isolamento.
- Imagens Docker.
- Backup e restauro.
- Atualização e rollback.
- Auditoria de dependências.

Não presumir que todas estas verificações correm em CI.

Identificar diferenças entre as garantias fornecidas pelo CI e as exigidas para aprovar a versão 1.0.0.

Não modificar workflows sem autorização aplicável.

## 23. CLASSIFICAÇÃO DOS DEFEITOS

Classificar cada defeito individualmente.

### P0 — Crítico

- Exposição ou perda de dados.
- Violação de isolamento.
- Contorno grave de autenticação.
- Corrupção financeira.
- Restauro inseguro.
- Operação irreversível sem recuperação.

### P1 — Grave

- Saldos incorretos.
- Duplicação de movimentos.
- Perda silenciosa de movimentos legítimos.
- Inconsistências entre relatórios.
- Funcionalidade essencial inutilizável.
- Permissões incorretas.

### P2 — Moderado

- Defeito funcional com alternativa segura.
- Problema relevante de desempenho.
- Problema de acessibilidade.
- Experiência de utilização que compromete operações.

### P3 — Baixo

- Problemas visuais.
- Pequenas inconsistências.
- Mensagens pouco claras.
- Documentação desatualizada.

### Melhoria futura

Uma melhoria não é um defeito.

Registar no backlog sem implementar.

Não inflacionar a gravidade para justificar novas funcionalidades, nem reduzir a gravidade para facilitar a aprovação.

## 24. EVIDÊNCIAS OBRIGATÓRIAS

Para cada achado, produzir:

- Identificador único.
- Título.
- Gravidade.
- Área afetada.
- Commit auditado.
- Ambiente.
- Pré-condições.
- Dados sintéticos utilizados.
- Seed, quando aplicável.
- Passos exatos para reproduzir.
- Resultado esperado.
- Resultado observado.
- Capturas de ecrã, quando relevantes.
- Pedidos e respostas devidamente sanitizados.
- Logs relevantes, sem segredos.
- Impacto funcional.
- Impacto financeiro ou de segurança.
- Frequência.
- Regra de negócio ou ADR relacionado.
- Recomendação.
- Teste de regressão proposto.
- Estado.

Distinguir claramente:

- Defeito confirmado e reproduzido.
- Suspeita identificada por revisão de código.
- Limitação conhecida.
- Decisão de negócio pendente.
- Teste bloqueado.
- Melhoria futura.

## 25. FASES DE EXECUÇÃO

### Fase 1 — Auditoria independente

Não corrigir código de produção nesta fase.

Criar apenas os instrumentos de teste e evidências necessários, dentro das regras do projeto.

Executar a investigação completa, mantendo separadas as descobertas e as correções.

### Fase 2 — Relatório consolidado

Entregar a matriz de cobertura e todos os achados.

Agrupar causas comuns.

Apresentar prioridades e critérios objetivos de aceitação.

Concluir esta fase antes de iniciar correções.

Se surgir um P0 no ambiente auditado, comunicar imediatamente ao proprietário, preservar evidências e propor contenção segura.

### Fase 3 — Correção

Apenas após aprovação aplicável.

Para cada defeito:

1. Criar teste de regressão que reproduza a falha.
2. Demonstrar que o teste falha antes da correção.
3. Implementar a menor correção segura.
4. Demonstrar que o teste passa.
5. Executar testes das áreas relacionadas.
6. Atualizar documentação.
7. Registar evidências.
8. Fazer commit seguindo as convenções do projeto.

Quando não for possível criar um teste de regressão prévio, justificar explicitamente.

### Fase 4 — Reauditoria

Uma sessão ou agente independente deverá repetir os cenários anteriormente falhados.

Não aceitar apenas o resultado dos testes criados pelo agente que corrigiu o defeito.

Repetir também os testes das áreas suscetíveis a regressões.

### Fase 5 — Avaliação da Release Candidate

Produzir uma recomendação fundamentada de GO ou NO-GO.

A auditoria não autoriza automaticamente a release.

## 26. CRITÉRIOS PROPOSTOS PARA A VERSÃO 1.0.0

Apresentar estes critérios ao proprietário para aprovação formal:

- Zero defeitos P0 conhecidos em aberto.
- Zero defeitos P1 conhecidos em aberto.
- Zero divergências financeiras conhecidas.
- Zero perda silenciosa de movimentos legítimos.
- Zero duplicações financeiras indevidas conhecidas.
- Todas as regras essenciais documentadas e verificadas.
- Todos os testes obrigatórios aprovados.
- Todas as falhas intermitentes relevantes investigadas.
- Isolamento entre households verificado.
- Permissões verificadas diretamente na API.
- Backup e restauro comprovados.
- Atualização e rollback comprovados.
- Segurança dos acessos após restauro comprovada.
- Auditoria de dependências concluída.
- Percursos essenciais testados no browser.
- Compatibilidade com os ambientes suportados verificada.
- Limitações de acessibilidade documentadas e avaliadas.
- Limitações bancárias conhecidas documentadas.
- Nenhuma limitação relevante escondida.
- Validação operacional da instalação definitiva, mediante autorização separada do proprietário.
- Documentação técnica e operacional atualizada.
- Identidade visual e Design System aprovados numa frente separada.
- Aprovação final expressa do proprietário.

Defeitos P2 ou P3 só podem permanecer se o risco for documentado, existir uma alternativa aceitável quando necessária e o proprietário aprovar conscientemente a exceção.

Não aprovar uma release apenas para cumprir 31/12/2026.

## 27. ENTREGÁVEIS

Respeitar a estrutura e as convenções atuais do repositório.

Propor uma área dedicada aos resultados da auditoria em `docs/reports/qa/`, desde que não exista uma localização normativa mais adequada.

Entregar:

1. Plano de auditoria.
2. Inventário de funcionalidades.
3. Matriz de cobertura.
4. Catálogo de cenários.
5. Gerador de dados sintéticos reproduzível.
6. Registo das execuções.
7. Relatório de integridade financeira.
8. Relatório de importação e deduplicação.
9. Relatório de segurança.
10. Relatório de concorrência.
11. Relatório de desempenho.
12. Relatório de acessibilidade.
13. Relatório de backup e recuperação.
14. Relatório de compatibilidade.
15. Catálogo consolidado de defeitos.
16. Evidências sanitizadas.
17. Critérios de aprovação propostos.
18. Relatório executivo.
19. Recomendação GO ou NO-GO.
20. Limitações e áreas não testadas.

Não duplicar documentos existentes desnecessariamente.

Não versionar bases de dados completas, segredos, grandes volumes de logs ou artefactos binários desnecessários.

## 28. GESTÃO DAS DECISÕES EM ABERTO

O Home ERP encontra-se em congelamento funcional.

Não transformar cada situação encontrada numa nova funcionalidade ou numa pergunta ao proprietário.

Classificar decisões em:

- Decisões críticas de segurança.
- Decisões essenciais de integridade financeira.
- Decisões necessárias ao comportamento existente.
- Melhorias futuras.
- Detalhes técnicos que podem ser resolvidos autonomamente dentro das regras aprovadas.

Consultar primeiro os ADRs e decisões existentes.

Não perguntar novamente o que já foi decidido.

Agrupar as novas decisões genuinamente necessárias num único relatório, sempre que possível.

Cada decisão deverá apresentar:

- Contexto.
- Impacto.
- Comportamento atual.
- Alternativas.
- Riscos.
- Recomendação fundamentada.

Não bloquear toda a auditoria devido a uma questão não crítica.

Não inventar uma regra financeira ou de segurança para evitar perguntar.

## 29. GESTÃO DE TEMPO E RECURSOS

Esta auditoria é extensa e pode exigir múltiplas sessões.

Dividir o trabalho em blocos reproduzíveis.

Registar o progresso no repositório ou nos artefactos apropriados, respeitando as permissões existentes.

Se o contexto, orçamento de tokens ou recursos estiver próximo do limite:

- Concluir o bloco atual quando seguro.
- Guardar evidências.
- Registar cenários executados.
- Registar o que falta executar.
- Indicar o ponto exato de continuação.

Não reduzir silenciosamente a cobertura.

Não declarar uma auditoria concluída quando apenas parte dela foi executada.

## 30. ORDEM DE PRIORIDADE

Executar primeiro:

1. Segurança e isolamento.
2. Integridade financeira.
3. Importação e deduplicação.
4. Backup, restauro e rollback.
5. Cartões e reembolsos.
6. Contratos e compromissos.
7. Concorrência.
8. Browser e funcionalidade.
9. Acessibilidade.
10. Desempenho.
11. Documentação e preparação da release.

O P0 existente em produção deve continuar destacado, sem tentar resolvê-lo diretamente em produção nesta sessão.

## 31. INSTRUÇÃO FINAL

Não procuro um relatório bonito.

Procuro um relatório verdadeiro.

Não procuro que todos os testes passem.

Procuro descobrir quais os testes que deveriam falhar e ainda não existem.

Não procuro confirmar que o Home ERP está pronto.

Procuro evidências suficientemente fortes para decidir se está ou não pronto.

Sê exigente. Sê metódico. Sê independente. Questiona pressupostos. Tenta reproduzir situações reais e situações extremas.

Quando encontrares um problema, não o escondas.

Quando não conseguires testar algo, declara-o.

Quando uma operação apresentar resultados corretos, demonstra porquê.

**Abre a aplicação. Utiliza-a. Explora-a. Tenta quebrá-la. Verifica cada valor financeiro. Protege a integridade dos dados.**

Começa agora pela Fase 1, com a preparação, inventário, matriz de cobertura e execução progressiva da auditoria independente.

Não te limites a apresentar um plano de trabalho: executa efetivamente a auditoria e produz evidências.

Não iniciar correções de código antes do relatório consolidado e da autorização aplicável.

**HOME ERP — QA DEEP AUDIT**
**Objetivo: preparar a versão 1.0.0 Stable.**
**Qualidade acima da velocidade. Evidências acima de opiniões. Segurança acima de conveniência.**
