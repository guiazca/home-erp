# ADR-0026 — Uma instalação que perdeu a base não arranca vazia

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-11-28 |
| **Gate** | Remediação 1.0.0 (REM-001, R1.4) |
| **Aprovador** | Proprietário, 28/11/2026 (o comportamento vem da D6) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

O contentor da API corre `prisma migrate deploy` em cada arranque, e esse comando
**cria** a base se ela faltar. A imagem do PostgreSQL também recria uma base vazia
quando o volume se perde. Sem utilizadores, o registo está aberto e quem se
registar primeiro fica administrador da instância, com acesso ao restauro. Os
dados reais podem continuar intactos noutra base ou num backup (BKP-010, P0).

A decisão **D6** fixa o comportamento: uma instalação nova pode inicializar uma
base vazia; uma que já tinha dados e a perdeu falha de forma segura, não abre o
registo, não substitui dados nem recupera sozinha, e diz como recuperar. Faltava
decidir como distinguir os dois casos (DE-3).

## Decisão

1. **O sinal vive fora da base**, no volume de ficheiros: a marca
   `.home-erp-installation`, escrita no arranque de uma base com utilizadores, no
   registo de um utilizador e no fim de um restauro verificado de uma base com
   utilizadores (num servidor novo, nada mais nos volumes o diria).
2. **Há indício de instalação** com a marca **ou com qualquer outro conteúdo** no
   volume (exceto `lost+found`). O segundo critério cobre uma instalação anterior
   à marca que perca a base antes de a receber.
3. **Antes de qualquer migration**, o arranque consulta a base sem escrever nela.
   Com utilizadores, arranca. Em falta, sem tabelas ou sem utilizadores, arranca
   só **sem** indício; com indício, termina com erro e instruções, sem criar nem
   migrar nada.
4. **Em dúvida, não arranca:** PostgreSQL sem resposta, ou volume ilegível com a
   base sem utilizadores. Com utilizadores não há nada a decidir: arranca e avisa
   que não escreveu a marca.
5. **Em produção, a API recusa o registo** numa base sem utilizadores quando há
   indício, **com ou sem convite**, para o caso de a base ser esvaziada com a API a
   correr. Em desenvolvimento nada muda.
6. **A marca não entra nos backups**, e um restauro não a substitui nem a apaga.
7. **Não há variável para contornar a recusa.** Para começar do zero, usa-se um
   volume de ficheiros novo.

## Alternativas consideradas

### Marca na base de dados

É precisamente o que se perde.

### Marca no volume do serviço de backup

A API monta-o só para leitura, e o serviço escreve lá estado já numa instalação
nova, antes de haver qualquer dado.

### Opção definida na instalação (por exemplo `ALLOW_EMPTY_DATABASE=true`)

Esquecida ligada, devolve o defeito sem sinal nenhum. A D6 pede que o registo não
abra automaticamente.

### Retirar as migrations do arranque (invariante I13 à letra)

Impede a criação da base, mas não o caso da base vazia recriada pelo PostgreSQL
com o esquema aplicado depois à mão, e muda o procedimento de instalação e de
atualização. **Esta decisão não resolve a contradição entre o I13 e o arranque
atual**, que já existia e fica por decidir.

## Consequências

### Positivas

Uma base perdida deixa de parecer uma instalação nova.

### Negativas

- Com o volume do PostgreSQL perdido e o de ficheiros intacto, a API **não
  arranca** até a base ser recuperada pelo anfitrião: migrations aplicadas à mão
  e `recover.sh`. Antes arrancava vazia. O passo manual mantém a verificação de
  compatibilidade do esquema, que sobre uma base sem tabelas não existe.
- Um volume de ficheiros reutilizado por quem quer começar de novo bloqueia o
  arranque.

- **Voltar a uma imagem anterior** retira a proteção: essa versão ignora a marca.

### Riscos aceites

- Se se perderem **os dois** volumes, nada distingue o caso de um servidor novo.
  O mesmo acontece com um **nome de projeto Compose errado**, que muda os dois de
  uma vez: é a forma mais provável deste caso.
- Uma instalação anterior a esta versão, **sem nenhum ficheiro**, que perca a base
  antes do primeiro arranque com a base intacta, continua a parecer nova.
- Uma instalação nova em que se carreguem ficheiros não existe sem utilizadores;
  se outro processo escrever no volume antes do primeiro registo, o arranque
  seguinte é recusado.

## Quando reconsiderar

Se uma recuperação ou instalação legítima for recusada, ou se as migrations
passarem a correr por um *job* separado (I13).
