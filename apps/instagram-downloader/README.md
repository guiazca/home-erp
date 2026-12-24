# Instagram Video Downloader (em desenvolvimento)

Estado real: **base inicial**. Existem a validação de URLs do Instagram e o adaptador de
descarregamento (yt-dlp, atrás de uma interface), ambos com testes. Ainda não há interface,
documentação legal nem Docker. O adaptador não foi testado com conteúdo real do Instagram.
Ver [ADR-0053](../../docs/decisions/ADR-0053-adaptador-de-descarregamento-instagram.md), proposto.

## O que existe

- `src/url.ts`: `parseInstagramUrl` aceita apenas URLs HTTPS de `instagram.com` com
  caminhos de conteúdo público (`/p/`, `/reel/`, `/reels/`, `/tv/`, `/stories/<utilizador>/<id>`).
  Devolve um URL canónico reconstruído a partir das partes validadas. O URL original
  nunca segue para o downloader, por isso query strings, fragmentos e credenciais
  são descartados.
- `src/url.spec.ts`: testes que cobrem entradas inválidas, esquemas, hosts (incluindo
  localhost, endereços internos e domínios que apenas contêm `instagram.com`) e caminhos.

## Executar os testes

```bash
pnpm --filter @home-erp/instagram-downloader test
```

Não tem dependências de runtime nem de desenvolvimento: usa `node --test` com o
suporte nativo a TypeScript do Node 24 (o `engines` do monorepo).

## O que falta

- Investigação técnica e jurídica registada num ADR próprio. Os termos atuais da Meta e do
  Instagram ainda não foram consultados.
- Mecanismo de download, atrás de um adaptador independente.
- Interface mobile-first, histórico local e documentos legais.
- Docker, CI específico e documentação de instalação self-hosted.

## Limites

O descarregamento de conteúdos do Instagram pode violar os termos de utilização da
plataforma e os direitos de autor. Não se implementam mecanismos para contornar DRM,
autenticação, restrições do autor ou marcas de água. Qualquer mecanismo de download
exige decisão explícita do proprietário antes de ser usado ou distribuído.

## Docker

A imagem instala o yt-dlp numa versão fixa (`YT_DLP_VERSION` no `Dockerfile`) e o ffmpeg,
sem alterar o `package.json`.

```bash
docker build -t home-erp/instagram-downloader:dev apps/instagram-downloader
docker run --rm home-erp/instagram-downloader:dev
```

Esta imagem ainda não expõe um serviço HTTP: o comando por defeito só corre os testes.
