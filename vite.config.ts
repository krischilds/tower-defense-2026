import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig(({ mode }) => ({
  plugins: [vue()],
  define: {
    __BUILD_NAME__: JSON.stringify(mode.charAt(0).toUpperCase() + mode.slice(1)),
    __BUILD_TIMESTAMP__: JSON.stringify(new Date().toISOString()),
  },
  build: { chunkSizeWarningLimit: 2000 },
  test: { include: ['tests/**/*.test.ts'] },
}));
