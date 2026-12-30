# ADR-0059 — Onde guardar a sessão de lojas para resgate automático

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-12-26 |
| **Gate** | 1 |
| **Aprovador** | Proprietário (aprovou a Alternativa A em 2026-12-26) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

O módulo `game-deals` precisa de uma sessão numa loja (Epic) para resgatar jogos grátis
numa conta real. Hoje não existe nenhum mecanismo para isso: o módulo só lê o catálogo
público da Epic.

Restrições que se aplicam:

- O ADR-0052 diz que credenciais de serviços externos ficam na plataforma, não nas tabelas
  da aplicação. Ainda não existe um cofre de credenciais na plataforma no `main`.
- O proprietário inicia sessão manualmente, incluindo palavra-passe e códigos de
  verificação. O sistema não os recebe nem os guarda em claro.
- Não se guardam palavras-passe, cookies ou tokens em logs, e o histórico só regista
  `accountRef`, nunca a sessão.
- Não se sabe se a Epic oferece uma API de resgate documentada. Qualquer resgate pode
  depender do site, o que precisa de validação antes de automatizar.

O que não se sabe: se a plataforma vai ter um cofre comum para todas as aplicações e
quando; se a sessão expira em horas ou dias; se a Epic aceita sessões reutilizadas.

## Decisão

Alternativa A aceite pelo proprietário em 2026-12-26: cofre de credenciais na plataforma, com acesso restrito por `householdId` e por aplicação. O `game-deals` guarda apenas `accountRef`. Falta decidir a origem da chave de cifra do cofre, que fica para um ADR próprio.

## Alternativas consideradas

### Alternativa A — Cofre de credenciais na plataforma (recomendada)

Criar na plataforma um cofre cifrado, com acesso restrito por `householdId` e por
aplicação. O `game-deals` guarda apenas a referência (`accountRef`) e pede à plataforma
a sessão no momento do resgate.

Recomendada porque cumpre o ADR-0052 e serve as outras aplicações que vão precisar de
credenciais. Custo: é um trabalho de plataforma, maior do que o do módulo.

### Alternativa B — Sessão local fora do repositório

Guardar a sessão num ficheiro cifrado no Mac, fora do repositório, lido pelo processo
local de resgate.

Recusada como solução definitiva: viola o ADR-0052, não serve outras aplicações e
depende da máquina. Pode servir como solução provisória, com data de fim.

### Alternativa C — Guardar na base de dados da aplicação

Recusada: as credenciais ficariam nas tabelas da aplicação, contra o ADR-0052 e contra
os invariantes de segurança.

## Consequências

### Positivas

- O módulo não guarda segredos; o cofre é testável de forma isolada.
- O histórico (`claim_attempts`) só tem `accountRef`, nunca a sessão.

### Negativas

- Depende de um cofre que ainda não existe, ou de um trabalho de plataforma antes de
  o resgate funcionar.
- Sem o cofre, o resgate real fica bloqueado. Os passos prontos neste PR não o tocam.

## Método de login

O método de login da loja fica fora do sistema. Pode ser e-mail e palavra-passe, Google,
Facebook, Xbox, Steam ou outro, e o proprietário escolhe o que usa.

- O sistema não implementa nem automatiza nenhum fluxo de login de terceiros, e não recebe
  palavras-passe de Google, Facebook ou outro provedor.
- Guarda-se apenas a sessão final emitida pela loja, nunca o que o provedor devolve.
- A identidade da conta é o ID da conta na loja (`accountRef`), não o e-mail nem o provedor.
- Quando a sessão expira, o proprietário repete o login pelo método que usa, incluindo o MFA
  dele. O ciclo de resgate trata isso como `session-expired` e pede intervenção.

Não verificado: os fluxos atuais de login da Epic para cada provedor. Confirmar antes de
implementar a captura da sessão.

## Chave de cifra do cofre

Escolhida pelo proprietário em 2026-12-27: a chave de cifra do cofre vem de uma variável
de ambiente no servidor, definida fora do repositório e fora da base de dados.

- Não se digita nada ao arrancar, e a mesma abordagem serve a máquina Proxmox futura.
- A chave nunca é versionada, nem registada em log, nem guardada nas tabelas.
- A escolha não altera a duração da sessão da loja. Essa continua a ser decidida pela loja.
- A 2026-12-30 o cofre passou a usar a chave que a instalação já tem (`MAIL_TOKEN_KEY`), sem criar outra:
  AES-256-GCM, com o agregado, o serviço e a conta autenticados em cada registo. O nome da variável
  mantém-se para não perder as contas já ligadas. A rotação da chave continua por desenhar.

## O que se apurou em 2026-12-30

Pesquisa em páginas públicas, sem conta real:

- Não se encontrou uma API oficial da Epic para uma aplicação resgatar jogos.
- Os projetos que resgatam sozinhos controlam um browser, e a loja pode pedir um captcha. O Home ERP
  não contorna captchas (AGENTS.md).
- Uma extensão no browser do proprietário resgata com a sessão que ele já tem, sem sessão no servidor.
  O proprietário escolheu a 2026-12-30 fazer uma extensão própria: [`apps/game-claimer`](../../apps/game-claimer/README.md).
  Com ela, o resgate não usa o cofre.

## Próximo passo se for aceite

1. Desenhar o cofre de credenciais na plataforma, com testes de isolamento entre
   households.
2. Ligar o adaptador da Epic a esse cofre, através da porta `ClaimPort`.
3. Validar uma sessão real manualmente, com o proprietário a iniciar sessão.
