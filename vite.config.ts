import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
// Root configuration for repository tests; application builds use vite.railway.config.ts.
export default defineConfig({plugins:[react()]});
