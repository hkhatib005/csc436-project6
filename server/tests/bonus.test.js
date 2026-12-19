import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { io as createClient } from 'socket.io-client';

const port = 3195;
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

function expectNoEvent(socket, name, timeout = 350) {
  return new Promise((resolve, reject) => {
    const handler = value => {
      clearTimeout(timer);
      socket.off(name, handler);
      reject(new Error(`Unexpected ${name}: ${JSON.stringify(value)}`));
    };
    const timer = setTimeout(() => {
      socket.off(name, handler);
      resolve();
    }, timeout);
    socket.on(name, handler);
  });
}

async function openClient(name) {
  const socket = createClient(url, { transports: ['websocket'], forceNew: true, autoConnect: false });
  const connected = event(socket, 'connect');
  socket.connect();
  await connected;
  socket.emit('hello', name);
  return socket;
}

before(async () => {
  server = spawn(process.execPath, ['index.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port), DATABASE_MODE: 'memory' },
    stdio: 'ignore',
  });
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // The child process is still starting.
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Test server did not start');
});

after(() => server?.kill('SIGTERM'));

test('typing indicators are room-scoped and clear on stop, send, switch, and disconnect', async () => {
  const ada = await openClient('Ada');
  const ben = await openClient('Ben');
  const cy = await openClient('Cy');
  cy.emit('join_room', 'Technology');
  await event(cy, 'room_history', payload => payload.room === 'Technology');

  try {
    const typing = event(ben, 'typing', item => item.name === 'Ada');
    const noLeak = expectNoEvent(cy, 'typing');
    ada.emit('typing');
    assert.equal((await typing).room, 'General');
    await noLeak;

    const stopped = event(ben, 'stop_typing', item => item.name === 'Ada');
    ada.emit('stop_typing');
    await stopped;

    const stoppedBySend = event(ben, 'stop_typing', item => item.name === 'Ada');
    ada.emit('typing');
    await event(ben, 'typing', item => item.name === 'Ada');
    ada.emit('chat', { id: crypto.randomUUID(), text: 'Typing cleared by send' });
    await stoppedBySend;

    const stoppedBySwitch = event(ben, 'stop_typing', item => item.name === 'Ada');
    ada.emit('typing');
    await event(ben, 'typing', item => item.name === 'Ada');
    ada.emit('join_room', 'Gaming');
    await stoppedBySwitch;

    ada.emit('join_room', 'General');
    await event(ada, 'room_history', payload => payload.room === 'General');
    const benTyping = event(ada, 'typing', item => item.name === 'Ben');
    ben.emit('typing');
    await benTyping;
    const stoppedByDisconnect = event(ada, 'stop_typing', item => item.name === 'Ben');
    ben.disconnect();
    await stoppedByDisconnect;
  } finally {
    ada.disconnect();
    ben.disconnect();
    cy.disconnect();
  }
});
