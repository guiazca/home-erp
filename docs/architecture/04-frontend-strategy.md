# Estratégia do Frontend

**Estado:** aprovado no Gate 0
**Implementação:** a partir do Gate 1

---

## Stack

| Tecnologia | Finalidade | Alternativa considerada | Justificação | Lock-in |
| --- | --- | --- | --- | --- |
| React | Interface | Vue | Requisito fixo do proprietário | Médio |
| TypeScript | Segurança de tipos | JavaScript | Reduz erros e alinha com o backend | Baixo |
| Vite | Build e desenvolvimento | Next.js | Não há necessidade inicial de SSR | Baixo |
| React Router | Routing | TanStack Router | Maturidade e simplicidade | Baixo |
| TanStack Query | Fetching e cache | SWR, RTK Query | Cache de servidor sem store global | Médio |
| React Hook Form | Formulários | Formik | Desempenho em formulários extensos | Médio |
| Zod | Validação no cliente | Valibot | Schemas explícitos, integração simples | Médio |
| MUI Core | Design system | Radix, shadcn | Acelera interface acessível e responsiva para uma pessoa | Médio/alto |
| `openapi-typescript` | Tipos da API | Orval | Geração simples, sem esconder o transporte | Baixo |
| `Intl` | Moedas e números | Bibliotecas de UI financeira | Nativo, menos dependências | Baixo |
| `date-fns` | Datas | Luxon | Funções explícitas, importação modular | Baixo |
| i18next | Internacionalização | Solução própria | Evita strings dispersas, prepara múltiplos idiomas | Médio |
| Vitest | Testes unitários | Jest | Integração natural com Vite | Baixo |
| Testing Library | Testes de componentes | Enzyme | Testa comportamento observável | Baixo |
| Playwright | End-to-end | Cypress | Multi-browser, fluxos completos | Médio |
| axe-core | Acessibilidade | Revisão manual | Automatiza regressões básicas | Baixo |

**Nota sobre o MUI.** Adotado apenas na versão gratuita. Nenhum componente pago é
requisito de funcionalidade. É a dependência com maior lock-in da lista, aceite
conscientemente porque uma pessoa não constrói um design system acessível de raiz
em paralelo com o backend.

**Nota sobre i18next.** Adotado no Gate 1, mesmo com um único idioma inicial. O
custo de o adicionar no início é baixo; o custo de extrair strings espalhadas por
toda a aplicação mais tarde é alto.

## Regras de estado

**Dados do servidor vivem no TanStack Query.** Estado local vive no componente ou
num contexto pequeno e focado.

Não existe store global que espelhe o modelo de domínio do backend. Essa duplicação
é uma fonte permanente de divergência: dois modelos do mesmo facto que se desviam
silenciosamente.

## Regras de fronteira

- **Nenhuma regra de negócio no frontend.** Cálculos que determinem valores
  persistidos acontecem no servidor.
- A validação no cliente é conveniência de interface e nunca a única barreira.
- Esconder um botão não é um controlo de autorização.
- O cliente da API é **gerado** a partir do OpenAPI; não se escrevem tipos de
  resposta à mão.

## Dinheiro na interface

- Formatação com `Intl.NumberFormat`, com a moeda sempre explícita.
- Valores monetários nunca passam por `number` em cálculo — apenas em formatação
  final para apresentação.
- Nenhum valor apresentado sem indicação da moeda.

## Acessibilidade e responsividade

- Interface responsiva é requisito do MVP.
- `axe-core` em CI está previsto desde o Gate 0, mas **não existe** (estado a
  27/11/2026): não é dependência do projeto e nenhum workflow o corre.
- Componentes testados por comportamento observável, não por detalhe de
  implementação.

## Fora do escopo inicial

Aplicação móvel nativa, SSR, modo offline e sincronização em tempo real. Todos podem entrar depois do MVP, mediante necessidade demonstrada.

A web é instalável no telemóvel desde 30/12/2026, só com manifesto e ícones, sem
_service worker_ ([como instalar](../operations/06-instalacao-producao.md#instalar-no-telemóvel)).
