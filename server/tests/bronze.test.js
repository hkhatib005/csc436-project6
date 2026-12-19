import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { io as createClient } from 'socket.io-client';

const port = 3191;
const url = `http://127.0.0.1:${port}`;
let server;

function event(socket, name, predicate = () => true, timeout = 4000, label = name) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(name, handler);
      reject(new Error(`Timed out waiting for ${label}`));
    }, timeout);
    const handler = value => {
      if (!predicate(value)) return;
      clearTimeout(timer);
      socket.off(name, handler);
      resolve(value);
    };
    socket.on(name, handler);
  });
}

async function waitForServer() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // The child process is still starting.
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Test server did not start');
}

before(async () => {
  server = spawn(process.execPath, ['index.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port), DATABASE_MODE: 'memory' },
    stdio: 'ignore',
  });
  await waitForServer();
});

after(() => {
  server?.kill('SIGTERM');
});

test('two clients receive server-authored chat and live counts', async () => {
  const options = { transports: ['websocket'], forceNew: true, autoConnect: false };
  const a = createClient(url, options);
  const b = createClient(url, options);

  try {
    const aConnected = event(a, 'connect');
    a.connect();
    await aConnected;

    const twoConnected = event(a, 'count', summary => summary.total === 2, 4000, 'count=2');
    const bConnected = event(b, 'connect');
    b.connect();
    await bConnected;
    assert.equal((await twoConnected).total, 2);

    a.emit('hello', 'Ada');
    b.emit('hello', 'Grace');

    const receivedByA = event(a, 'chat');
    const receivedByB = event(b, 'chat');
    a.emit('chat', 'Hello from window A');

    const [messageA, messageB] = await Promise.all([receivedByA, receivedByB]);
    assert.deepEqual(messageA, messageB);
    assert.equal(messageA.name, 'Ada');
    assert.equal(messageA.text, 'Hello from window A');
    assert.match(messageA.id, /^[0-9a-f-]{36}$/);

    const oneConnected = event(a, 'count', summary => summary.total === 1, 4000, 'count=1 after disconnect');
    b.disconnect();
    assert.equal((await oneConnected).total, 1);
  } finally {
    a.disconnect();
    b.disconnect();
  }
});
