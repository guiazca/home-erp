import { originOf } from './erp';
import type { PopupMessage } from './messages';
import type { GameRecord, Outcome } from './plan';
import { readState, writeState, type ErpResult, type State } from './state';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const send = (message: PopupMessage) => chrome.runtime.sendMessage(message);
const when = (at: number) => new Intl.DateTimeFormat('pt-PT', { dateStyle: 'short', timeStyle: 'short' }).format(at);

const OUTCOMES: Record<Outcome, string> = {
  claimed: 'Resgatado',
  owned: 'Já estava na biblioteca',
  unavailable: 'Não disponível na sua região',
  'needs-you': 'Ficou à espera de uma verificação sua. Abra o jogo para o resgatar',
  'signed-out': 'Falta entrar na Epic neste browser',
  'not-free': 'A loja pediu dinheiro, por isso nada foi feito',
  failed: 'Não foi possível resgatar. Volta a tentar sozinha',
};
const ERP: Record<ErpResult, string> = {
  ok: 'Ligado.',
  'signed-out': 'Entre no Home ERP neste browser para os jogos serem marcados.',
  'app-off': 'Os «Jogos grátis» estão desligados no Home ERP, ou a sua conta é só de leitura.',
  'no-permission': 'Falta dar acesso a este endereço. Carregue em «Ligar».',
  unreachable: 'O Home ERP não respondeu. Volta a tentar sozinha.',
};

function describe(game: GameRecord, state: State): string {
  if (state.active?.key === game.key) return 'A resgatar agora';
  if (game.outcome === null) return `Por resgatar, até ${when(game.endsAt)}`;
  return `${OUTCOMES[game.outcome]}${game.inErp ? ', marcado no Home ERP' : ''}.`;
}

function render(state: State): void {
  byId<HTMLInputElement>('enabled').checked = state.enabled;
  byId('status').textContent = state.checkFailed
    ? 'Não foi possível ler a loja. Volta a tentar dentro de uma hora.'
    : state.checkedAt === null
      ? 'A loja ainda não foi lida.'
      : `Loja lida em ${when(state.checkedAt)}.`;
  byId('games').replaceChildren(
    ...state.games
      .filter((game) => game.endsAt > Date.now())
      .map((game) => {
        const link = Object.assign(document.createElement('a'), {
          href: game.url,
          target: '_blank',
          rel: 'noreferrer',
          textContent: game.title,
        });
        const note = Object.assign(document.createElement('span'), { textContent: describe(game, state) });
        const item = document.createElement('li');
        item.append(link, note);
        return item;
      }),
  );
  const origin = byId<HTMLInputElement>('origin');
  if (document.activeElement !== origin) origin.value = state.erpOrigin ?? '';
  byId('erp-status').textContent = !state.erpOrigin
    ? 'Opcional: marca no Home ERP o que foi resgatado.'
    : state.erp
      ? ERP[state.erp.result]
      : 'Ligado. Falta o primeiro jogo para confirmar.';
}

const refresh = async () => render(await readState());

byId('enabled').addEventListener(
  'change',
  (event) =>
    void writeState({ enabled: (event.target as HTMLInputElement).checked }).then(
      () => (event.target as HTMLInputElement).checked && send({ type: 'check-now' }),
    ),
);
byId('check').addEventListener('click', () => void send({ type: 'check-now' }));
byId('erp').addEventListener('submit', (event) => {
  event.preventDefault();
  const address = byId<HTMLInputElement>('origin').value;
  if (address.trim() === '') return void writeState({ erpOrigin: null, erp: null });
  const origin = originOf(address);
  if (!origin) {
    byId('erp-status').textContent = 'Escreva o endereço completo, começado por http:// ou https://.';
    return;
  }
  // First, while the click still counts: the browser only shows its question then, and it can close this window.
  const asked = chrome.permissions.request({ origins: [`${origin}/*`] });
  void writeState({ erpOrigin: origin, erp: null })
    .then(() => asked)
    .then((granted) => (granted ? send({ type: 'sync-erp' }) : writeState({ erp: { at: Date.now(), result: 'no-permission' } })));
});
chrome.storage.onChanged.addListener(() => void refresh());
void refresh();
