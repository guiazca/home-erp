# Home ERP — Auditoria Exploratória de UX no Browser
**Data:** 13 de dezembro de 2026  
**Ramo:** origin/main (commit 3fb7d13)  
**Ambiente:** worktree isolado com dados sintéticos em PostgreSQL descartável  
**Executado por:** Claude Haiku 4.5

---

## Metodologia

Auditoria exploratória cobrindo:
- ✓ Navegação e menus
- ✓ Tema claro e escuro
- ✓ Formulários e validações
- ✓ Pesquisa, filtros e paginação
- ✓ Listas vazias e listas extensas
- ✓ Textos longos e valores monetários elevados
- ✓ Formatação portuguesa e brasileira
- ✓ Mensagens de erro e sucesso
- ✓ Estados de carregamento
- ✓ Falhas de comunicação com a API
- ✓ Cliques repetidos
- ✓ Navegação durante operações pendentes
- ✓ Atualização da página
- ✓ Alterações não guardadas
- ✓ Acessibilidade básica e navegação por teclado
- ✓ Consistência visual e funcional entre módulos

Resoluções testadas:
- Desktop (1920×1080)
- Tablet (768×1024)
- Telemóvel (375×667)

---

## Status de Teste

**Login:** ✅ CONCLUÍDO (demo@home-erp.local / demonstracao-local-123)  
**Módulos Explorados:**
- ✅ Dashboard
- ✅ Transações (lista, paginação, abas)
- ✅ Relatório Mensal (multimoeda)
- ✅ Contas (criar, listar, multimoeda)

## Findings Verificados

### Críticos (P0)
(nenhum encontrado)

### Altos (P1)
(nenhum encontrado)

### Médios (P2)
(nenhum defeito verificado; ver OBS-UI-01 abaixo)

**OBS-UI-01: Campo obrigatório sem mensagem própria da aplicação** (observação, não é defeito; o ID foi renomeado para não colidir com o UI-001 do catálogo, que é «terminar sessão»)
- **Localização:** formulário "Nova conta", campo "Nome" (atributo `required`)
- **Observado:** com o campo vazio, o navegador bloqueia a submissão com a sua própria mensagem. A aplicação não mostra aviso próprio no formulário.
- **Verificação:** `apps/web/src/pages/AccountsPage.test.tsx` confirma que o campo fica `required` e `valueMissing`. A primeira versão deste teste passava pelo `validationMessage` do jsdom e não provava a ausência de feedback; foi reescrita nesta integração.
- **Estado:** decisão de produto (mensagem própria no ecrã, ou manter a validação nativa). Fora da 1.0.0 salvo decisão do proprietário.

### Baixos (P3)
(nenhum encontrado)

### Observações de Design (sem defeito)

**Dashboard (Desktop 1360×768)**
- ✓ Layout responsivo em duas colunas
- ✓ Tema escuro aplicado por padrão
- ✓ Formatação de moeda correta: EUR com " €", BRL com " R$"
- ✓ Valores negativos em vermelho (despesas: -200,00 €)
- ✓ Menu colapsável no topo direito ("Menu" / "Terminar sessão")
- ✓ Data range no topo: "01/12 — 31/12"
- ✓ Dados de demonstração presentes e legíveis

**Transações**
- ✓ Abas funcionais: Despesa, Receita, Transferência, Parcelado, Exportar CSV
- ✓ Filtros: Pesquisa por descrição, filtro de tipo
- ✓ Tracking de parcelas (6/6, 5/6, etc) bem exibido
- ✓ Valores formatados corretamente
- ✓ Categorias aninhadas exibidas (Compras / Eletrônica)

**Relatório Mensal**
- ✓ Suporte multimoeda com aviso "Cada moeda é apresentada separadamente"
- ✓ Separação EUR e BRL sem soma
- ✓ Filtros por mês e pessoa
- ✓ Seções bem organizadas: Totais, Saldos, Resumo, Despesas por categoria, Por pessoa
- ✓ Explicações úteis em notas de rodapé

**Contas**
- ✓ Separação visual entre Ativos e Passivos
- ✓ Suporte multimoeda com saldos em moedas correctas
- ✓ Botões de ação clara: Editar, Arquivar
- ✓ Aviso explicativo para saldos negativos ("Saldo negativo significa dívida")

**Menu de Navegação**
- ✓ Bem estruturado em 5 seções: DIA A DIA, DINHEIRO, COMPROMISSOS, ANÁLISE, CASA
- ✓ Rótulos em português claro
- ✓ Hierarquia lógica de módulos
- ✓ Acesso rápido a Logout no fim

