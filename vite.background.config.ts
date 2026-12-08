import { defineConfig } from 'vite'

/**
 * 后台单独构建。
 *
 * MV3 service worker 里动态 import 相对 chunk 会失败，所以必须 inlineDynamicImports
 * ——而 rollup 只允许单入口时开启，无法和主入口放在同一次构建里，只能拆成两次。
 * emptyOutDir 必须关掉，否则会把主构建产物清空。
 */
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'chrome114',
    rollupOptions: {
      input: { background: 'src/background.ts' },
      output: {
        entryFileNames: 'background.js',
        inlineDynamicImports: true,
      },
    },
  },
})
