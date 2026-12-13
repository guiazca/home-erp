# Importação e deduplicação

Para **qualquer** importação (extratos, documentos, medições, contactos). Critérios
do proprietário: **cada linha rastreável; nenhuma perda silenciosa; sem
duplicações; pré-visualização igual à confirmação.**

## O leitor recusa o que não percebe
QA-001: IMP-003, IMP-005, IMP-006, IMP-007, IMP-015, IMP-016, IMP-019, IMP-021, TRC-003, TRC-018, TRC-020, XIMP-003.
Aspas soltas e um `CR` isolado fundiram linhas; um separador errado multiplicou por 100; o leitor apagava caracteres até «parecer» um número.
- **Prevenir:** leitura estrita; o sinal aplica-se **uma** vez (um sufixo D/C não se inverte de novo na conferência, XIMP-003); uma moeda incompatível com a conta nunca é convertida 1:1 em silêncio (**por decidir, DE-9:** recusar ou outro tratamento); nada de limpar caracteres; separadores, formato de data, codificação e colunas explícitos e validados; preservar o original.
- **Detetar:** corpus adverso (aspas, `CR`, `;` a mais, BOM, Windows-1252, UTF-16, NUL, colunas vazias ou repetidas, valores no outro formato).
- **Rever:** `replace(/[^0-9…]/g, '')`; conversão que nunca falha; valor por omissão para o que não se reconhece.

## Cada linha tem destino e motivo
QA-001: IMP-004, IMP-017, TRC-008, TRC-010, IMP-018, XIMP-002, IMP-014.
- **Prevenir:** linhas do ficheiro = importadas + recusadas com motivo, **fechado pelo produto**; número de linha do ficheiro original; o resultado diz o que ficou de fora; estado certo mesmo com falha a meio.
- **Detetar:** reconciliar por contagem e soma com um oráculo próprio; matar o processo a meio; reler a pré-visualização.
- **Rever:** `continue` ou `filter` sem registo; «ignoradas: N» sem motivo; contadores calculados antes de gravar.

## A importação encontra o que já existe
QA-001: IMP-010, IMP-020.
- **Prevenir:** procurar em todo o histórico ou dizer que há um limite; a pessoa não pode ser levada a duplicar um registo que reconhece. **Por decidir (DE-11):** permitir ligar no ecrã, ou avisar e deixar a linha por marcar (recomendação para a 1.0.0).
- **Detetar:** candidato fora do limite de pesquisa; movimento registado à mão e depois importado.
- **Rever:** pesquisa com `take` fixo sem aviso.

## Uma só regra de duplicados, independente da ordem
QA-001: IMP-001, IMP-002, IMP-008, IMP-011, IMP-012, TRC-004, TRC-013, TRC-014, TRC-019, TRC-021.
A ordem em que se marcavam as linhas fazia perder uma compra legítima.
- **Prevenir:** a mesma função nas duas fases, sob bloqueio; registos legítimos iguais contam-se, não se colapsam; identificadores externos não são únicos por hipótese; ligar valida moeda, data e disponibilidade; a deteção **sugere**, não decide; uma ação alternativa sobre a mesma linha (por exemplo, «Pagamento») passa **a mesma verificação sob bloqueio** (IMP-008). **Por decidir (D9):** o que fazer a um registo manual feito depois da pré-visualização e se os «talvez duplicado» vêm por marcar.
- **Detetar:** iguais legítimos, extratos sobrepostos, id repetido, **todas as ordens de seleção**, o corpo exatamente como o ecrã o envia, registo manual feito entre as duas fases.
- **Rever:** chave de comparação diferente entre `preview` e `confirm`; resultado que depende da ordem do array.

Achados posteriores à QA-001: IMP-023 (linha descartada por duplicação marcada como importada, sem movimento) e IMP-024 (mensagem «Talvez duplicado» que descrevia uma recusa que a API não faz).
- **Prevenir:** reivindicar o registo só quando a linha vai gerar movimento; a mensagem descreve a regra efetiva.
- **Detetar:** duas pré-visualizações do mesmo extrato confirmadas em sequência; texto comparado com a condição real da API.
- **Rever:** escrita de estado antes de uma verificação que pode retornar sem erro.

## O ecrã não transporta estado de um ficheiro para o seguinte
QA-001: XIMP-001, IMP-022, TRC-022.
- **Prevenir:** repor mapeamento e escolhas a cada ficheiro; um erro num ficheiro não bloqueia os seguintes; o que o ecrã mostra é o que envia.
- **Detetar:** dois ficheiros seguidos de formatos diferentes; «Recomeçar»; inspecionar o pedido enviado.
- **Rever:** estado de formulário que sobrevive à troca de ficheiro; controlo que mostra um valor e envia outro.