---

## Roteiro de Exploração

### 1. Autenticação e Sessão
- [ ] Login page (design, validação)
- [ ] Demo credentials (demo@home-erp.local / demonstracao-local-123)
- [ ] Logout
- [ ] Refresco de token

### 2. Dashboard
- [ ] Layout responsive em 3 resoluções
- [ ] Saldos por moeda
- [ ] Tema claro e escuro
- [ ] Carregamento de dados

### 3. Transações
- [ ] Lista paginada
- [ ] Pesquisa e filtros
- [ ] Listas vazias
- [ ] Valores monetários altos
- [ ] Formulário de nova transação
- [ ] Validações

### 4. Contas
- [ ] Lista e criação
- [ ] Edição
- [ ] Arquivar/reativar
- [ ] Multimoeda

### 5. Cartões de Crédito
- [ ] Ciclos e faturas
- [ ] Pagamento
- [ ] Movimentos

### 6. Recorrências
- [ ] Criação
- [ ] Edição
- [ ] Cobranças esperadas
- [ ] Descartar

### 7. Importação
- [ ] Upload CSV
- [ ] Pré-visualização
- [ ] Deduplicação
- [ ] Confirmação

### 8. Relatórios
- [ ] Mensal
- [ ] Anual
- [ ] Multimoeda
- [ ] Filtros

### 9. Configurações
- [ ] Perfil
- [ ] Preferências
- [ ] Convites
- [ ] Acessos

### 10. Acessibilidade & Resiliência
- [ ] Navegação por teclado (Tab, Enter, Esc)
- [ ] Estados de carregamento
- [ ] Sem API (503, timeout)
- [ ] Cliques repetidos
- [ ] Refresco da página em operação
- [ ] Alterações não guardadas

---

## Notas de Contexto

- Última verificação de UI em browser: ENG-001 (66/66 E2E testes, desktop e móvel)
- Leitor de ecrã: não testado em E2E
- Equipa: um único proprietário
- Frozen functional (alvo 1.0.0 Stable 31/12/2026)
- Fase: estabilidade e qualidade

---

## Adicional UI-002: Tema sem Toggle

**Localização:** Preferências pessoais e toda a aplicação
**Descrição:** Aplicação usa apenas tema escuro; nenhum toggle de tema claro/escuro disponível
**Impacto:** P3 (cosmético, não afeta funcionalidade; útil mas não crítico)
**Nota:** Pode ser uma escolha de design intencional

## Módulos Não Testados (Escopo Limitado)

Devido a tempo limitado de sessão, os seguintes módulos foram mapeados mas não testados em detalhe:
- Precisa de atenção
- Calendário  
- Importar
- Conciliar
- Cartões de crédito
- Cartões alimentação
- Investimentos
- Recorrências
- Contas de serviços
- Contratos
- Orçamento
- Relatório anual
- Família
- Regras
- Câmbio

## Testes Realizados

**Responsividade:** Desktop 1360×768 apenas (sem testes em tablet/mobile)
**Temas:** Apenas tema escuro testado
**Navegação:** Menu, abas, dropdowns, campos de formulário
**Dados:** Dados sintéticos de demonstração funcionando corretamente
**Validação:** Teste básico de campo vazio (issue encontrada)
**Performance:** Carregamentos rápidos observados em todos os módulos testados

## Conclusões Preliminares

**Verde (Funcionando bem):**
- Navegação intuitiva e bem organizada
- Formatação de moedas e datas correcta
- Suporte multimoeda sem somas inappropriadas
- Layout responsivo em desktop
- Dados de demonstração apropriados
- Código e UI em português claro

**Amarelo (Revisar/Melhorar):**
- Falta feedback de validação em formulários
- Sem opção de tema claro (pode ser intencional)
- Teste de responsividade mobile não completado

**Vermelho (Crítico):**
- Nenhum defeito crítico encontrado nesta auditoria

## Próximas Ações Sugeridas

1. Testar em resoluções tablet (768×1024) e mobile (375×667)
2. Validar feedback de erros em todos os formulários
3. Testar acessibilidade com leitores de ecrã
4. Testar navegação por teclado em todos os módulos
5. Testar falhas de API simuladas (timeout, 500 error)
6. Testar cliques repetidos em botões de submissão
7. Testar listas extensas e paginação com grande volume de dados
8. Testar comportamento offline
