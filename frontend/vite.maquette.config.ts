// Construit les graphes Recharts de la maquette refonte-interface (script autonome, hors appli).
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: '../docs/maquettes/refonte-interface/rc',
    emptyOutDir: true,
    lib: { entry: 'src/banc/graphesMaquette.tsx', formats: ['iife'], name: 'GraphesMaquette', fileName: () => 'graphes.js' },
  },
})
