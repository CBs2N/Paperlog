import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PLAYWRIGHT_BROWSERS_PATH, REPO_ROOT, resolveCargo } from './lib/servers.mjs';

const args = process.argv.slice(2);
const withScreenshots = args.includes('--screenshots');
const roundArg = args.find((arg) => arg.startsWith('--round='));
const round = roundArg?.split('=')[1] ?? '1';

const resultsRoot = path.join(REPO_ROOT, 'test-results');
const logsRoot = path.join(resultsRoot, 'logs');
mkdirSync(logsRoot, { recursive: true });

const cargo = resolveCargo();
const hasCargo = existsSync(cargo.command) || !cargo.command.includes('.toolchains');
const vitestEntry = path.join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs');
const playwrightEntry = path.join(REPO_ROOT, 'node_modules', '@playwright', 'test', 'cli.js');

const steps = [
  {
    name: 'crypto-vector',
    required: true,
    command: process.execPath,
    args: [path.join('scripts', 'check-crypto-vector.mjs')],
  },
  {
    name: 'unit',
    required: true,
    command: process.execPath,
    args: [vitestEntry, 'run', '--config', path.join('tests', 'vitest.config.ts')],
    skip: existsSync(vitestEntry) ? null : 'vitest 未安装，请先执行 npm install',
  },
  {
    name: 'rust-vectors',
    required: true,
    command: cargo.command,
    args: ['test', '-p', 'paperlog-core'],
    env: cargo.env,
    skip: !existsSync(path.join(REPO_ROOT, 'crates', 'paperlog-core', 'Cargo.toml'))
      ? 'crates/paperlog-core 不存在'
      : hasCargo
        ? null
        : '未找到 cargo 工具链（.toolchains/cargo 或系统 PATH）',
  },
  {
    name: 'e2e',
    required: true,
    command: process.execPath,
    args: [playwrightEntry, 'test'],
    env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH || PLAYWRIGHT_BROWSERS_PATH },
    skip: existsSync(playwrightEntry) ? null : '@playwright/test 未安装，请先执行 npm install',
  },
];

if (withScreenshots) {
  steps.push({
    name: `screenshots-round-${round}`,
    required: false,
    command: process.execPath,
    args: [path.join('scripts', 'screenshots.mjs'), `--round=${round}`],
  });
}

function runStep(step) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const logFile = path.join(logsRoot, `${step.name}.log`);
    if (step.skip) {
      const record = { name: step.name, status: 'skipped', reason: step.skip, durationMs: 0, logFile: null };
      writeLog(record, step.skip);
      resolve({ ...record, required: step.required });
      return;
    }
    const child = spawn(step.command, step.args, {
      cwd: REPO_ROOT,
      env: step.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
      process.stdout.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
      process.stderr.write(chunk);
    });
    child.on('error', (error) => {
      output += `\nspawn error: ${error.message}\n`;
      finish(1);
    });
    child.on('exit', (code) => finish(code ?? 1));
    let finished = false;
    function finish(exitCode) {
      if (finished) return;
      finished = true;
      const status = exitCode === 0 ? 'passed' : 'failed';
      const record = {
        name: step.name,
        command: [step.command, ...step.args].join(' '),
        status,
        exitCode,
        durationMs: Date.now() - startedAt,
        logFile: path.relative(REPO_ROOT, logFile),
      };
      writeLog(record, output);
      resolve({ ...record, required: step.required });
    }
  });
}

function writeLog(record, output) {
  const file = record.logFile ? path.join(REPO_ROOT, record.logFile) : path.join(logsRoot, `${record.name}.log`);
  writeFileSync(file, typeof output === 'string' ? output : JSON.stringify(output, null, 2));
}

const summary = { startedAt: new Date().toISOString(), steps: [], success: true };
for (const step of steps) {
  console.log(`\n=== [verify] ${step.name} ===`);
  const result = await runStep(step);
  summary.steps.push(result);
  console.log(`[verify] ${step.name}: ${result.status.toUpperCase()}${result.reason ? `（${result.reason}）` : ''}`);
  if (result.required && result.status !== 'passed') summary.success = false;
}
summary.finishedAt = new Date().toISOString();
summary.output = {
  verification: path.join('test-results', 'verification.json'),
  logs: path.join('test-results', 'logs'),
  playwrightReport: path.join('test-results', 'playwright-report.json'),
  screenshots: withScreenshots ? path.join('screenshots', `round-${round}`) : null,
};

const summaryPath = path.join(resultsRoot, 'verification.json');
writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
console.log(`\n[verify] 结果：${summary.success ? '全部必需步骤通过' : '存在失败或被跳过的必需步骤（如实报告，未视为通过）'}`);
console.log(`[verify] 汇总：${summaryPath}`);
console.log(`[verify] 日志目录：${logsRoot}`);
process.exit(summary.success ? 0 : 1);