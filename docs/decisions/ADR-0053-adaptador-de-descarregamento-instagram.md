# ADR-0053: Adaptador de descarregamento do Instagram (yt-dlp, atrás de interface)

**Estado:** proposto. Não aceite pelo proprietário.

**Data:** 24/12/2026

## Contexto

A aplicação `apps/instagram-downloader` precisa de obter o ficheiro de vídeo ou imagem
de um URL público do Instagram. A validação do URL já existe (`parseInstagramUrl`). Falta
o mecanismo que descarrega o conteúdo.

## Alternativas avaliadas

| Alternativa                                                     | Observação                                                                                                                                                                                                               | Estado                      |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| **yt-dlp** (ferramenta de linha de comandos; licença a confirmar antes de distribuição) | Tem extrator para o Instagram. Mantido ativamente em 2026, com correções recentes. Frágil: depende de cookies de sessão e de atualizações frequentes, e em algumas instalações precisa de `curl_cffi` para impersonação. | Escolhida para o adaptador. |
| API oficial da Meta (Instagram Graph API)                       | Serve contas profissionais e os próprios conteúdos com autorização do titular. Não permite descarregar conteúdos públicos de terceiros.                                                                                  | Não serve o caso de uso.    |
| Bibliotecas Node específicas do Instagram                       | Não investigadas em profundidade nesta fase. Tendem a depender de engenharia reversa de endpoints privados.                                                                                                              | Não avaliadas.              |
| Serviços de terceiros                                           | Enviariam o URL e possivelmente cookies a outro operador. Contra o princípio de processamento local.                                                                                                                     | Excluída.                   |

## Investigação das aplicações de referência

Apenas informação pública das lojas de aplicações e de páginas de terceiros. Não se
copiou código, identidade visual nem textos legais.

- **InMark:** a listagem na App Store descreve-a como ferramenta para guardar publicações
  e vídeos do Instagram. Um site de terceiros descreve o fluxo: colar o link, a aplicação
  obtém o conteúdo e guarda-o na biblioteca de fotos. Os termos em `in-mark.vercel.app` não
  foram lidos nesta sessão.
- **InSave, InDown, InstGet, Repost:** não analisadas nesta sessão.

## Questão jurídica (não resolvida)

- Os termos de utilização do Instagram não foram confirmados nesta sessão. Fontes
  secundárias indicam que descarregar conteúdos de terceiros sem autorização é proibido, e
  que o acesso automatizado é restringido. Não confirmámos o texto atual.
- Os direitos de autor sobre conteúdos de terceiros aplicam-se mesmo a descarregamentos
  para uso pessoal (Código do Direito de Autor, arts. 217.º a 221.º, a verificar).
- **Esta ADR não afirma que o mecanismo é legal.** A decisão sobre o uso e a distribuição
  pública é do proprietário. O código está isolado num adaptador para permitir substituição.

## Decisão proposta

1. Um tipo `MediaDownloader` com um único método, `download(canonicalUrl)`. O restante
   código depende apenas dele.
2. Implementação `YtDlpDownloader`, que chama o binário configurado com um array de
   argumentos (sem shell), `--no-playlist`, `--no-exec`, `--no-config-locations`, limite de
   tamanho e tempo máximo.
3. Só URLs reconstruídos pelo validador chegam à ferramenta. Os caminhos devolvidos são
   aceites apenas dentro do diretório de trabalho criado para o pedido.
4. Erros devolvidos como códigos (`invalid-url`, `timeout`, `extractor-failed`,
   `unavailable`), sem detalhes internos.
5. Nenhum cookie nem credencial é lido ou guardado nesta versão.

## Consequências

- Não há dependência de runtime no `package.json`. O binário yt-dlp tem de ser instalado
  pelo proprietário, o que exige aprovação própria (AGENTS.md).
- Os testes usam um executor falso. Nenhum teste contacta o Instagram.
- A verificação com um URL real ainda não foi feita. Fica para depois da instalação
  aprovada da ferramenta.
