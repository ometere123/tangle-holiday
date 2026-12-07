import { onShutdown } from '@netlify/server';
import { createTangleServer } from './app.ts';
import { NetlifyDatabaseRepository } from './repository.ts';

// This is the actual Netlify Server primitive. It never uses a file/memory
// persistence fallback in production: an unavailable database returns an error.
const app = createTangleServer({ repository: new NetlifyDatabaseRepository() });
onShutdown(() => app.close());

export default app.server;

