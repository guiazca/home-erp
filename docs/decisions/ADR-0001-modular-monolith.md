# ADR-0001 — Monólito modular em vez de microserviços

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

O Home ERP terá muitos domínios: finanças, documentos, agenda, saúde, fitness,
património, notificações, integrações e IA. A quantidade de domínios sugere, à
primeira vista, separação em serviços.

Porém o projeto não tem, nesta fase: equipas independentes, requisitos distintos de
escala, necessidade de deploy separado, tráfego elevado, fronteiras operacionais
maduras nem necessidade de tolerância a falhas distribuídas. Tem **um mantenedor**.

## Decisão

O sistema é um **monólito modular**: um único processo aplicacional, com fronteiras
de domínio explícitas e verificadas no código.

## Alternativas consideradas

### Microserviços desde o início

Recusada. Introduziria imediatamente autenticação entre serviços, consistência
distribuída, observabilidade distribuída, múltiplos pipelines de build e deploy,
versionamento de contratos entre serviços, backup e restore coordenados entre
várias bases de dados, e uma superfície de segurança substancialmente maior.

Nenhum desses custos compra algo que o projeto precise hoje. Todos teriam de ser
mantidos por uma pessoa.

### Monólito sem fronteiras internas

Recusada. É mais rápido a curto prazo e transforma-se em massa indistinta em
poucos meses. Com dez domínios previstos, a ausência de fronteiras garantiria
acoplamento irreversível — e tornaria impossível a extração futura de um módulo,
que esta decisão quer manter como opção aberta.

## Consequências

### Positivas

- Uma base de código, um pipeline, uma base de dados, um backup.
- Transações locais reais em vez de sagas.
- Refatoração de fronteiras é barata enquanto o desenho ainda está a aprender.
- Depuração num único processo.

### Negativas

- As fronteiras dependem de disciplina e de ferramentas, não de rede.
- Um bug de recursos pode afetar todos os módulos.
- Deploy é sempre total; não há release parcial de um módulo.
- O processo cresce em memória à medida que os módulos entram.

### Riscos aceites

O risco principal é a erosão silenciosa das fronteiras. Mitigação: lint
arquitetural a partir do Gate 1, que falha o build perante uma importação proibida
entre módulos. Uma regra que dependa apenas de disciplina humana acabará violada.

## Quando reconsiderar

A extração de um módulo exige evidência objetiva de pelo menos uma condição:

- perfil de escala substancialmente diferente do resto do sistema;
- dependências técnicas incompatíveis com o processo principal;
- necessidade real de isolamento operacional;
- ciclo de deploy genuinamente independente;
- falhas nesse módulo a comprometerem sistematicamente os restantes.

Elegância percebida, moda ou conveniência organizacional não são evidência.
