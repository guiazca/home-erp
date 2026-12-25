# Imagem do adaptador de descarregamento. O yt-dlp fica instalado na imagem, numa
# versão fixa, fora do package.json do projeto.
FROM node:24-bookworm-slim

# ffmpeg permite juntar vídeo e áudio separados na qualidade original.
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Versão fixa do yt-dlp: atualizar é uma mudança explícita, revista na PR.
ARG YT_DLP_VERSION=2026.08.19
RUN python3 -m venv /opt/yt-dlp \
    && /opt/yt-dlp/bin/pip install --no-cache-dir "yt-dlp==${YT_DLP_VERSION}" \
    && /opt/yt-dlp/bin/yt-dlp --version

ENV YT_DLP_PATH=/opt/yt-dlp/bin/yt-dlp \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080

WORKDIR /app
COPY --chown=node:node . .

# Não correr como root.
USER node

EXPOSE 8080

# Por defeito sobe o servidor. Os testes correm com:
#   docker run --rm --entrypoint node <imagem> --test src/*.spec.ts
CMD ["node", "src/main.ts"]
