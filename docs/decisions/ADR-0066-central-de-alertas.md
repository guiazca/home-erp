# ADR-0066 — Central de alertas por reconciliação

| Campo               | Valor                                                                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**          | Aceite (01/01/2027), por decisão do proprietário: «Construir a fase 1»                                                                                                        |
| **Data**            | 2027-01-01                                                                                                                                                                    |
| **Gate**            | Fora de Gate (decisão do proprietário)                                                                                                                                        |
| **Aprovador**       | Proprietário, 01/01/2027, sobre o [estudo da central de alertas](https://claude.ai/artifact/Wwoo7YsEE7JNuGAivjWLZa)                                                           |
| **Substitui**       | —                                                                                                                                                                             |
| **Substituído por** | —                                                                                                                                                                             |
| **Relacionado**     | [ADR-0011](ADR-0011-postgres-outbox-worker.md), [ADR-0050](ADR-0050-visibilidade-global-do-agregado.md), [ADR-0052](ADR-0052-estrutura-multi-aplicacoes.md), [ADR-0053](ADR-0053-seguidor-de-precos.md) |

## Contexto

O Home ERP já percebe muito do que merecia um aviso (contas a vencer, cobranças em falta, garantias
e contratos a terminar, preços, jogos grátis, falhas de e-mail e de backup), mas cada módulo guarda
isso para si. Quem não abre a tela certa não fica sabendo. O proprietário quer um lugar único, e
primeiro na própria aplicação, sem depender de HTTPS.

## Decisão

1. **Uma central na plataforma, não um serviço externo.** Usa o banco e a fila `core.jobs` que já
   existem. A plataforma nunca importa módulos: as fontes registam-se numa lista, e o ESLint recusa
   a importação ao contrário.

2. **Reconciliação, não eventos.** Cada aplicação diz, em cada recolha (de 5 em 5 minutos, por
   agregado), quais os alertas que são verdade agora. A central compara com o que tem gravado e cria,
   fecha ou reabre. Não há ganchos nos módulos, e a mesma regra cobre datas, factos e problemas. Um
   alerta que deixa de ser verdade fecha sozinho. Uma fonte que falha não fecha nada.

3. **O alerta guarda dados, não frases.** O tipo (um código fechado), os dados (datas ISO, montantes
   como texto decimal) e a rota. A web monta a frase no idioma de quem lê (ADR-0064).

4. **Uma leitura por pessoa.** Um alerta é do agregado ou de uma pessoa (jogos da lista de desejos).
   Reabrir um alerta apaga as leituras dele, porque é novo para todos. Leitura marcada por uma pessoa
   com papel de leitura é permitida; credenciais de IA não entram nas rotas de alertas.

5. **Visão partilhada.** Os alertas das Finanças usam só a visão partilhada (ADR-0050): o dinheiro de
   um titular oculto nunca aparece num alerta do agregado.

6. **Regras contra o ruído.** Cada assunto tem uma chave estável que inclui a etapa (30 e 7 dias, 3 e
   0 dias), por isso uma etapa nova fecha a anterior e abre um alerta não lido. Cobrança recorrente
   espera a tolerância da própria recorrência.

## Consequências

- Não há notificações no telemóvel nesta fase. Esse canal é a fase 3 e precisa de HTTPS
  (estudo das notificações, ainda sem construção).
- A tabela `outbox_events` continua sem uso; a central não a utiliza.
- Um servidor parado não consegue avisar que parou. Isso pede um vigia externo, fora deste plano.
- Backup e restauro levam as tabelas `core.alerts` e `core.alert_reads` como as outras, porque o
  backup copia a base inteira.

## Alternativas consideradas

- **Caixa «Precisa de atenção» alargada.** Pertence às Finanças, e os outros módulos teriam de
  funcionar com ela desligada. Continua a existir como trabalho a resolver; o alerta é só o toque no
  ombro que leva até lá.
- **Ferramenta externa de avisos.** Canais prontos, mas mais um serviço para manter, e as regras de
  quem vê o quê ficariam repetidas fora do Home ERP.
