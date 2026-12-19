import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { after, test } from 'node:test';
import { io as createClient } from 'socket.io-client';

const processes = new Set();
const databaseFile = `/tmp/echo-chamber-${process.pid}.json`;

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

function expectNoEvent(socket, name, predicate = () => true, timeout = 350) {
  return new Promise((resolve, reject) => {
    const handler = value => {
      if (!predicate(value)) return;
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

async function startServer(port, extraEnv) {
  const child = spawn(process.execPath, ['index.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port), ...extraEnv },
    stdio: 'ignore',
  });
  processes.add(child);
  const url = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      if ((await fetch(url)).ok) return { child, url };
    } catch {
      // The child process is still starting.
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Test server did not start');
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.kill('SIGTERM');
  await exited;
  processes.delete(child);
}

async function openClient(url, name) {
  const socket = createClient(url, { transports: ['websocket'], forceNew: true, autoConnect: false });
  const connected = event(socket, 'connect');
  socket.connect();
  await connected;
  socket.emit('hello', name);
  return socket;
}

after(async () => {
  for (const child of processes) child.kill('SIGTERM');
  await unlink(databaseFile).catch(() => {});
});

test('saved messages are deduplicated and survive a complete server restart', async () => {
  await unlink(databaseFile).catch(() => {});
  const room = `Persist-${Date.now()}`;
  const id = randomUUID();
  let first = await startServer(3193, { DATABASE_MODE: 'file', DATABASE_FILE: databaseFile });
  const sender = await openClient(first.url, 'Persistent Pat');

  sender.emit('join_room', room);
  await event(sender, 'room_history', payload => payload.room === room);
  const saved = event(sender, 'chat', message => message.id === id);
  sender.emit('chat', { id, text: 'Saved before broadcast' });
  assert.equal((await saved).name, 'Persistent Pat');

  const noDuplicate = expectNoEvent(sender, 'chat', message => message.id === id);
  sender.emit('chat', { id, text: 'This duplicate must be ignored' });
  await noDuplicate;
  sender.disconnect();
  await stopServer(first.child);

  const second = await startServer(3193, { DATABASE_MODE: 'file', DATABASE_FILE: databaseFile });
  const reader = await openClient(second.url, 'History Helen');
  const historyPromise = event(reader, 'room_history', payload => payload.room === room);
  reader.emit('join_room', room);
  const history = await historyPromise;
  assert.equal(history.messages.filter(message => message.id === id).length, 1);
  assert.equal(history.messages.at(-1).text, 'Saved before broadcast');
  reader.disconnect();
  await stopServer(second.child);
});

test('database errors are reported and never broadcast as successful chat', async () => {
  const { child, url } = await startServer(3194, { DATABASE_MODE: 'error' });
  const client = await openClient(url, 'Error Erin');
  try {
    const failure = event(client, 'notice', item => item.type === 'error' && item.text.includes('could not be saved'));
    const noChat = expectNoEvent(client, 'chat');
    client.emit('chat', { id: randomUUID(), text: 'Do not broadcast this' });
    await Promise.all([failure, noChat]);
  } finally {
    client.disconnect();
    await stopServer(child);
  }
});
