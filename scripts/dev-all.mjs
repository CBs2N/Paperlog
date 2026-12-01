import { API_ORIGIN, ensureServers, WEB_ORIGIN } from './lib/servers.mjs';

const handle = await ensureServers();
console.log(`\nPaperlog 已就绪：\n  Web: ${WEB_ORIGIN}\n  API: ${API_ORIGIN}/api/health\n按 Ctrl+C 停止。\n`);

let shuttingDown = false;
const shutdown = async (code) => {
  if (shuttingDown) return;
  shuttingDown = true;
  await handle.stop();
  process.exit(code);
};

process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));

for (const child of handle.children) {
  child.once('exit', (code) => {
    console.error(`[dev] 子进程退出（code=${code}），正在停止其余服务…`);
    void shutdown(code ?? 1);
  });
}