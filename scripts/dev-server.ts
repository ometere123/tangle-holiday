import { resolve } from 'node:path';
import { createTangleServer } from '../netlify/server/app.ts';
import { LocalRepository } from '../netlify/server/repository.ts';

if (process.env.NETLIFY === 'true' || process.env.CONTEXT === 'production') {
  throw new Error('The local-file development server cannot run in Netlify production. Use netlify/server/index.ts.');
}

const port = Number(process.env.TANGLE_PORT ?? 8787);
const dataFile = resolve(process.env.TANGLE_LOCAL_DATA ?? '.tangle-local/rooms.json');
const app = createTangleServer({
  repository: new LocalRepository(dataFile),
  staticDirectory: resolve('dist'),
});
app.server.listen(port, '0.0.0.0', () => {
  console.log(`Tangle local development: http://localhost:${port}`);
  console.log('Persistence: explicit local-file adapter. Netlify deployment uses Postgres.');
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { void app.close().then(() => process.exit(0)); });
}
