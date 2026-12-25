# Percursos de browser

Sem dependências: usam um Chrome ou Chromium instalado (`CHROME_PATH` para outro
local), em modo headless, com um perfil temporário. Nunca o perfil do utilizador.

Exigem a aplicação a correr **sobre uma base descartável e vazia** (o primeiro
registo é o administrador da instância, necessário para os convites). Só aceitam
endereços locais.

A base de testes é **dedicada** e tem o nome `home_erp_e2e`. Nunca é a base de
desenvolvimento: o reset e os percursos apagam e escrevem nela. As guardas
(`apps/web/e2e/screens/database-guard.ts` e `scripts/e2e/run.mjs`) recusam bases
que não terminem em `_e2e` ou `_dev`, ligações fora de `localhost`/`127.0.0.1`,
e execuções sem a confirmação abaixo.

```bash
# 1. criar a base dedicada (só uma vez) no PostgreSQL local de desenvolvimento
docker compose up -d postgres
docker exec home-erp-postgres psql -U homeerp -d postgres -c 'create database home_erp_e2e'
export DATABASE_URL='postgresql://homeerp:<palavra-passe local>@127.0.0.1:5434/home_erp_e2e?schema=public'
pnpm --filter @home-erp/api db:deploy
# 2. aplicação (noutro terminal, com o mesmo DATABASE_URL)
pnpm dev
# 3. percursos: a confirmação diz que esta base pode ser escrita
export HOME_ERP_CONFIRM_DISPOSABLE_DB=1
pnpm test:e2e                       # E2E_ARTIFACTS=<pasta> guarda capturas
```

Sem `HOME_ERP_CONFIRM_DISPOSABLE_DB=1`, o script recusa a execução antes de
tocar em qualquer coisa.

## O que verificam

- Percursos: cartões alimentação, contratos (39,90 / 49,90), calendário,
  reembolsos (repartir e desfazer), família, perfil e convite num segundo browser.
- Teclado: ordem de tabulação, foco visível, menu em telemóvel, foco preso no
  diálogo e `Escape`.
- Em todas as páginas, a 1280 e 390 px, tema claro e escuro: exceções, respostas
  de erro, scroll horizontal, nomes de campos e botões, um `h1`, ids repetidos e
  **contraste do texto realmente desenhado** (WCAG 1.4.3).

Não substituem uma avaliação com leitor de ecrã, nem testam outros browsers.
Não correm em CI.
