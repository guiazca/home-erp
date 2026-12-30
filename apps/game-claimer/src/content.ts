import { claimGame } from './claim';
import type { PageMessage, ReadyAnswer } from './messages';

const send = (message: PageMessage): Promise<unknown> => chrome.runtime.sendMessage(message).catch(() => undefined);
const MARK = '⚠ ';

/** Runs in every store page, but only acts in the tab the background opened for a claim. */
async function main(): Promise<void> {
  const answer = (await send({ type: 'ready' })) as ReadyAnswer | undefined;
  if (!answer?.claim) return;

  const outcome = await claimGame({
    page: document,
    now: Date.now,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    askPerson: () => {
      document.title = MARK + document.title;
      void send({ type: 'ask-person' });
    },
    personDone: () => {
      document.title = document.title.replace(MARK, '');
      void send({ type: 'person-done' });
    },
    showTab: () => void send({ type: 'show-tab' }),
  }).catch(() => 'failed' as const);
  await send({ type: 'result', outcome });
}

void main();
