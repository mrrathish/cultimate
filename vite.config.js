import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const backend = process.env.CULTIMATE_BACKEND || 'http://127.0.0.1:8080';
const proxy = Object.fromEntries(['/api','/healthz','/studio','/legacy','/static'].map(path => [path,{target:backend,ws:path==='/api',changeOrigin:false}]));
export default defineConfig({root:'frontend',plugins:[react()],server:{proxy,port:5173,strictPort:true},preview:{proxy,port:4173},build:{outDir:'dist',emptyOutDir:true}});
