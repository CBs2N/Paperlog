import { spawn } from 'node:child_process';
import path from 'node:path';
import { REPO_ROOT, resolveCargo } from './lib/servers.mjs';

const bundle = process.platform === 'win32' ? 'msi' : process.platform === 'darwin' ? 'dmg' : 'deb';
const npmCli = process.env.npm_execpath?.endsWith('.js')
  ? process.env.npm_execpath
  : path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
const child = spawn(process.execPath, [
  npmCli, '--prefix', 'apps/desktop', 'run', 'build', '--', '--bundles', bundle,
], {
  cwd: REPO_ROOT,
  env: {
    ...resolveCargo().env,
    CARGO_NET_OFFLINE: 'false',
    CARGO_REGISTRIES_CRATES_IO_PROTOCOL: 'sparse',
  },
  stdio: 'inherit',
});

child.on('error', (error) => {
  console.error(`[desktop] 构建启动失败：${error.message}`);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
