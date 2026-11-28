# ADR-0027 — Ordem única de bloqueios nas recorrências e na liquidação

| Campo | Valor |
| --- | --- |
| **Estado** | Proposto (aceite com o *merge* do PR que o introduz) |
| **Data** | 2026-11-28 |
| **Gate** | Remediação 1.0.0 (REM-002: R2.2, parte, e R2.5) |
| **Aprovador** | Proprietário, por aprovar (DE-5 e DE-8) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

Validações lidas antes da transação e escritas sem condição permitiram que uma
despesa pagasse duas cobranças (CON-015), que as verificações repusessem como em
falta uma cobrança paga (CON-004) e que duas edições deixassem duas cobranças no
mesmo mês (CON-009). A base só garante a unicidade `(ruleId, dueDate)`: não sabe o
que é um período.

## Decisão

1. **Validar e escrever na mesma transação** (READ COMMITTED, como até aqui): ou o
   registo está bloqueado quando se lê, ou a escrita é condicional ao estado lido
   e uma contagem diferente da esperada aborta ou salta.
2. **Ordem dos bloqueios**, sempre por esta ordem, saltando os que não se usam:
   1. bloqueio consultivo das regras do agregado
      (`pg_advisory_xact_lock('recurring-rules:<household>')`): criar e editar
      regras, onde se verifica o duplicado;
   2. linha do contrato (`FOR SHARE`);
   3. linha da regra (`FOR NO KEY UPDATE`): editar, pausar e **gerar**;
   4. linha do movimento (`FOR UPDATE`; várias, por ordem de id): ligar, anular,
      emparelhar;
   5. linhas de cobranças: **só escritas condicionais ao estado**;
   6. faturas e restantes, como já faziam os fluxos de anulação.
3. Nenhum fluxo bloqueia a regra **e** um movimento.
4. **DE-8:** «um período, uma cobrança» garante-se gerando só sob o bloqueio da
   regra e comparando por período, **sem *migration***. O período é o mês civil nas
   frequências mensais e superiores; nas semanais e quinzenais, a data a menos de
   4 ou 7 dias.

## Alternativas consideradas

### Índice único por período

Exige *migration* com coluna nova, preenchimento de dados existentes e decisão
sobre os meses já duplicados; torna os backups anteriores «de esquema antigo» no
restauro. Fica para quando houver escrita das cobranças fora do serviço.

### Isolamento `SERIALIZABLE` com repetição

Exigiria repetir transações em todos os fluxos que tocam no movimento. É mais
código e mais difícil de testar que dois bloqueios de linha.

### Bloquear a linha do *household* em vez do bloqueio consultivo

Serializaria escritas sem relação que alterem o agregado.

## Consequências

### Positivas

Uma regra escrita e curta; sem *migration*; o mesmo padrão já usado nos cartões,
importações e acessos.

### Negativas

A garantia é da aplicação: uma escrita direta na base, ou um serviço novo que gere
cobranças sem o bloqueio, volta a permitir duplicados. Criar e editar regras do
mesmo agregado passa a ser em série.

### Riscos aceites

O `hashtext` pode colidir entre agregados: só causa espera a mais.

## Quando reconsiderar

Duas cobranças no mesmo período criadas depois desta correção, um *deadlock* nos
registos envolvendo estas tabelas, ou um segundo escritor de `expected_charges`.
