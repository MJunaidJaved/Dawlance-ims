// One command for the desktop app in development: makes sure the built backend is current, starts the page server
// (Vite) if it is not already running, waits until it answers, then opens the Electron window. Closing the window stops
// the page server this script started (and only that one).
import { spawn, spawnSync } from 'node:child_process';

const PAGE_URL = 'http://localhost:5173/';
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const run = (args, opts = {}) => spawn(npm, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
const pageUp = () => fetch(PAGE_URL, { signal: AbortSignal.timeout(2000) }).then(r => r.ok).catch(() => false);
const stop = child => {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill();
};

console.log('[dev] building the shared code and the backend the desktop app runs...');
for (const args of [['run', 'build:shared'], ['run', 'build', '--workspace=@dawlance/backend']]) {
  const r = spawnSync(npm, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) { console.error(`[dev] "npm ${args.join(' ')}" failed; not starting the app.`); process.exit(r.status ?? 1); }
}

let vite = null;
if (await pageUp()) {
  console.log('[dev] the page server is already running, using it');
} else {
  console.log('[dev] starting the page server...');
  vite = run(['run', 'dev:frontend']);
  const deadline = Date.now() + 60_000;
  while (!(await pageUp())) {
    if (Date.now() > deadline) { console.error('[dev] the page server did not start within 60 s'); stop(vite); process.exit(1); }
    await new Promise(r => setTimeout(r, 500));
  }
}
console.log('[dev] page server ready, opening the app');
const app = run(['run', 'dev', '--workspace=@dawlance/desktop']);
const finish = code => { stop(vite); process.exit(code ?? 0); };
app.on('exit', finish);
process.on('SIGINT', () => { stop(app); finish(0); });
