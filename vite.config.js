import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      input: ['index.html', 'privacy/index.html', 'orders/index.html', 'guide/index.html'],
    },
  },
});
