const form = document.getElementById('resolve-form');
const input = document.getElementById('url');
const preview = document.getElementById('preview');
const kindLine = document.getElementById('preview-kind');
const link = document.getElementById('preview-link');
const downloadButton = document.getElementById('download');
const status = document.getElementById('status');

const MESSAGES = {
  'invalid-url': 'Este texto não é um link válido.',
  'unsupported-scheme': 'O link tem de começar por https://.',
  'unsupported-host': 'Só são aceites links de instagram.com.',
  'unsupported-path': 'Este link não aponta para uma publicação, reel, vídeo ou story.',
  'too-long': 'O link é demasiado longo.',
  empty: 'Introduza um link.',
  timeout: 'O descarregamento demorou demasiado. Tente novamente.',
  'extractor-failed': 'Não foi possível obter este conteúdo. Pode ser privado, removido ou exigir sessão iniciada.',
  disabled: 'O descarregamento está desativado nesta instalação.',
  unavailable: 'O serviço de descarregamento não está disponível neste momento.',
  'too-large': 'Pedido demasiado grande.',
  'invalid-json': 'Pedido inválido.',
  'missing-url': 'Pedido inválido.',
};

const KIND_LABELS = { post: 'Publicação', reel: 'Reel', video: 'Vídeo', story: 'Story' };

let current = null;

function describeError(code) {
  // Own keys only: a code such as 'constructor' must not return an inherited function (senior review L5-07).
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : 'Ocorreu um erro. Tente novamente.';
}

// Says it before anyone pastes a link. If the question fails, the form still answers for itself.
fetch('/api/status')
  .then((response) => response.json())
  .then((body) => {
    if (body.downloadsEnabled !== false) return;
    for (const control of form.elements) control.disabled = true;
    status.textContent = describeError('disabled');
  })
  .catch(() => undefined);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.textContent = 'A verificar o link…';
  preview.hidden = true;
  current = null;
  try {
    const response = await fetch('/api/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: input.value }),
    });
    const body = await response.json();
    if (!response.ok) {
      status.textContent = describeError(body.error);
      return;
    }
    current = body;
    kindLine.textContent = Object.hasOwn(KIND_LABELS, body.kind) ? KIND_LABELS[body.kind] : 'Conteúdo';
    link.href = body.canonicalUrl;
    link.textContent = body.canonicalUrl;
    preview.hidden = false;
    status.textContent = 'Link válido. Pode descarregar o conteúdo.';
  } catch {
    status.textContent = describeError('unavailable');
  }
});

downloadButton.addEventListener('click', async () => {
  if (!current) return;
  downloadButton.disabled = true;
  status.textContent = 'A descarregar… isto pode demorar alguns minutos.';
  // Longer than the server's own yt-dlp limit (120 s), so a stalled connection is released here (senior review L5-08).
  const controller = new AbortController();
  const limit = setTimeout(() => controller.abort(), 300_000);
  try {
    const response = await fetch('/api/download', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: current.canonicalUrl }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      status.textContent = describeError(body.error);
      return;
    }
    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match ? match[1] : 'download.mp4';
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    status.textContent = 'Descarregamento concluído.';
  } catch {
    status.textContent = describeError(controller.signal.aborted ? 'timeout' : 'unavailable');
  } finally {
    clearTimeout(limit);
    downloadButton.disabled = false;
  }
});
