# Princípios de Arquitetura

**Estado:** normativo

Estes princípios orientam decisões de desenho. São subordinados à
[Constituição](01-project-constitution.md).

---

## 1. Monólito modular, não microserviços

Um único processo aplicacional, com fronteiras de domínio explícitas no código.

**Porquê.** O projeto não tem equipas independentes, perfis de escala distintos,
necessidade de deploy separado, tráfego elevado nem fronteiras operacionais
maduras. Microserviços trariam imediatamente autenticação entre serviços,
consistência distribuída, observabilidade distribuída, múltiplos pipelines,
versionamento de contratos e uma superfície de backup e de segurança muito maior —
tudo isso a ser mantido por uma pessoa.

**Quando reconsiderar.** A extração de um módulo exige evidência objetiva de pelo
menos uma destas condições:

- perfil de escala substancialmente diferente do resto do sistema;
- dependências técnicas incompatíveis com o processo principal;
- necessidade real de isolamento operacional;
- ciclo de deploy genuinamente independente;
- falhas nesse módulo a comprometerem sistematicamente os restantes.

Conveniência organizacional, elegância percebida ou moda não são evidência.

## 2. Camadas dentro de cada módulo

Cada módulo segue quatro camadas, proporcionalmente à sua complexidade. Um módulo
simples não precisa de quatro pastas; precisa de respeitar as dependências.

| Camada | Contém | Depende de |
| --- | --- | --- |
| **Interface** | Controllers, DTOs, guards, serialização | Application |
| **Application** | Casos de uso, orquestração, fronteiras transacionais | Domain |
| **Domain** | Entidades, value objects, regras, eventos de domínio | Nada |
| **Infrastructure** | Prisma, PostgreSQL, storage, email, integrações | Domain (implementa portas) |

Regras derivadas:

- Controllers não contêm regras de negócio.
- O domínio não importa tipos do Prisma nem conhece HTTP.
- A infraestrutura implementa portas definidas pelo domínio, e não o inverso.
- Modelos Prisma não são expostos como contratos públicos da API.

## 3. O contrato da API é a fronteira, não os tipos partilhados

O backend publica OpenAPI. O frontend consome um cliente **gerado** a partir desse
OpenAPI.

Não se partilham classes, DTOs internos ou entidades entre backend e frontend por
importação direta. Fazê-lo transformaria uma refatoração interna do backend numa
alteração de compilação do frontend, e apagaria a fronteira que a API existe para
definir.

## 4. Explícito acima de mágico

Preferir configuração e chamadas explícitas a convenções implícitas, geração
automática de comportamento em runtime e metaprogramação.

Aplicado ao NestJS: usar decorators para o que eles servem — injeção,
encaminhamento, validação — e resistir a construir abstrações próprias em cima
deles.

## 5. Uma linguagem principal

TypeScript no frontend e no backend. Reduz mudança de contexto, duplicação de
modelos e número de ecossistemas a manter atualizados.

Outra linguagem só entra num componente isolado, com fronteira de processo clara e
com justificação no PR ou na documentação técnica que demonstre necessidade — por exemplo, processamento documental ou
IA que não tenha equivalente razoável em TypeScript.

## 6. PostgreSQL até doer

PostgreSQL é a base de dados, a fila de tarefas iniciais (via outbox), o mecanismo
de bloqueio e o motor de consultas analíticas iniciais.

Redis, brokers e motores de pesquisa entram quando houver um problema medido que o
PostgreSQL não resolva — não antes.

## 7. Testes como evidência, não como ritual

A pirâmide de testes existe para produzir evidência de que o comportamento está
correto, não para atingir uma percentagem de cobertura.

Prioridade absoluta: testes negativos de isolamento entre households, cálculos
monetários, deduplicação de importações e fluxos de autenticação. Um bug crítico
produz um teste de regressão antes da correção.

## 8. Observabilidade desde o primeiro dia

Logs estruturados em JSON, para stdout. Correlation ID propagado. Health checks
separados entre liveness e readiness.

O que nunca entra em log está definido em
[03-security-invariants.md](03-security-invariants.md).

## 9. Custo de remoção antes de custo de adoção

Antes de adotar uma dependência estrutural, a pergunta é "quanto custa tirar isto
daqui em dois anos", não "quão rápido isto me põe a andar hoje".

Dependências podem entrar por decisão técnica dentro da tarefa. As de lock-in alto exigem uma justificação proporcional ao impacto no PR; um ADR é opcional.

## 10. Frontend sem estado de negócio duplicado

Dados do servidor vivem na camada de cache de queries. Estado local vive no
componente ou num contexto pequeno e focado.

Não existe store global que espelhe o modelo de domínio do backend. Essa
duplicação é uma fonte permanente de divergência e de bugs de sincronização.
