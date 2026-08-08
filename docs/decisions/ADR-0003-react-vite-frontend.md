# ADR-0003 — React, TypeScript e Vite no frontend

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

React é requisito fixo do proprietário. Restava decidir a ferramenta de build e o
modelo de renderização.

A aplicação é privada, atrás de autenticação, sem qualquer requisito de SEO, sem
tráfego anónimo e sem necessidade de primeira pintura otimizada para visitantes.

## Decisão

**React + TypeScript + Vite**, como aplicação de página única, sem SSR.

## Alternativas consideradas

### Next.js

Recusado. Traria renderização no servidor, um segundo runtime de servidor a manter
ao lado do NestJS, e um modelo de routing e de fetching mais complexo — para
resolver problemas (SEO, primeira pintura para anónimos, streaming) que este
produto não tem.

Acrescentaria também ambiguidade sobre onde vive a lógica: parte no servidor
Next, parte no NestJS. Num projeto de um só mantenedor, essa ambiguidade custa mais
do que a funcionalidade compra.

### Create React App ou Webpack manual

Recusado por obsolescência e por tempo de arranque em desenvolvimento.

## Consequências

### Positivas

- Uma única fronteira de servidor: o NestJS.
- Arranque e recarregamento rápidos em desenvolvimento.
- Build estático simples de servir e de containerizar.
- Integração natural com Vitest.

### Negativas

- Sem SSR, o primeiro carregamento traz o bundle completo. Aceitável numa aplicação
  autenticada de uso diário.
- Divisão de código passa a ser responsabilidade explícita quando a aplicação
  crescer.

### Riscos aceites

Se um dia houver necessidade de partes públicas indexáveis, será preciso um
servidor de renderização. Considera-se improvável — o produto é privado por
definição.

## Quando reconsiderar

- Se surgir requisito real de conteúdo público indexável.
- Se o tamanho do bundle inicial se tornar um problema medido em condições reais de
  utilização, e a divisão de código não for suficiente.
