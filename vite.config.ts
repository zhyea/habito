import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  // Chrome 扩展以 chrome-extension:// 协议加载，资源必须用相对路径
  base: './',
  plugins: [vue()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome114',
    rollupOptions: {
      input: { newtab: 'newtab.html' },
    },
  },
})
