import { defineConfig } from 'vite'

export default defineConfig({
    base: '',  // Use empty string for relative paths (e.g. "assets/index.js")
    build: {
        outDir: 'dist',
        // Inside the stylesheet, which the screen waits for, every font would be
        // read, not only those the text needs
        assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
    },
    server: {
        proxy: {
            '/api': {
                target: 'http://localhost:3000',
                changeOrigin: true,
                secure: false,
            }
        }
    }
})
