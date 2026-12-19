import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { io as createClient } from 'socket.io-client';

const port = 3192;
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

async function waitForServer() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // The child process is still starting.
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Test server did not start');
}

async function openClient(name) {
  const socket = createClient(url, {
    transports: ['websocket'],
    forceNew: true,
    autoConnect: false,
  });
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
  await waitForServer();
});

after(() => server?.kill('SIGTERM'));

test('four clients stay isolated by room and counts follow room switches', async () => {
  const clients = await Promise.all(['Ada', 'Ben', 'Cy', 'Dee'].map(openClient));
  const [ada, ben, cy, dee] = clients;

  try {
    cy.emit('join_room', 'Technology');
    dee.emit('join_room', 'Technology');

    const balanced = await event(
      ada,
      'count',
      summary => summary.total === 4
        && summary.rooms.find(room => room.name === 'General')?.count === 2
        && summary.rooms.find(room => room.name === 'Technology')?.count === 2,
      4000,
      'balanced room counts',
    );
    assert.equal(balanced.rooms.find(room => room.name === 'Gaming').count, 0);

    const generalA = event(ada, 'chat', message => message.text === 'general-only');
    const generalB = event(ben, 'chat', message => message.text === 'general-only');
    const noGeneralC = expectNoEvent(cy, 'chat', message => message.text === 'general-only');
    const noGeneralD = expectNoEvent(dee, 'chat', message => message.text === 'general-only');
    ada.emit('chat', 'general-only');
    const [messageA, messageB] = await Promise.all([generalA, generalB]);
    await Promise.all([noGeneralC, noGeneralD]);
    assert.deepEqual(messageA, messageB);
    assert.equal(messageA.name, 'Ada');
    assert.equal(messageA.room, 'General');

    const technologyC = event(cy, 'chat', message => message.text === 'tech-only');
    const technologyD = event(dee, 'chat', message => message.text === 'tech-only');
    const noTechnologyA = expectNoEvent(ada, 'chat', message => message.text === 'tech-only');
    const noTechnologyB = expectNoEvent(ben, 'chat', message => message.text === 'tech-only');
    cy.emit('chat', 'tech-only');
    await Promise.all([technologyC, technologyD, noTechnologyA, noTechnologyB]);

    const leaveNotice = event(ada, 'notice', item => item.type === 'leave' && item.text.includes('Ben'));
    const joinNotice = event(cy, 'notice', item => item.type === 'join' && item.text.includes('Ben'));
    const switchedCounts = event(
      dee,
      'count',
      summary => summary.rooms.find(room => room.name === 'General')?.count === 1
        && summary.rooms.find(room => room.name === 'Technology')?.count === 3,
      4000,
      'counts after switching rooms',
    );
    ben.emit('join_room', 'Technology');
    await Promise.all([leaveNotice, joinNotice, switchedCounts]);

    const invalidRoom = event(ada, 'notice', item => item.type === 'error' && item.text.includes('Room names'));
    ada.emit('join_room', '! invalid');
    await invalidRoom;

    const invalidMessage = event(ada, 'notice', item => item.type === 'error' && item.text.includes('Messages'));
    const noEmptyChat = expectNoEvent(ada, 'chat');
    ada.emit('chat', '   ');
    await Promise.all([invalidMessage, noEmptyChat]);
  } finally {
    clients.forEach(client => client.disconnect());
  }
});
