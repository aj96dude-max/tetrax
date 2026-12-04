import { buildApp } from './app.js';
import { attachMultiplayerServer } from './ws/multiplayerServer.js';

async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? 4000);
  const corsOrigin = process.env.CORS_ORIGIN ?? true;

  const { app, store } = await buildApp({
    corsOrigin: typeof corsOrigin === 'string' ? corsOrigin : undefined,
  });

  attachMultiplayerServer(app, store, corsOrigin);

  await app.listen({ port, host: '0.0.0.0' });
  console.log(`[tetrax-server] listening on http://0.0.0.0:${port}`);

  const shutdown = async (): Promise<void> => {
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void main();
