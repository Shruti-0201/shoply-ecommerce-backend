import { spawn } from 'node:child_process';
import { assertLiveQaDatabase } from '../test/qa-db-guard.js';

type QaCommand = 'verify' | 'migrate' | 'seed' | 'start';

function runChild(command: string, args: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: 'inherit',
      shell: true,
      env: {
        ...process.env,
        SHOPLY_ENV_FILE: '.env.test',
      },
    });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

async function main() {
  const mode = (process.argv[2] || 'verify') as QaCommand;
  const { activeDatabase, host } = await assertLiveQaDatabase();
  console.log(
    `[QA GUARD] Verified active PostgreSQL target: "${activeDatabase}" on ${host}`,
  );

  if (mode === 'verify') {
    return;
  }

  if (mode === 'migrate') {
    const code = await runChild('npx', ['prisma', 'migrate', 'deploy']);
    process.exit(code);
  }

  if (mode === 'seed') {
    const code = await runChild('npx', ['tsx', 'prisma/qa-fixtures.ts']);
    process.exit(code);
  }

  if (mode === 'start') {
    const code = await runChild('npm', ['run', 'start:dev']);
    process.exit(code);
  }

  console.error(`Unknown QA runner mode: ${String(mode)}`);
  process.exit(1);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[QA GUARD ABORTED] ${message}`);
  process.exit(1);
});
