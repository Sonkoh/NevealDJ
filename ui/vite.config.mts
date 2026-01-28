import { defineConfig } from 'vite';
import path from 'node:path';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react({ fastRefresh: false })],
  base: './',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    commonjsOptions: {
      transformMixedEsModules: true,
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/scheduler/') ||
            id.includes('/use-sync-external-store/')
          ) {
            return 'react-core';
          }
          if (id.includes('primereact') || id.includes('primeicons')) return 'prime-vendor';
          if (
            id.includes('react-timeline-editor') ||
            id.includes('react-virtualized') ||
            id.includes('framework-utils') ||
            id.includes('interactjs')
          ) {
            return 'timeline-vendor';
          }
          return 'vendor';
        },
      },
    },
  },
  optimizeDeps: {
    include: [
      '@xzdarcy/react-timeline-editor',
      'react',
      'react-dom',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'react-virtualized',
      'use-sync-external-store',
      'framework-utils',
      'interactjs',
    ],
  },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: [
      { find: /^react$/, replacement: path.resolve(__dirname, 'node_modules/react/index.js') },
      { find: /^react-dom$/, replacement: path.resolve(__dirname, 'node_modules/react-dom/index.js') },
      {
        find: /^react\/jsx-runtime$/,
        replacement: path.resolve(__dirname, 'node_modules/react/jsx-runtime.js'),
      },
      {
        find: /^react\/jsx-dev-runtime$/,
        replacement: path.resolve(__dirname, 'node_modules/react/jsx-dev-runtime.js'),
      },
      {
        find: /^react-virtualized$/,
        replacement: path.resolve(
          __dirname,
          'node_modules/react-virtualized/dist/commonjs/index.js',
        ),
      },
    ],
  }
});
