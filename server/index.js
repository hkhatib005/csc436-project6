import express from 'express';
import { createServer } from 'node:http';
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

  // TODO 4: on 'hello', store the name on socket.data.name.

  // TODO 3: emit 'count' with io.engine.clientsCount to EVERYONE,
  // here and again in the disconnect handler below.

  socket.on('chat', text => {
    // TODO 1 (echo): send it back to the sender only: socket.emit(...)
    // TODO 2 (broadcast): then change one call: io.emit(...)
    // TODO 4: include the sender's name in the payload:
    //         { name: socket.data.name ?? 'anon', text }
  });

  socket.on('disconnect', () => {
    console.log('disconnected:', socket.id);
    // TODO 3: updated count to everyone still here.
  });
});

const PORT = process.env.PORT || 3001;
http.listen(PORT, () => console.log(`echo-server on http://localhost:${PORT}`));
