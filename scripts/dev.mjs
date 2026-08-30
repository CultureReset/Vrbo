#!/usr/bin/env node
/**
 * Runs the API and the web app together.
 *
 * Output from both is prefixed and interleaved, and killing this process kills
 * both children — the usual failure of ad-hoc `&` backgrounding is an orphaned
 * server still holding the port after you Ctrl-C.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

if (!existsSync(join(root, 'data', 'vrbo.db'))) {
  console.error('No database found. Run `npm run db:reset` first (then `npm run seed:demo`).');
  process.exit(1);
}

const COLOURS = { api: '\x1b[36m', web: '\x1b[35m', reset: '\x1b[0m' };

const children = [];

function start(name, command, args, env = {}) {
  const child = spawn(command, args, {
    cwd: root,
    env: { ...process.env, ...env, FORCE_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const prefix = `${COLOURS[name]}[${name}]${COLOURS.reset} `;
  const write = (stream) => (chunk) => {
    for (const line of chunk.toString().split('\n')) {
      if (line.trim()) stream.write(`${prefix}${line}\n`);
    }
  };

  child.stdout.on('data', write(process.stdout));
  child.stderr.on('data', write(process.stderr));

  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`${prefix}exited with code ${code}. Stopping the other process.`);
      shutdown(code ?? 1);
    }
  });

  children.push(child);
  return child;
}

let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 400);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

start('api', process.execPath, ['--watch', 'apps/api/src/server.ts'], { PORT: '4000' });
start('web', 'npm', ['run', 'dev', '--workspace', 'apps/web']);

console.log('\n  API  http://localhost:4000/api');
console.log('  Web  http://localhost:3000\n');
