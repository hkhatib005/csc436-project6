import 'dotenv/config';
import express from 'express';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { Server } from 'socket.io';
import { recentMessages, saveMessage, storageIsConfigured } from './lib/message-store.js';

const app = express();
const http = createServer(app);

const allowedOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

const io = new Server(http, { cors: { origin: allowedOrigins } });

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
  const raw = typeof value === 'string' ? value : value?.text;
  if (typeof raw !== 'string') return null;
  const content = raw.trim();
  return content && content.length <= 500 ? content : null;
}

function cleanMessageId(value) {
  const id = typeof value === 'object' ? value?.id : null;
  return typeof id === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
    ? id
    : randomUUID();
}

function toMessage(row) {
  return {
    id: row.id,
    room: row.room,
    name: row.sender_name,
    text: row.content,
    createdAt: row.created_at,
  };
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

function stopTyping(socket, room = socket.data.room) {
  if (!socket.data.typing || !room) return;
  socket.data.typing = false;
  socket.to(room).emit('stop_typing', {
    room,
    name: socket.data.name,
    socketId: socket.id,
  });
}

async function sendRoomHistory(socket, room) {
  const requestId = randomUUID();
  socket.data.historyRequestId = requestId;

  if (!storageIsConfigured()) {
    socket.emit('notice', notice('error', room, 'Message storage is not configured on the server.'));
    socket.emit('room_history', { room, messages: [] });
    return;
  }

  let data;
  try {
    data = await recentMessages(room, 50);
  } catch (error) {
    if (socket.data.room !== room || socket.data.historyRequestId !== requestId) return;
    console.error('history query failed:', error.message);
    socket.emit('notice', notice('error', room, 'Message history is temporarily unavailable.'));
    socket.emit('room_history', { room, messages: [] });
    return;
  }

  if (socket.data.room !== room || socket.data.historyRequestId !== requestId) return;

  socket.emit('room_history', {
    room,
    messages: data.map(toMessage),
  });
}

io.on('connection', socket => {
  console.log('connected:', socket.id);
  socket.data.name = 'anon';
  socket.data.room = 'General';
  socket.data.typing = false;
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
      void sendRoomHistory(socket, nextRoom);
      return;
    }

    if (previousRoom) {
      stopTyping(socket, previousRoom);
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
    void sendRoomHistory(socket, nextRoom);
  });

  socket.on('chat', async value => {
    const content = cleanMessage(value);
    if (!content) {
      socket.emit('notice', notice('error', socket.data.room, 'Messages must contain 1–500 characters.'));
      return;
    }

    stopTyping(socket);

    if (!storageIsConfigured()) {
      socket.emit('notice', notice('error', socket.data.room, 'Message storage is not configured on the server.'));
      return;
    }

    const row = {
      id: cleanMessageId(value),
      room: socket.data.room,
      sender_name: socket.data.name,
      content,
      created_at: new Date().toISOString(),
    };
    let data;
    try {
      data = await saveMessage(row);
    } catch (error) {
      if (error.code === '23505') return;
      console.error('message insert failed:', error.message);
      socket.emit('notice', notice('error', socket.data.room, 'Your message could not be saved. Please try again.'));
      return;
    }

    io.to(data.room).emit('chat', toMessage(data));
  });

  socket.on('typing', () => {
    if (socket.data.typing) return;
    socket.data.typing = true;
    socket.to(socket.data.room).emit('typing', {
      room: socket.data.room,
      name: socket.data.name,
      socketId: socket.id,
    });
  });

  socket.on('stop_typing', () => stopTyping(socket));

  socket.on('disconnecting', () => {
    const room = socket.data.room;
    if (room) {
      stopTyping(socket, room);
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
