# Escopo do MVP

**Estado:** baseline do Gate 0 — **em revisão pelo mandato F1-FIN**

> Este documento regista o escopo herdado do relatório F0. O mandato F1-FIN, de
> pesquisa de mercado e desenho do vertical financeiro, foi explicitamente
> instruído a **não assumir que este escopo está correto** e poderá revê-lo antes de
> o Gate 3 abrir. Até lá, este é o baseline, não a decisão final.

---

## Definição

O MVP é o produto mínimo que resolve um problema real com dados reais, com
segurança e com recuperação demonstrada.

**Não é** um protótipo. A partir do momento em que o proprietário coloca dados
financeiros verdadeiros no sistema, backup, restore, auditoria e isolamento deixam
de ser opcionais — daí o MVP terminar no Gate 5 e não antes.

Prazo indicativo: 2 a 3 meses de trabalho progressivo, condicionado à
disponibilidade do proprietário e ao rigor dos Gates. É uma estimativa, não um
compromisso.

## Obrigatório no MVP

### Identidade e household (Gate 2)

- Login e sessões seguras
- Household como unidade de isolamento
- Utilizadores e memberships

### Financeiro (Gate 3)

- Contas
- Cartões
- Categorias
- Receitas e despesas
- Transferências entre contas próprias
- Fluxo de caixa
- Metas simples
- Entrada manual

### Importação e rasto (Gate 4)

- Importação CSV inicial
- Deduplicação básica
- Proveniência
- Trilha de auditoria
- Histórico de alterações

### Operacional (Gate 5)

- Dashboard básico
- Exportação básica
- Backup
- **Restore testado**
- Interface responsiva
- Testes automatizados essenciais

## Importante logo após o MVP

- Orçamentos completos
- Assinaturas e deteção de aumento de preço
- Faturas de cartão mais avançadas
- Regras de categorização
- Notificações
- Múltiplos formatos de extrato
- Anexos financeiros
- PWA instalável
- MFA

## Futuro

Agenda, saúde, fitness, património, OCR, deteção avançada de anomalias, IA,
pesquisa semântica, integração com calendários, integração bancária.

## Explicitamente fora do escopo inicial

Cada um destes é uma recusa deliberada, não um esquecimento:

- Microserviços
- Aplicação móvel nativa
- Kubernetes
- GraphQL
- OCR de produção
- Aconselhamento médico
- Execução financeira automática — pagamentos, movimentação de dinheiro,
  cancelamento de contratos
- Ligação direta ao OnPromise
- SaaS público multi-tenant
- Suporte a organizações externas
- Sincronização bancária automática

## Critério de sucesso do MVP

O MVP está bem definido se, no fim do Gate 5, o proprietário puder responder
afirmativamente a todas estas perguntas:

1. Consigo registar e consultar as finanças da família sem folhas de cálculo?
2. Consigo importar um extrato sem duplicar transações?
3. Consigo saber de onde veio cada valor e quem o alterou?
4. Consigo confiar que ninguém fora do household vê estes dados?
5. Se a máquina morrer hoje, consigo recuperar tudo — e já o demonstrei?

Se alguma resposta for negativa, o MVP não está pronto, independentemente das
funcionalidades existentes.
