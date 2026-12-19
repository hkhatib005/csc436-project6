import express from 'express';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { Server } from 'socket.io';

const app = express();
const http = createServer(app);

const io = new Server(http, {
  cors: { origin: ['http://localhost:5173'] },
});

const DEFAULT_ROOMS = ['General', 'Technology', 'Gaming'];
const rooms = new Set(DEFAULT_ROOMS);

app.get('/', (req, res) => res.json({ status: 'alive', service: 'echo-server' }));

function cleanName(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  return name && name.length <= 40 ? name : null;
}

function cleanRoom(value) {
  if (typeof value !== 'string') return null;
  const room = value.trim().replace(/\s+/g, ' ');
  if (!/^[A-Za-z0-9][A-Za-z0-9 _-]{0,31}$/.test(room)) return null;

  const existing = [...rooms].find(name => name.toLowerCase() === room.toLowerCase());
  return existing ?? room;
}

function cleanMessage(value) {
  if (typeof value !== 'string') return null;
  const content = value.trim();
  return content && content.length <= 500 ? content : null;
}

function notice(type, room, text) {
  return {
    id: randomUUID(),
    type,
    room,
    text,
    createdAt: new Date().toISOString(),
  };
}

function countsPayload() {
  return {
    total: io.engine.clientsCount,
    rooms: [...rooms]
      .map(name => ({ name, count: io.sockets.adapter.rooms.get(name)?.size ?? 0 }))
      .sort((a, b) => {
        const aDefault = DEFAULT_ROOMS.indexOf(a.name);
        const bDefault = DEFAULT_ROOMS.indexOf(b.name);
        if (aDefault >= 0 && bDefault >= 0) return aDefault - bDefault;
        if (aDefault >= 0) return -1;
        if (bDefault >= 0) return 1;
        return a.name.localeCompare(b.name);
      }),
  };
}

function emitCounts(delay = 0) {
  setTimeout(() => io.emit('count', countsPayload()), delay);
}

io.on('connection', socket => {
  console.log('connected:', socket.id);
  socket.data.name = 'anon';
  socket.data.room = 'General';
  socket.join('General');

  socket.on('hello', value => {
    const name = cleanName(value);
    if (!name) {
      socket.emit('notice', notice('error', socket.data.room, 'Choose a name between 1 and 40 characters.'));
      return;
    }
    socket.data.name = name;
  });

  socket.on('join_room', value => {
    const nextRoom = cleanRoom(value);
    if (!nextRoom) {
      socket.emit('notice', notice('error', socket.data.room, 'Room names use 1–32 letters, numbers, spaces, dashes, or underscores.'));
      return;
    }

    const previousRoom = socket.data.room;
    if (previousRoom === nextRoom) {
      socket.emit('notice', notice('self', nextRoom, `You are in ${nextRoom}.`));
      socket.emit('count', countsPayload());
      return;
    }

    if (previousRoom) {
      socket.to(previousRoom).emit(
        'notice',
        notice('leave', previousRoom, `${socket.data.name} left ${previousRoom}.`),
      );
      socket.leave(previousRoom);
    }

    rooms.add(nextRoom);
    socket.join(nextRoom);
    socket.data.room = nextRoom;
    socket.to(nextRoom).emit(
      'notice',
      notice('join', nextRoom, `${socket.data.name} joined ${nextRoom}.`),
    );
    socket.emit('notice', notice('self', nextRoom, `You joined ${nextRoom}.`));
    emitCounts();
  });

  socket.on('chat', value => {
    const content = cleanMessage(value);
    if (!content) {
      socket.emit('notice', notice('error', socket.data.room, 'Messages must contain 1–500 characters.'));
      return;
    }

    io.to(socket.data.room).emit('chat', {
      id: randomUUID(),
      room: socket.data.room,
      name: socket.data.name,
      text: content,
      createdAt: new Date().toISOString(),
    });
  });

  socket.on('disconnecting', () => {
    const room = socket.data.room;
    if (room) {
      socket.to(room).emit(
        'notice',
        notice('leave', room, `${socket.data.name} left ${room}.`),
      );
    }
  });

  socket.on('disconnect', () => {
    console.log('disconnected:', socket.id);
    emitCounts(25);
  });

  socket.emit('count', countsPayload());
  emitCounts();
});

const PORT = process.env.PORT || 3001;
http.listen(PORT, () => console.log(`echo-server on http://localhost:${PORT}`));
