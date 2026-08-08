# Classificação de Dados

**Estado:** aprovado no Gate 0

Define níveis de sensibilidade e o tratamento exigido por cada um. Complementa a
[Política de Dados](../constitution/04-data-policy.md).

---

## Níveis

### Nível 4 — Crítico

Credenciais, hashes de password, tokens de sessão, chaves de cifra de backup,
chaves de API, segredos de integração.

| Regra | Valor |
| --- | --- |
| Em log ou auditoria | **Nunca**, em nenhuma forma |
| Em mensagem de erro | Nunca |
| Em backup | Sim, cifrado; a chave de cifra fica fora do backup |
| Em exportação | Nunca |
| Em fixtures ou testes | Nunca; apenas valores sintéticos |
| Em repositório Git | **Nunca** |
| Armazenamento | Hash irreversível quando aplicável |

### Nível 3 — Altamente sensível

Dados médicos, documentos de identificação, documentos de contrato com dados
pessoais, números completos de conta ou de cartão.

| Regra | Valor |
| --- | --- |
| Em log | Nunca |
| Em auditoria | Apenas o nome do campo alterado, com valores redigidos |
| Acesso | Restrito **dentro** do household, por permissão específica |
| Em backup | Sim, cifrado |
| Em exportação | Sim, a pedido explícito do titular |
| Eliminação | Controlada, com registo de auditoria da eliminação |
| Retenção | Pendente de decisão do proprietário — **bloqueia o Gate 7** |

Números de cartão são **mascarados** ou minimizados. **CVV nunca é armazenado**, em
nenhuma circunstância.

### Nível 2 — Sensível

Saldos, transações, contas, cartões, faturas, contratos, património, orçamentos,
metas.

| Regra | Valor |
| --- | --- |
| Em log | Apenas identificadores, nunca montantes com contexto identificável |
| Em auditoria | Sim, com campos alterados |
| Acesso | Isolamento por household; papel do membership |
| Em backup | Sim, cifrado |
| Em exportação | Sim |
| Imutabilidade | Originais importados imutáveis; alterações versionadas |

### Nível 1 — Interno

Categorias, etiquetas, preferências, configurações de interface, nomes de
fornecedores.

Isolamento por household aplica-se na mesma. Sem restrições adicionais.

### Nível 0 — Operacional

Logs sanitizados, métricas, resultados de health check, versões de migrations.

Não contêm dados privados. Podem sair do sistema para monitorização.

---

## Matriz de decisão rápida

Perante um dado novo, a pergunta é: **o que acontece se isto aparecer num log
partilhado?**

| Resposta | Nível |
| --- | --- |
| Alguém ganha acesso ao sistema | 4 |
| Alguém aprende algo íntimo sobre uma pessoa | 3 |
| Alguém aprende a situação financeira da família | 2 |
| Alguém aprende como a família organiza categorias | 1 |
| Nada acontece | 0 |

## Regras transversais

1. **Redação, não omissão.** A auditoria regista que um campo de nível 3 mudou, sem
   registar o valor. Saber que houve alteração é necessário; saber o quê, não.
2. **Minimização.** Não recolher o que não se vai usar. Um número de cliente de
   fornecedor pode ser guardado parcialmente.
3. **Herança pelo mais alto.** Um registo que combine dados de níveis diferentes é
   tratado pelo nível mais alto que contém.
4. **Ficheiros herdam do conteúdo.** Um PDF de análises médicas é nível 3, mesmo
   que os seus metadados técnicos sejam nível 1.
5. **Derivados herdam da origem.** Uma agregação de dados de nível 2 é nível 2,
   salvo se for demonstradamente anónima e não reversível.

## Dados que nunca são armazenados

- CVV de cartões.
- Credenciais bancárias do utilizador — qualquer integração bancária futura exige
  arquitetura própria e Gate dedicado.
- Passwords em texto legível ou de forma reversível.
- Dados pessoais reais em ambientes que não sejam produção.
