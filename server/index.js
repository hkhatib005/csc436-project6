import express from 'express';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { Server } from 'socket.io';

const app = express();
const http = createServer(app);

// The socket server needs its OWN cors config; it does not inherit Express's.
const io = new Server(http, {
  cors: { origin: ['http://localhost:5173'] },
});

app.get('/', (req, res) => res.json({ status: 'alive', service: 'echo-server' }));

io.on('connection', socket => {
  console.log('connected:', socket.id);

  socket.data.name = 'anon';

  socket.on('hello', value => {
    const name = typeof value === 'string' ? value.trim().slice(0, 40) : '';
    socket.data.name = name || 'anon';
  });

  io.emit('count', io.engine.clientsCount);

  socket.on('chat', text => {
    if (typeof text !== 'string' || !text.trim()) return;

    io.emit('chat', {
      id: randomUUID(),
      name: socket.data.name,
      text: text.trim().slice(0, 500),
      createdAt: new Date().toISOString(),
    });
  });

  socket.on('disconnect', () => {
    console.log('disconnected:', socket.id);
    // Engine.IO removes the transport immediately after this callback begins.
    // Emit on the next turn so clients receive the already-decremented count.
    setTimeout(() => io.emit('count', io.engine.clientsCount), 25);
  });
});

const PORT = process.env.PORT || 3001;
http.listen(PORT, () => console.log(`echo-server on http://localhost:${PORT}`));
