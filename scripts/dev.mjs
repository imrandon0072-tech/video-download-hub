import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const apiProc = spawn(process.execPath, [path.join(rootDir, 'server/index.js')], {
  cwd: rootDir,
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT || '3001' },
});

const viteProc = spawn('npx', ['vite'], {
  cwd: rootDir,
  stdio: 'inherit',
});

const shutdown = () => {
  apiProc.kill('SIGTERM');
  viteProc.kill('SIGTERM');
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
apiProc.on('exit', (code) => {
  if (code && code !== 0) shutdown();
});
viteProc.on('exit', (code) => {
  if (code !== null) shutdown();
});
