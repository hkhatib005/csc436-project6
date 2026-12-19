# In-Class 24 Starter: The Echo Chamber
Two folders, two installs:
1. server/: npm install, npm run dev (port 3001)
2. client/: npm install, npm run dev, open in TWO browser windows
Work the numbered TODOs across both sides: echo first, then broadcast, count, names.
Sessions 25 (rooms) and 26 (shared canvas) continue on this server.

## Bronze lifecycle answer

The socket belongs in `useRef`, not state, because the component needs to keep the same mutable Socket.io instance across renders without rendering again whenever that object changes. The effect creates exactly one connection and registers named listener functions. Its cleanup removes those listeners, disconnects the socket, and clears the ref. This prevents duplicate messages during React development remounts and prevents abandoned connections after the component unmounts.
