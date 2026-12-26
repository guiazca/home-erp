# Instagram Video Downloader (em desenvolvimento)

Estado real: **base inicial**. Existem a validação de URLs do Instagram e o adaptador de
descarregamento (yt-dlp, atrás de uma interface), ambos com testes, um servidor com uma página
simples e uma imagem Docker. Não há documentação legal. O adaptador não foi testado com conteúdo
real do Instagram.

**O descarregamento vem desativado.** O
[ADR-0053](../../docs/decisions/ADR-0053-adaptador-de-descarregamento-instagram.md) está proposto e
não foi aceite pelo proprietário. Até lá, `/api/resolve` e `/api/download` respondem 503
(`disabled`) e a página diz que está desativado. Só `INSTAGRAM_DOWNLOADER_ENABLED=true` o liga,
para experiências locais; não é distribuível.

## O que existe

- `src/server.ts` e `src/main.ts`: servidor HTTP (`/api/resolve`, `/api/download` e a interface
  estática de `src/public/`). Escuta em `127.0.0.1` por defeito; a imagem usa `0.0.0.0`.
- `src/download.ts` e `src/exec-runner.ts`: adaptador yt-dlp, com timeout e pasta temporária
  por pedido.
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
- Decisão do proprietário sobre o ADR-0053.
- Interface mobile-first, histórico local e documentos legais.
- CI específico e documentação de instalação self-hosted.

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
docker run --rm -p 127.0.0.1:18088:8080 home-erp/instagram-downloader:dev
```

Em `http://127.0.0.1:18088` a página abre com o descarregamento desativado (ver o início deste documento);
para uma experiência local, acrescentar `-e INSTAGRAM_DOWNLOADER_ENABLED=true`. O contentor arranca o
servidor na porta 8080 e liga-se a `0.0.0.0` dentro da imagem; o `-p` limita o acesso
à própria máquina.

Os testes correm com:

```bash
docker run --rm --entrypoint node home-erp/instagram-downloader:dev \
  --test src/url.spec.ts src/download.spec.ts src/server.spec.ts
```

Ficheiros temporários: cada download vai para uma pasta `ihd-*` no `tmp` do contentor e
é apagada quando a resposta fecha.
