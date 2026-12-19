import { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';

const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? 'http://localhost:3001';
const DEFAULT_ROOMS = ['General', 'Technology', 'Gaming'];

function readSession(key, fallback) {
  try {
    return sessionStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function timeLabel(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

function mergeTimeline(current, incoming) {
  const byId = new Map(current.map(item => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
}

export default function App() {
  const initialName = readSession('echo-name', '');
  const initialRoom = readSession('echo-room', 'General');
  const socketRef = useRef(null);
  const typingTimerRef = useRef(null);
  const nameRef = useRef(initialName);
  const roomRef = useRef(initialRoom);

  const [connected, setConnected] = useState(false);
  const [connectionSummary, setConnectionSummary] = useState({
    total: 0,
    rooms: DEFAULT_ROOMS.map(name => ({ name, count: 0 })),
  });
  const [timeline, setTimeline] = useState([]);
  const [name, setName] = useState(initialName);
  const [activeName, setActiveName] = useState(initialName);
  const [activeRoom, setActiveRoom] = useState(initialRoom);
  const [customRoom, setCustomRoom] = useState('');
  const [text, setText] = useState('');
  const [typingUsers, setTypingUsers] = useState({});
  const [error, setError] = useState('');

  useEffect(() => {
    const socket = io(SERVER_URL, { reconnection: true });
    socketRef.current = socket;

    const handleConnect = () => {
      setConnected(true);
      if (nameRef.current) {
        socket.emit('hello', nameRef.current);
        socket.emit('join_room', roomRef.current);
      }
    };
    const handleDisconnect = () => setConnected(false);
    const handleCount = summary => setConnectionSummary(summary);
    const handleChat = message => {
      if (message.room !== roomRef.current) return;
      setTimeline(current => mergeTimeline(current, [{ ...message, kind: 'message' }]));
    };
    const handleHistory = payload => {
      if (payload.room !== roomRef.current) return;
      const history = payload.messages.map(message => ({ ...message, kind: 'message' }));
      setTimeline(current => mergeTimeline(current, history));
    };
    const handleNotice = item => {
      if (item.type === 'error') {
        setError(item.text);
        return;
      }
      if (item.room !== roomRef.current) return;
      setTimeline(current => [...current, { ...item, kind: 'notice' }]);
    };
    const handleTyping = item => {
      if (item.room !== roomRef.current) return;
      setTypingUsers(current => ({ ...current, [item.socketId]: item.name }));
    };
    const handleStopTyping = item => {
      setTypingUsers(current => {
        const next = { ...current };
        delete next[item.socketId];
        return next;
      });
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('count', handleCount);
    socket.on('chat', handleChat);
    socket.on('room_history', handleHistory);
    socket.on('notice', handleNotice);
    socket.on('typing', handleTyping);
    socket.on('stop_typing', handleStopTyping);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('count', handleCount);
      socket.off('chat', handleChat);
      socket.off('room_history', handleHistory);
      socket.off('notice', handleNotice);
      socket.off('typing', handleTyping);
      socket.off('stop_typing', handleStopTyping);
      clearTimeout(typingTimerRef.current);
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  const rooms = useMemo(() => {
    const names = new Set([
      ...DEFAULT_ROOMS,
      ...connectionSummary.rooms.map(room => room.name),
      activeRoom,
    ]);
    return [...names].map(roomName => ({
      name: roomName,
      count: connectionSummary.rooms.find(room => room.name === roomName)?.count ?? 0,
    }));
  }, [activeRoom, connectionSummary.rooms]);

  function introduce(event) {
    event.preventDefault();
    const cleanName = name.trim().replace(/\s+/g, ' ');
    if (!cleanName || cleanName.length > 40) {
      setError('Choose a display name between 1 and 40 characters.');
      return;
    }
    nameRef.current = cleanName;
    setActiveName(cleanName);
    setName(cleanName);
    setError('');
    sessionStorage.setItem('echo-name', cleanName);
    socketRef.current?.emit('hello', cleanName);
    socketRef.current?.emit('join_room', roomRef.current);
  }

  function switchRoom(nextRoom) {
    if (!nextRoom || nextRoom === roomRef.current) return;
    roomRef.current = nextRoom;
    setActiveRoom(nextRoom);
    setTimeline([]);
    setTypingUsers({});
    clearTimeout(typingTimerRef.current);
    socketRef.current?.emit('stop_typing');
    setError('');
    sessionStorage.setItem('echo-room', nextRoom);
    socketRef.current?.emit('join_room', nextRoom);
  }

  function joinCustomRoom(event) {
    event.preventDefault();
    const nextRoom = customRoom.trim().replace(/\s+/g, ' ');
    if (!/^[A-Za-z0-9][A-Za-z0-9 _-]{0,31}$/.test(nextRoom)) {
      setError('Room names use 1–32 letters, numbers, spaces, dashes, or underscores.');
      return;
    }
    setCustomRoom('');
    switchRoom(nextRoom);
  }

  function send(event) {
    event.preventDefault();
    const content = text.trim();
    if (!content || !activeName) return;
    socketRef.current?.emit('chat', { id: crypto.randomUUID(), text: content });
    socketRef.current?.emit('stop_typing');
    clearTimeout(typingTimerRef.current);
    setText('');
    setError('');
  }

  if (!activeName) {
    return (
      <main className="onboarding-shell">
        <section className="onboarding-story" aria-label="Echo Chamber introduction">
          <div className="brand brand-light"><span className="brand-mark">EC</span> Echo Chamber</div>
          <div>
            <p className="eyebrow">Real-time conversation</p>
            <h1>A calmer place<br />to talk together.</h1>
            <p className="story-copy">Join focused rooms, see who is present, and keep every conversation moving live.</p>
          </div>
          <p className="story-foot">CSC 436 · Real-Time Capstone</p>
        </section>
        <section className="onboarding-form-wrap">
          <form className="onboarding-form" onSubmit={introduce}>
            <span className={`status-pill ${connected ? 'online' : ''}`}>
              <span aria-hidden="true" /> {connected ? 'Server online' : 'Connecting'}
            </span>
            <p className="eyebrow">Welcome</p>
            <h2>Choose your display name</h2>
            <p>This is how other people will recognize you in the room.</p>
            <label htmlFor="display-name">Display name</label>
            <input
              id="display-name"
              value={name}
              onChange={event => setName(event.target.value)}
              maxLength={40}
              autoComplete="nickname"
              autoFocus
              placeholder="e.g. Maya Chen"
            />
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="primary-button" type="submit">Enter Echo Chamber</button>
            <p className="privacy-note">Your name is saved only in this browser tab.</p>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">EC</span> Echo Chamber</div>
        <div className="sidebar-heading">
          <span>Rooms</span>
          <span className="total-count">{connectionSummary.total} online</span>
        </div>
        <nav className="room-list" aria-label="Chat rooms">
          {rooms.map(room => (
            <button
              key={room.name}
              className={room.name === activeRoom ? 'room-button active' : 'room-button'}
              onClick={() => switchRoom(room.name)}
              aria-current={room.name === activeRoom ? 'page' : undefined}
            >
              <span><span className="room-symbol" aria-hidden="true">#</span>{room.name}</span>
              <span className="room-count" aria-label={`${room.count} online`}>{room.count}</span>
            </button>
          ))}
        </nav>
        <form className="custom-room-form" onSubmit={joinCustomRoom}>
          <label htmlFor="custom-room">Join another room</label>
          <div>
            <input
              id="custom-room"
              value={customRoom}
              onChange={event => setCustomRoom(event.target.value)}
              maxLength={32}
              placeholder="Room name"
            />
            <button type="submit" aria-label="Join room">Join</button>
          </div>
        </form>
        <div className="profile-card">
          <span className="avatar" aria-hidden="true">{activeName.slice(0, 1).toUpperCase()}</span>
          <span><strong>{activeName}</strong><small>{connected ? 'Connected' : 'Reconnecting'}</small></span>
          <span className={`connection-dot ${connected ? 'online' : ''}`} aria-label={connected ? 'Connected' : 'Disconnected'} />
        </div>
      </aside>

      <section className="chat-panel" aria-label={`${activeRoom} chat room`}>
        <header className="chat-header">
          <div>
            <p className="eyebrow">Current room</p>
            <h1><span aria-hidden="true">#</span> {activeRoom}</h1>
          </div>
          <div className="presence-summary">
            <span className={`connection-dot ${connected ? 'online' : ''}`} aria-hidden="true" />
            {rooms.find(room => room.name === activeRoom)?.count ?? 0} in this room
          </div>
        </header>

        <div className="message-list" aria-live="polite" aria-relevant="additions">
          {timeline.length === 0 ? (
            <div className="empty-state">
              <span className="empty-icon" aria-hidden="true">#</span>
              <h2>Welcome to {activeRoom}</h2>
              <p>Start the conversation. Everyone in this room will see your message instantly.</p>
            </div>
          ) : timeline.map(item => item.kind === 'notice' ? (
            <p className="notice" key={item.id}>{item.text} <time>{timeLabel(item.createdAt)}</time></p>
          ) : (
            <article className="message" key={item.id}>
              <span className="avatar message-avatar" aria-hidden="true">{item.name.slice(0, 1).toUpperCase()}</span>
              <div>
                <header><strong>{item.name}</strong><time dateTime={item.createdAt}>{timeLabel(item.createdAt)}</time></header>
                <p>{item.text}</p>
              </div>
            </article>
          ))}
        </div>

        <footer className="composer-wrap">
          {error && <p className="form-error composer-error" role="alert">{error}</p>}
          <form className="composer" onSubmit={send}>
            <label className="sr-only" htmlFor="message">Message {activeRoom}</label>
            <textarea
              id="message"
              value={text}
              onChange={event => {
                const nextText = event.target.value;
                setText(nextText);
                clearTimeout(typingTimerRef.current);
                if (nextText.trim()) {
                  socketRef.current?.emit('typing');
                  typingTimerRef.current = setTimeout(
                    () => socketRef.current?.emit('stop_typing'),
                    1000,
                  );
                } else {
                  socketRef.current?.emit('stop_typing');
                }
              }}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  send(event);
                }
              }}
              maxLength={500}
              rows={1}
              placeholder={`Message #${activeRoom}`}
            />
            <span className="character-count">{text.length}/500</span>
            <button className="send-button" type="submit" disabled={!connected || !text.trim()}>Send</button>
          </form>
          <p className="typing-indicator" aria-live="polite">
            {Object.values(typingUsers).length > 0
              ? `${Object.values(typingUsers).join(', ')} ${Object.values(typingUsers).length === 1 ? 'is' : 'are'} typing…`
              : '\u00a0'}
          </p>
        </footer>
      </section>
    </main>
  );
}
