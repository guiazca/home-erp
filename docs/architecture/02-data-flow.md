# Fluxos de Dados

**Estado:** aprovado no Gate 0

Descreve o desenho pretendido. Nenhum destes fluxos está implementado.

---

## 1. Entrada manual

```
Utilizador
  → formulário validado no cliente (conveniência)
  → API autenticada
  → autorização por household (barreira real)
  → validação na fronteira (barreira real)
  → caso de uso
  → transação PostgreSQL
      ├── facto de negócio
      ├── evento de auditoria
      └── evento de outbox
  → resposta
```

A validação no cliente existe para dar feedback rápido. **Não é um controlo.** A
validação e a autorização que contam acontecem no servidor.

Auditoria e outbox são escritos **na mesma transação** do facto de negócio. Se a
transação falha, não fica registo parcial; se ela passa, o efeito secundário está
garantido para execução posterior.

## 2. Importação

```
Upload
  → validação técnica (tamanho, tipo detetado, limites)
  → hash SHA-256 e registo do ficheiro
  → criação de ImportBatch
  → registos originais gravados IMUTÁVEIS (ImportedSourceRecord)
  → normalização (derivada, versionada, reproduzível)
  → deduplicação
  → revisão humana
  → criação ou associação de transações
  → auditoria
```

Propriedades exigidas:

- **Idempotência.** Reprocessar o mesmo ficheiro não duplica dados. A chave de
  idempotência combina hash do ficheiro e identidade do registo de origem.
- **Imutabilidade.** O `ImportedSourceRecord` nunca é alterado. Correções produzem
  novas versões normalizadas que continuam a apontar para o original.
- **Reprodutibilidade.** Dado o original e a versão da regra de normalização, o
  resultado normalizado tem de ser reproduzível.
- **Falha parcial.** Um lote parcialmente falhado não deixa o sistema num estado
  ambíguo: os registos válidos ficam, os inválidos ficam marcados com o motivo, e o
  lote regista o resultado.
- **Revisão antes do efeito.** A criação de transações a partir de uma importação
  passa por revisão humana antes de contar para saldos.

## 3. Resultado de regra ou de IA

```
Dados aprovados
  → regra ou modelo identificado
  → resultado gravado num espaço SEPARADO
      ├── confiança
      ├── explicação
      ├── modelo/regra e respetiva versão
      └── estado de revisão
  → revisão humana
  → aceite ou rejeitado
  → se aceite: comando de alteração auditado, com origem automática identificada
```

**A sugestão nunca escreve no dado.** Ver
[Artigo 6 da Constituição](../constitution/01-project-constitution.md) e o
invariante I9.

A única exceção possível é uma regra que o proprietário autorizou previamente e por
escrito — e mesmo essa produz auditoria com tipo de ator `rule`.

## 4. Correção financeira

```
Transação contabilizada
  → pedido de correção com motivo
  → nova revisão ligada à anterior (TransactionRevision)
  → estado anterior preservado
  → evento de correção em auditoria (ator, motivo, antes, depois)
  → saldos recalculados a partir do estado corrente
```

Nunca por `UPDATE` silencioso sobre o registo original. O histórico tem de permitir
reconstruir o que o sistema afirmava em qualquer momento passado.

## 5. Identificadores, tempo e dinheiro

Estas regras são normativas e vivem na
[Política de Dados](../constitution/04-data-policy.md):

- **IDs:** UUIDv7 gerado pela aplicação.
- **Tempo:** `timestamptz` em UTC, com timezone IANA guardada explicitamente;
  nunca inferir timezone a partir do offset.
- **Dinheiro:** `numeric(20,6)` para montantes, `numeric(24,12)` para câmbios,
  moeda ISO 4217 sempre explícita, tipo decimal em TypeScript, arredondamento
  explícito.

## 6. Proveniência

Todo o dado derivado carrega fonte, ficheiro ou registo de origem, lote de
importação, ator, data, regra ou modelo usado, versão desse artefacto, confiança
quando aplicável e estado de revisão.

| Tipo de dado | Mutável? | Rastreia |
| --- | --- | --- |
| Original importado | Não | Ficheiro, lote, hash |
| Normalizado | Versionado | Original + versão da regra |
| Correção humana | Versionado | Ator, motivo, antes/depois |
| Resultado de regra | Versionado | Identificador e versão da regra |
| Resultado de IA | Versionado | Modelo, versão, confiança, aprovação |
