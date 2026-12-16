# Política de Dados

**Estado:** normativo

Define como os dados são identificados, representados, datados, corrigidos e
rastreados. Subordinado à [Constituição](01-project-constitution.md).

---

## 1. Identificadores

**Decisão: UUIDv7 gerado pela aplicação.** Ver [ADR-0012](../decisions/ADR-0012-uuidv7-identifiers.md).

- Não expõe contagens sequenciais nem permite enumeração.
- É aproximadamente ordenável por tempo, o que preserva localidade de índice.
- Permite gerar o identificador antes da escrita, o que simplifica importações,
  outbox e futuras sincronizações.

Identificadores nunca são reutilizados. Identificadores de entidades privadas não
aparecem em URLs partilháveis fora do contexto autenticado.

## 2. Tempo

- Instantes persistidos como `timestamptz`, normalizados para **UTC**.
- A timezone IANA do household — e a do evento, quando difere — é guardada
  explicitamente como dado próprio.
- **Nunca inferir timezone a partir do offset.** Um offset não identifica uma
  timezone e não sobrevive a mudanças de horário de verão.
- Documentos e registos importados preservam o timestamp e a timezone originais,
  além da versão normalizada.
- Datas civis sem instante — data de uma fatura, data de vencimento — são
  guardadas como data, não como instante à meia-noite.

## 3. Dinheiro

- Moeda identificada por código **ISO 4217**, sempre explícita. Não há moeda
  implícita.
- Montantes em `numeric`, nunca `float`, `double` ou `number`.
- Recomendação de precisão: `numeric(20,6)` para montantes.
- Câmbios e taxas com precisão superior: `numeric(24,12)`.
- Em TypeScript, os cálculos usam um tipo decimal dedicado. O tipo `number` não
  entra em nenhum caminho de cálculo monetário.
- Arredondamento é **explícito**, definido por moeda e por operação, nunca deixado
  ao comportamento por omissão da linguagem.
- Conversões de moeda registam a taxa usada, a sua fonte e o momento.

## 4. Classificação de dados

| Nível | Exemplos | Tratamento |
| --- | --- | --- |
| **Crítico** | Credenciais, tokens, chaves de cifra | Nunca em log, nunca em auditoria, nunca legível |
| **Altamente sensível** | Dados médicos, documentos de identificação | Acesso restrito dentro do household; retenção e eliminação definidas |
| **Sensível** | Saldos, transações, contas, cartões, património | Isolamento por household; auditoria completa |
| **Interno** | Categorias, preferências, etiquetas | Isolamento por household |
| **Operacional** | Logs sanitizados, métricas, health | Sem dados privados |

Detalhe em [docs/security/02-data-classification.md](../security/02-data-classification.md).

## 5. Proveniência

Todo o dado derivado indica:

- fonte;
- ficheiro ou registo de origem;
- lote de importação;
- ator;
- data;
- regra ou modelo utilizado;
- versão dessa regra ou modelo;
- confiança, quando aplicável;
- estado de revisão.

### Distinções obrigatórias

| Tipo | Tratamento |
| --- | --- |
| Original importado | Imutável, ligado ao ficheiro de origem |
| Normalizado | Derivado, versionado e reproduzível |
| Correção humana | Ator, motivo, estado antes e depois |
| Resultado de regra | Identificador e versão da regra |
| Resultado de IA | Modelo, versão, confiança, estado de aprovação |

Um dado normalizado tem de poder ser reproduzido a partir do original e da versão
da regra que o gerou. Se não puder, a normalização é um defeito.

## 6. Imutabilidade e correção

- O registo original importado **não é alterado**, em nenhuma circunstância.
- Um lançamento contabilizado não é reescrito silenciosamente. Correções
  significativas produzem reversão, ajuste ou nova revisão ligada à anterior.
- Campos de conveniência — categorização, notas, etiquetas — são editáveis, mas
  mantêm histórico.
- Operações destrutivas exigem autorização explícita e ficam em auditoria.

## 7. Auditoria

A trilha de auditoria é **append-only**. Regista ator, tipo de ator, household,
ação, entidade, identificador, instante, origem, correlation ID, idempotency key,
motivo quando exigido, campos alterados com valores sensíveis redigidos, e
referência à revisão anterior.

Tipos de ator distinguidos: `human`, `system`, `rule`, `ai`, `integration`.

A auditoria observa; nunca participa em decisões de negócio.

## 8. Retenção e eliminação

- A retenção da auditoria é uma decisão pendente do proprietário.
- A retenção de dados médicos é uma decisão pendente e **bloqueia a gestão médica**.
- Ficheiros carregados têm estado de retenção próprio.
- Eliminação a pedido tem de remover blobs, metadados e derivados, preservando a
  entrada de auditoria que regista a eliminação.

## 9. Exportação

O proprietário tem de conseguir extrair os seus dados em formato legível e
reimportável, sem depender da aplicação estar funcional. Exportação básica é
requisito do MVP.

## 10. Decisões pendentes

Estas decisões pertencem ao proprietário e bloqueiam o que é indicado:

| Decisão | Bloqueia |
| --- | --- |
| Prazo de retenção da auditoria | Eliminação e exportação definitivas |
| Política específica para dados médicos | **Gestão médica** |
| RPO e RTO finais | Operação com dados reais |
| Destino e chave dos backups | Operação com dados reais |
| Autorização para uso de dados reais | Operação com dados reais |
