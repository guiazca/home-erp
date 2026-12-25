import { createServer, type Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createExecRunner, createTempWorkDir } from './exec-runner.ts';
import { YtDlpDownloader } from './download.ts';
import { createRequestHandler } from './server.ts';

export interface AppConfig {
  port: number;
  host: string;
  ytDlpPath: string;
}

export interface StartOptions extends AppConfig {
  publicDir: string;
}

const DOWNLOAD_TIMEOUT_MS = 120_000;

/** Reads the configuration from the environment. Defaults target the container. */
export function configFromEnv(env: NodeJS.ProcessEnv): AppConfig {
  const rawPort = env.PORT ?? '8080';
  if (!/^\d+$/.test(rawPort)) throw new Error('PORT must be an integer between 1 and 65535');
  const port = Number(rawPort);
  if (port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535');

  return {
    port,
    host: env.HOST ?? '0.0.0.0',
    ytDlpPath: env.YT_DLP_PATH ?? 'yt-dlp',
  };
}

/** Starts the HTTP server with the real yt-dlp adapter. Resolves once it is listening. */
export function startServer(options: StartOptions): Promise<Server> {
  const downloader = new YtDlpDownloader({
    run: createExecRunner(options.ytDlpPath),
    createWorkDir: createTempWorkDir,
    timeoutMs: DOWNLOAD_TIMEOUT_MS,
  });
  const server = createServer(createRequestHandler({ downloader, publicDir: options.publicDir }));

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => resolve(server));
  });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = configFromEnv(process.env);
  await startServer({ ...config, publicDir: new URL('./public', import.meta.url).pathname });
  console.log(`instagram-downloader a escutar em ${config.host}:${config.port}`);
}
