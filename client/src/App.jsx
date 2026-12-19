import { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';

// THE ECHO CHAMBER - full instructions on the In-Class 24 sheet.
// Open this app in TWO windows side by side. That is the whole point.
const SERVER_URL = 'http://localhost:3001';

export default function App() {
  const socketRef = useRef(null);
  const [connected, setConnected] = useState(false);
  const [count, setCount] = useState(0);
  const [messages, setMessages] = useState([]);
  const [name, setName] = useState('');
  const [text, setText] = useState('');

  useEffect(() => {
    const socket = io(SERVER_URL);
    socketRef.current = socket;

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));

    // TODO 3: listen for 'count' -> setCount.
    // TODO 1/2: listen for 'chat' -> append to messages
    //           (use the functional form: setMessages(m => [...m, msg])).

    return () => socket.disconnect();
  }, []);

  // TODO 4: a small name form; on submit, emit 'hello' with the name.

  function send() {
    if (!text) return;
    // TODO 1: emit 'chat' with the text, then clear the input.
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
      <div className="card">
        <input value={text} onChange={e => setText(e.target.value)}
               onKeyDown={e => e.key === 'Enter' && send()} placeholder="Say something" />
        <button onClick={send}>Send</button>
        <ul>
          {messages.map((m, i) => (
            <li key={i}><strong>{m.name ?? 'anon'}:</strong> {m.text ?? String(m)}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
