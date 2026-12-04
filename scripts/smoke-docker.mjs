#!/usr/bin/env node
// Smoke test for a running Wits and Wagers server, used by CI on the container image
// (SPEC N-14, N-16; ARCHITECTURE AD-23).
//   node scripts/smoke-docker.mjs <base-url> import   checks the app, imports a test set
//   node scripts/smoke-docker.mjs <base-url> persist  checks the app, finds that set again
import { io } from 'socket.io-client';

const [base = 'http://localhost:3000', step = 'import'] = process.argv.slice(2);
const SET_ID = 'docker-smoke';

function check(ok, what) {
  if (!ok) {
    console.error(`FAIL: ${what}`);
    process.exit(1);
  }
  console.log(`ok: ${what}`);
}

const health = await fetch(`${base}/healthz`);
check(health.ok && (await health.text()) === 'ok', 'GET /healthz');
const page = await (await fetch(`${base}/`)).text();
check(page.includes('<title>Wits and Wagers</title>'), 'GET / serves the client');
const deep = await fetch(`${base}/?code=1234`);
check(deep.ok, 'GET /?code=1234 (join link) serves the client');

const socket = io(base, { transports: ['websocket'], reconnection: false });
await new Promise((resolve, reject) => {
  socket.on('connect', resolve);
  socket.on('connect_error', reject);
});
check(true, 'Socket.IO connects');

let latest = null;
socket.on('game:view', (view) => {
  latest = view;
});
const created = await socket.timeout(5000).emitWithAck('game:create', {});
check(created.ok, 'a game can be created');

const catalog = async () => {
  for (let i = 0; i < 50 && !latest?.host; i++) await new Promise((r) => setTimeout(r, 100));
  return latest?.host?.catalog ?? [];
};

if (step === 'import') {
  const json = JSON.stringify({
    schemaVersion: 1,
    id: SET_ID,
    name: 'Docker smoke',
    categories: [
      { id: 'c', name: 'C', questions: [{ id: 'q', prompt: 'P', answer: 'A', value: 100 }] },
    ],
  });
  const imported = await socket.timeout(5000).emitWithAck('host:importSet', { json });
  check(imported.ok, `a set can be imported (written to the /data volume)`);
} else {
  const sets = await catalog();
  check(
    sets.some((s) => s.id === SET_ID && !s.builtIn),
    'the imported set survived the restart',
  );
}
check(
  (await catalog()).some((s) => s.id === 'starter'),
  'built-in sets are loaded',
);

socket.close();
console.log(`smoke test (${step}) passed against ${base}`);
