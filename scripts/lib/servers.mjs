import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const WEB_PORT = 4173;
export const API_PORT = 8787;
export const WEB_ORIGIN = `http://127.0.0.1:${WEB_PORT}`;
export const API_ORIGIN = `http://127.0.0.1:${API_PORT}`;
export const PLAYWRIGHT_BROWSERS_PATH = path.join(REPO_ROOT, '.toolchains', 'ms-playwright');

const isWindows = process.platform === 'win32';

export function isListening(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.setTimeout(1500, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

export async function waitForPort(port, { timeoutMs = 120000, host = '127.0.0.1' } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isListening(port, host)) return;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`等待 ${host}:${port} 超时（${timeoutMs}ms）`);
}

export async function waitForHttp(url, { timeoutMs = 180000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // 服务尚未就绪，继续等待
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`等待 ${url} 超时（${timeoutMs}ms）`);
}

export function resolveCargo() {
  const cargoHome = path.join(REPO_ROOT, '.toolchains', 'cargo');
  const rustupHome = path.join(REPO_ROOT, '.toolchains', 'rustup');
  const localBin = path.join(cargoHome, 'bin', isWindows ? 'cargo.exe' : 'cargo');
  const env = { ...process.env };
  if (existsSync(localBin)) {
    env.CARGO_HOME = cargoHome;
    env.RUSTUP_HOME = rustupHome;
    env.PATH = `${path.join(cargoHome, 'bin')}${path.delimiter}${env.PATH ?? ''}`;
    return { command: localBin, env };
  }
  return { command: isWindows ? 'cargo.exe' : 'cargo', env };
}

export function serverLaunchSpec() {
  const override = process.env.PAPERLOG_SERVER_CMD;
  if (override) {
    return { command: override, args: [], env: { ...process.env }, shell: true };
  }
  const cargo = resolveCargo();
  return { ...cargo, args: ['run', '-p', 'paperlog-server'], shell: false };
}

export function webLaunchSpec() {
  return {
    command: isWindows ? 'npm.cmd' : 'npm',
    args: [
      'run', 'dev', '--workspace', '@paperlog/web', '--',
      '--port', String(WEB_PORT), '--strictPort', '--host', '127.0.0.1',
    ],
    env: { ...process.env },
    shell: isWindows,
  };
}

export function toShellCommand(spec) {
  const parts = [spec.command, ...spec.args].map((part) =>
    /[\s"']/.test(part) ? `"${part.replaceAll('"', '\\"')}"` : part,
  );
  return parts.join(' ');
}

export function spawnManaged(name, spec, { cwd = REPO_ROOT } = {}) {
  const child = spawn(spec.command, spec.args, {
    cwd,
    env: spec.env,
    shell: spec.shell ?? false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const forward = (stream, target) => {
    let buffer = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) target.write(`[${name}] ${line}\n`);
    });
    stream.on('end', () => {
      if (buffer) target.write(`[${name}] ${buffer}\n`);
    });
  };
  if (child.stdout) forward(child.stdout, process.stdout);
  if (child.stderr) forward(child.stderr, process.stderr);
  return child;
}

export async function stopManaged(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 8000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    if (isWindows) {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  });
}

export async function ensureServers({ web = true, api = true } = {}) {
  const started = [];
  const children = [];
  const stop = async () => {
    for (const child of children) await stopManaged(child);
  };
  try {
    if (api) {
      if (await isListening(API_PORT)) {
        console.log(`[dev] 复用已运行的 API：${API_ORIGIN}`);
      } else {
        console.log('[dev] 启动 API（cargo run -p paperlog-server）…');
        const child = spawnManaged('api', serverLaunchSpec());
        children.push(child);
        started.push('api');
        await waitForHttp(`${API_ORIGIN}/api/health`);
      }
    }
    if (web) {
      if (await isListening(WEB_PORT)) {
        console.log(`[dev] 复用已运行的 Web：${WEB_ORIGIN}`);
      } else {
        console.log(`[dev] 启动 Web（vite，端口 ${WEB_PORT}）…`);
        const child = spawnManaged('web', webLaunchSpec());
        children.push(child);
        started.push('web');
        await waitForPort(WEB_PORT);
      }
    }
  } catch (error) {
    await stop();
    throw error;
  }
  return { stop, started, children };
}