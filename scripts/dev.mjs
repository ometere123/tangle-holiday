import { spawn } from 'node:child_process';
const children = [
  spawn(process.execPath, ['--watch', 'scripts/dev-server.ts'], { stdio: 'inherit', env: { ...process.env, PORT: '8787', TANGLE_STORAGE: 'file' } }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1'], { stdio: 'inherit' }),
];
const stop = () => { children.forEach(c => c.kill()); process.exit(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
children.forEach(c => c.on('exit', code => { if (code && code !== 0) stop(); }));
