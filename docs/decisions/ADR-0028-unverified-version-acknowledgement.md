# ADR-0028 — Restaurar um backup cuja versão não se pode comparar exige reconhecimento explícito

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-12-01 |
| **Gate** | Remediação 1.0.0 (BKP-017) |
| **Aprovador** | Proprietário, 01/12/2026 (decisão sobre a política de versões não SemVer) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

A guarda de «versão mais recente» do restauro compara a versão do backup com a
instalada pela precedência SemVer 2.0.0. Quando uma das duas não é SemVer (por
exemplo `stable`, `development`, um SHA ou texto livre), a comparação não se
pode fazer. Até aqui, nesse caso nenhum reconhecimento era exigido e o restauro
seguia sem aviso (BKP-017, P2). Um controlo documentado não pode falhar em
aberto.

A decisão de fundo estava registada como pendente no relatório de auditoria
(«uma versão não reconhecida deve exigir reconhecimento explícito, ou continuar
a passar?»). O proprietário decidiu a 01/12/2026.

## Decisão

1. Quando o esquema do backup é igual ao da base de destino e **não é possível
   comparar as versões por não serem SemVer**, o restauro **exige** o
   reconhecimento `unverified-version`.
2. A interface mostra um alerta que diz que não foi possível determinar a
   compatibilidade das versões, indica as duas versões e pede confirmação
   explícita antes de o restauro poder avançar.
3. O reconhecimento **não contorna** nenhuma outra verificação: esquema
   (mais recente, mais antigo, divergente, vazio), migrations por concluir,
   metadados que não coincidem com o dump, integridade dos originais e
   bloqueios de manutenção continuam a bloquear.
4. A confirmação vale só para o backup selecionado: mudar de backup a
   invalida.
5. Para versões SemVer válidas o comportamento **mantém-se**: `newer-version`
   quando o backup é mais recente, segundo a precedência SemVer (com
   pré-lançamentos). A correção da perda silenciosa desta confirmação é parte
   da decisão.
6. Um reconhecimento pedido que nenhum motivo exige é reportado no registo como
   ignorado, para que nunca desapareça sem aviso.

## Alternativas consideradas

### Alternativa A — continuar a passar sem confirmação

Recusada: é a falha em aberto que o BKP-017 regista. Um restauro sem
comparação de versões ficaria sem nenhum sinal ao operador.

### Alternativa B — recusar sempre versões não SemVer

Recusada: bloquearia restauros legítimos (por exemplo, uma instalação com
`HOME_ERP_VERSION` de canal) sem dar ao operador a forma de decidir. O
reconhecimento explícito dá a decisão a quem a pode tomar, sem contornar
nenhuma verificação.

## Consequências

### Positivas

- Um restauro sem comparação de versões passa a ter um passo explícito e
  visível.
- A confirmação não se perde em silêncio nem se aplica a outro backup.

### Negativas

- Instalações que usam etiquetas de canal (`stable`, `development`) pedem
  reconhecimento em cada restauro com metadados. É um custo aceite.
- Um reconhecimento de versão não prova compatibilidade: o esquema continua a
  ser a única prova, como já era.

## Referências

- Achado BKP-017 em [docs/reports/qa/achados/backup.md](../reports/qa/achados/backup.md).
- Comportamento e limites em [09 — Backup e restauração](../operations/09-backup-e-restauracao.md).
