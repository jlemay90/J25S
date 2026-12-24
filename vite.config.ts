import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  const wasmRoot=path.resolve(import.meta.dirname,'node_modules/@mediapipe/tasks-genai/wasm');
  const wasmFiles=fs.existsSync(wasmRoot)?fs.readdirSync(wasmRoot).filter(name=>
    /^genai_wasm(?:_module|_nosimd)?_internal\.(?:wasm|js)$/.test(name)):[];
  if(!wasmFiles.some(name=>name.endsWith('.wasm')))
    throw new Error('Bundled MediaPipe WASM runtime unavailable. Install project dependencies.');
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name:'j-phone-local-gemma',
        configureServer(server) {
          server.middlewares.use('/gemma-wasm',(req,res,next)=>{
            const name=(req.url||'').split('?')[0].slice(1);
            if(!wasmFiles.includes(name) || req.method!=='GET')return next();
            res.setHeader('Content-Type',name.endsWith('.js')?'text/javascript':'application/wasm');
            fs.createReadStream(path.join(wasmRoot,name)).on('error',next).pipe(res);
          });
        },
        generateBundle(){
          for(const name of wasmFiles)this.emitFile({type:'asset',fileName:'gemma-wasm/'+name,
            source:fs.readFileSync(path.join(wasmRoot,name))});
        },
      },
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png', 'manifest.webmanifest'],
        manifest: false,
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          navigateFallback: null,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern:({url,sameOrigin})=>sameOrigin && !url.search &&
                /^\/gemma-wasm\/genai_wasm(?:_module|_nosimd)?_internal\.(?:wasm|js)$/.test(url.pathname),
              handler:'CacheFirst',
              options:{cacheName:'j-phone-agent-gemma-0.10.30',cacheableResponse:{statuses:[200]}},
            },
            {
              urlPattern: ({request, url}) =>
                request.mode === 'navigate' && !url.pathname.startsWith('/api/'),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'pages-cache',
                networkTimeoutSeconds: 4,
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
