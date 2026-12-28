# @home-erp/module-registry

Fonte única das páginas iniciais que uma pessoa pode escolher (`start-pages.json`).

- A API (`apps/api/src/platform/people/start-pages.ts`) decide com ela o que aceita.
- A interface (`apps/web/src/platform/pages/ProfilePage.tsx`) mostra as mesmas opções.
- Acrescentar uma página é acrescentar uma entrada aqui, uma etiqueta em
  `ProfilePage.tsx` (`START_PAGE_LABELS`) e a rota no menu. Os testes falham se faltar alguma.

Dados puros, sem código: não tem passo de build nem depende de frameworks.
