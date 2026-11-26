# Percursos de browser

Sem dependências: usam um Chrome ou Chromium instalado (`CHROME_PATH` para outro
local), em modo headless, com um perfil temporário. Nunca o perfil do utilizador.

Exigem a aplicação a correr **sobre uma base descartável e vazia** (o primeiro
registo é o administrador da instância, necessário para os convites). Só aceitam
endereços locais.

```bash
# 1. base descartável no PostgreSQL de desenvolvimento
docker compose up -d postgres
docker exec home-erp-postgres psql -U homeerp -d postgres -c 'create database homeerp_e2e'
export DATABASE_URL='postgresql://homeerp:<palavra-passe local>@127.0.0.1:5434/homeerp_e2e?schema=public'
pnpm --filter @home-erp/api db:deploy
# 2. aplicação (noutro terminal, com o mesmo DATABASE_URL)
pnpm dev
# 3. percursos
pnpm test:e2e                       # E2E_ARTIFACTS=<pasta> guarda capturas
```

## O que verificam

- Percursos: cartões alimentação, contratos (39,90 / 49,90), calendário,
  reembolsos (repartir e desfazer), família, perfil e convite num segundo browser.
- Teclado: ordem de tabulação, foco visível, menu em telemóvel, foco preso no
  diálogo e `Escape`.
- Em todas as páginas, a 1280 e 390 px, tema claro e escuro: exceções, respostas
  de erro, scroll horizontal, nomes de campos e botões, um `h1`, ids repetidos e
  **contraste do texto realmente desenhado** (WCAG 1.4.3).

Não substituem uma avaliação com leitor de ecrã, nem testam outros browsers.
Não correm em CI (não há CI em pull requests).
