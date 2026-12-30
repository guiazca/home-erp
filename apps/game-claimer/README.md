# Extensão de jogos grátis

Resgata os jogos grátis da Epic com a sessão que a pessoa já tem no browser e marca-os em `/jogos-gratis` do Home ERP. Para Chrome, Edge e outros browsers da mesma base (versão 120 ou posterior), no computador.

**Estado:** testada num Chromium com uma loja simulada e com a API do Home ERP. **Nunca resgatou um jogo na loja verdadeira.** Só a Epic. Não está publicada em nenhuma loja de extensões.

## Instalar

1. `pnpm install` e `pnpm --filter @home-erp/game-claimer build`, que cria `apps/game-claimer/dist`.
2. Em `chrome://extensions`, ligar o **Modo de programador** e escolher **Carregar expandida**, com essa pasta.
3. Entrar em [store.epicgames.com](https://store.epicgames.com) com «Manter sessão iniciada».
4. No ícone da extensão, ligar «Resgatar sozinha» e, se quiser, indicar o endereço do Home ERP e carregar em «Ligar». O browser pede acesso só a esse endereço. É preciso ter sessão no Home ERP nesse browser e a aplicação «Jogos grátis» ativa.

## Como funciona

- Lê de hora a hora a lista pública da Epic, enquanto o browser estiver aberto. Só abre a loja quando há um jogo por resgatar, um de cada vez.
- Abre a página do jogo num separador em segundo plano, carrega em «Get» e depois em «Add to library», e fecha o separador.
- **Nunca paga.** Só carrega no botão que a loja escreve quando o total é zero. Um botão de pagamento ou um total diferente de zero no ecrã de compra param o resgate.
- **Não contorna captchas**, verificações de idade nem da Cloudflare: põe o separador à frente, avisa e espera dez minutos.
- Um jogo que falhou volta a ser tentado passadas 12 horas, ou 3 no último dia.
- Marca o jogo no Home ERP a partir de uma página do próprio Home ERP, com a sessão que lá existe. Não guarda palavras-passe nem tokens. O que sabe fica no `storage` do browser.
- **Só se o servidor estiver acessível.** Fora de casa e sem VPN, deixar o endereço vazio: noutra rede, o mesmo endereço pode ser de outro aparelho, que receberia o cookie da sessão. Os jogos resgatados ficam por marcar até 30 dias depois de a oferta acabar e são enviados quando o endereço voltar.

## Quando a loja mudar

Os textos da loja estão em `src/labels.ts`, o que se lê da página do jogo em `src/page.ts` e do ecrã de compra em `src/checkout.ts`.

`pnpm --filter @home-erp/game-claimer test` corre os testes unitários. `pnpm --filter @home-erp/game-claimer e2e` corre a extensão num browser contra uma loja simulada; precisa do Playwright e do `openssl`, e não corre no CI.

## Origem

Código próprio. O funcionamento da loja (seletores, textos e a regra do botão «Add to library») foi aprendido com a [Free Game Claimer](https://github.com/spin311/epic-free-games-claim), de Svit Spindler, com licença GPL-3.0.
