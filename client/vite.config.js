import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/csc436-project6/' : '/',
  plugins: [react()],
  server: { host: true },
});
