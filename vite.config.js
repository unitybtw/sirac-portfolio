import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Build stamp shown in the footer.
let buildHash = ''
try {
  buildHash = execSync('git rev-parse --short HEAD', { cwd: __dirname }).toString().trim()
} catch {
  buildHash = ''
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.VITE_BUILD_HASH': JSON.stringify(buildHash),
    'import.meta.env.VITE_BUILD_TIME': JSON.stringify(new Date().toISOString()),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  base: '/',
  build: {
    target: 'es2020',
    minify: 'terser',
    cssMinify: true,
    sourcemap: false,
    reportCompressedSize: false,
    // Küçük ikonları inline'la: HTTP isteği + scroll'da geç yüklenme takılması azalır
    assetsInlineLimit: 4096,
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
        passes: 2,
      },
      format: { comments: false },
    },
    // Raise the warning threshold — vendor-three is intentionally large
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            // 3D rendering — largest chunk, keep isolated
            if (
              id.includes('three') ||
              id.includes('@react-three') ||
              id.includes('@react-spring') ||
              id.includes('troika-three-text') ||
              id.includes('three-stdlib')
            ) {
              return 'vendor-three';
            }
            // Animation library — second largest, split from app
            if (id.includes('framer-motion')) {
              return 'vendor-motion';
            }
            // i18n — moderate size, rarely changes
            if (id.includes('i18next') || id.includes('react-i18next')) {
              return 'vendor-i18n';
            }
            // Smooth scroll
            if (id.includes('lenis')) {
              return 'vendor-lenis';
            }
            // UI Icons
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            // Remaining react runtime
            if (id.includes('react') || id.includes('react-dom')) {
              return 'vendor-react';
            }
          }
        }
      }
    }
  }
})
