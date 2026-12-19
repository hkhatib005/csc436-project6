# Echo Chamber

Echo Chamber is a responsive, real-time, room-based chat application built from the official CSC 436 December 3 Socket.io echo starter. Users choose a server-recognized display name, join or create rooms, exchange live messages, see room and total presence counts, receive join/leave notices, reload the latest 50 messages, and see room-scoped typing indicators.

This repository preserves the starter's separate `client/` and `server/` applications. The server is authoritative for names, rooms, timestamps, validation, persistence, and broadcasts.

## Technology stack

- React 18 and Vite 6
- Express 4 and Socket.io 4
- Supabase Postgres through `@supabase/supabase-js`
- Node's built-in test runner with real Socket.io test clients

## Completed work

- **Bronze:** echo/broadcast chat, live connection counts, server-owned sender names, one React socket connection, named listeners, and complete cleanup.
- **Silver:** General, Technology, and Gaming rooms; custom rooms; room switching; per-room counts; scoped chat and notices; server validation; and four-client isolation tests.
- **Gold:** save-before-broadcast storage, latest 50 messages in chronological order, server timestamps, reconnect-safe history merging, UUID deduplication, failure handling, SQL schema, and server-only credentials.
- **Bonus:** debounced typing indicators scoped to the current room and cleared on pause, send, room switch, or disconnect.

## Install and configure

Requirements: Node.js 20 or newer and a Supabase project.

### 1. Create the Supabase table

Open the Supabase SQL Editor and run [`server/schema.sql`](server/schema.sql). It creates `public.messages`, validates the stored fields, adds the `(room, created_at)` history index, enables row-level security, and removes direct client access. The server uses the secret key and is the only database writer.

### 2. Configure the server

```bash
cd server
cp .env.example .env
```

Set these values in `server/.env`:

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SECRET_KEY` | Server-only secret/service-role key; never use in the client |
| `CORS_ORIGINS` | Comma-separated allowed client origins; defaults to `http://localhost:5173` |
| `PORT` | Server port; use `3001` |

### 3. Install and run both applications

Terminal 1:

```bash
cd server
npm install
npm run dev
```

Terminal 2:

```bash
cd client
npm install
npm run dev
```

Open `http://localhost:5173`. Open a second tab or window to test live chat. The client uses `http://localhost:3001` by default; an alternate backend may be supplied as `VITE_SERVER_URL` at build time.

## Socket.io event protocol

| Event | Direction | Payload | Purpose |
| --- | --- | --- | --- |
| `hello` | client → server | display-name string | Validate and attach a display name to `socket.data`; messages never trust a client-supplied sender. |
| `join_room` | client → server | room-name string | Validate the room, leave the prior room, join the new room, and request its history. |
| `room_history` | server → one client | `{ room, messages[] }` | Deliver at most 50 stored messages in chronological order only to the joining client. |
| `chat` | client → server | `{ id, text }` | Submit an idempotent UUID and message text for validation and storage. |
| `chat` | server → room | `{ id, room, name, text, createdAt }` | Broadcast the saved, server-authored message only after database success. |
| `count` | server → clients | `{ total, rooms: [{ name, count }] }` | Report the live total and adapter-derived count for each room. |
| `notice` | server → client/room | `{ id, type, room, text, createdAt }` | Report joins, leaves, self-status, validation problems, and storage failures. |
| `typing` | client → server | no payload | Mark the current socket as typing in its active room. |
| `typing` | server → room peers | `{ room, name, socketId }` | Show the server-owned name to other users in the same room only. |
| `stop_typing` | client → server | no payload | Clear the sender's typing state. |
| `stop_typing` | server → room peers | `{ room, name, socketId }` | Clear the indicator on pause, send, switch, or disconnect. |

## How a message travels

The flow starts in [`client/src/App.jsx`](client/src/App.jsx). After the user chooses a display name, the client sends `hello`; the server validates that name and stores it in `socket.data.name`. When the user selects a room, `join_room` makes the server leave the previous Socket.io room, join the requested one, and query the latest 50 rows for that room. It returns those rows only to that socket with `room_history`. The client merges history and live messages by ID and timestamp, so a live `chat` arriving during the history query is neither lost nor duplicated.

Submitting the composer creates a UUID and sends `chat` with only that ID and the text. In [`server/index.js`](server/index.js), the server validates the text, ignores any duplicate UUID, reads the sender and room from `socket.data`, and attaches an ISO timestamp. [`server/lib/message-store.js`](server/lib/message-store.js) inserts the row into Supabase. Only after that insert succeeds does `io.to(room).emit('chat', ...)` broadcast the saved message. A database failure produces an error `notice` only for the sender, so the interface never displays an unsaved message as successful. Meanwhile, `typing` and `stop_typing` travel only to peers in the active room, while `count` reports total and per-room presence. React removes every named listener and disconnects the socket during cleanup, preventing duplicate connections and messages.

## Why the socket uses `useRef`

The socket belongs in `useRef`, not state, because the component needs the same mutable Socket.io instance across renders without causing a new render whenever that object changes. The effect creates exactly one connection and registers named listener functions. Its cleanup removes those listeners, clears the typing timeout, disconnects the socket, and clears the ref. This prevents duplicate messages during React development remounts and abandoned connections after unmounting.

## Testing

Run the server integration suite:

```bash
cd server
npm test
```

Run the production client build and dependency audits:

```bash
cd client
npm run build
npm audit

cd ../server
npm audit
```

Actual results on December 19, 2026:

- 5/5 integration tests passed.
- Two-client broadcast, connection/disconnection counts, and server-owned names passed.
- Four clients split across two rooms showed no message leakage; switching and join/leave notices passed.
- Duplicate messages were ignored; chronological history survived a complete test-server restart.
- Database failures produced an error and no false-success broadcast.
- Typing stayed room-scoped and cleared on stop, send, switch, and disconnect.
- Client production build passed with Vite 6.4.6.
- Client and server `npm audit` both reported 0 vulnerabilities after upgrading the starter's Vite version.

The automated persistence test uses the same message-store interface with an isolated temporary file so it is deterministic and does not modify shared Supabase data. A final live Supabase check requires applying `server/schema.sql` to the configured project, then repeating the refresh/restart test locally.

## Validation and security notes

- Names: 1–40 characters.
- Rooms: 1–32 letters, numbers, spaces, dashes, or underscores; matching is case-insensitive.
- Messages: 1–500 non-whitespace characters.
- The browser never receives the Supabase secret.
- `.env`, `node_modules`, build output, logs, and coverage are ignored.
- Direct anonymous/authenticated access to `messages` is revoked by the schema.
- `DATABASE_MODE` and `DATABASE_FILE` exist only for isolated automated tests; normal development uses Supabase.
