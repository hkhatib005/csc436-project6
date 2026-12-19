import { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';

// THE ECHO CHAMBER - full instructions on the In-Class 24 sheet.
// Open this app in TWO windows side by side. That is the whole point.
const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? 'http://localhost:3001';

export default function App() {
  const socketRef = useRef(null);
  const [connected, setConnected] = useState(false);
  const [count, setCount] = useState(0);
  const [messages, setMessages] = useState([]);
  const [name, setName] = useState('');
  const [activeName, setActiveName] = useState('');
  const [text, setText] = useState('');

  useEffect(() => {
    const socket = io(SERVER_URL);
    socketRef.current = socket;

    const handleConnect = () => setConnected(true);
    const handleDisconnect = () => setConnected(false);
    const handleCount = value => setCount(value);
    const handleChat = message => setMessages(current => [...current, message]);

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('count', handleCount);
    socket.on('chat', handleChat);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('count', handleCount);
      socket.off('chat', handleChat);
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  function introduce(event) {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    socketRef.current?.emit('hello', cleanName);
    setActiveName(cleanName);
  }

  function send() {
    if (!text.trim() || !activeName) return;
    socketRef.current?.emit('chat', text);
    setText('');
  }

  return (
    <div>
      <h1>The Echo Chamber</h1>
      <p>
        <span className={connected ? 'dot on' : 'dot'} />
        {connected ? 'connected' : 'disconnected'}
        <span className="muted"> · {count} connected</span>
      </p>
      {!activeName ? (
        <form className="card" onSubmit={introduce}>
          <label htmlFor="display-name">Choose a display name</label>
          <div className="row">
            <input id="display-name" value={name} onChange={e => setName(e.target.value)}
                   maxLength={40} autoComplete="nickname" placeholder="Your name" />
            <button type="submit" disabled={!connected || !name.trim()}>Join chat</button>
          </div>
        </form>
      ) : (
      <div className="card">
        <p className="muted">Chatting as <strong>{activeName}</strong></p>
        <div className="row">
          <input aria-label="Message" value={text} onChange={e => setText(e.target.value)}
                 onKeyDown={e => e.key === 'Enter' && send()} maxLength={500}
                 placeholder="Say something" />
          <button onClick={send} disabled={!connected || !text.trim()}>Send</button>
        </div>
        <ul>
          {messages.map(message => (
            <li key={message.id}><strong>{message.name}:</strong> {message.text}</li>
          ))}
        </ul>
      </div>
      )}
    </div>
  );
}
