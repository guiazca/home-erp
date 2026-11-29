# Sprint de 29/11/2026 — decisões

Registo das decisões tomadas durante a sprint. A coluna «Quem decidiu» distingue
o que o proprietário decidiu do que o agente coordenador decidiu **por delegação**.
Nenhuma destas decisões autoriza *merge*, release ou deployment.

## Do proprietário

A 29/11, cerca das 16h33, perante o pedido de decidir a DE-6 e a DE-13, o
proprietário respondeu «pode desbloquear». Aplicaram-se as **recomendações já
registadas** em [decisões pendentes](../eng-001/decisoes-pendentes.md); o
coordenador comunicou essa leitura de imediato.

| N.º | Decisão aplicada |
| --- | --- |
| DE-6 (CON-007) | (a): validar o nome do fornecedor sob bloqueio, sem *migration* e sem alterar duplicados já gravados |
| DE-13 (DOM-008) | Variação de fatura sem linhas não se atribui à tarifa; mostra «sem decomposição» |

A DE-13 **não** define que tipos de linha contam para o preço: a parte da «linha
pontual» do DOM-008 continua aberta.

## Do coordenador, por delegação

A 29/11, cerca das 17h10, o proprietário pediu: «Tome a decisao e documente»,
sobre as três perguntas seguintes. **São reversíveis pelo proprietário.**

### C-01 — Campo «Moeda» no cartão de crédito novo (#68, UI-015)

**Aceite.** O plano marcava a UI-015 como «Pede decisão». A API já aceitava a moeda
e o ecrã de perfil já diz que a preferência é «Sugerida ao criar contas e cartões».
O campo vem preenchido com a preferência (ou a moeda base) e é editável; sem
preferência, o pedido é o mesmo de antes. Corrige o defeito, não cria uma regra
nova. Muda o que é enviado: revisto e testado em browser como R3.

### C-02 — Categoria de uma transferência com tarifa na lista (#67, FIN-001)

**Aceite** mostrar «—», como numa transferência sem tarifa (coerente com a D15 no
CSV simples). Antes, a lista apresentava a tarifa como valor da transferência.
Relatórios, orçamento e CSV continuam a contar a tarifa na categoria dela.

**Resíduo aceite:** o filtro pela categoria da tarifa devolve a transferência, com
o capital e sem mostrar a tarifa. Mostrar a tarifa na lista seria funcionalidade
nova: fica no *backlog* (BL-SPR29-01), sem autorização para começar.

### C-03 — Só uma das duas faturas sem linhas (#83, DOM-008)

**Também fica «sem decomposição».** Separar preço de consumo exige as linhas das
duas faturas; com as de uma só, a causa seria inventada, o que a DE-13 quer evitar.
**Tipo de alerta:** mantém-se `AMOUNT_INCREASE`. A revisão independente concluiu
que a aplicação a uma só fatura sem linhas cabe na DE-13 e não é regra nova, e que
o tipo (já existente no esquema) resulta de não atribuir a causa. **Atenção:** muda
a classificação dos alertas novos que aparecem ao utilizador. Os alertas já
gravados não mudam.
