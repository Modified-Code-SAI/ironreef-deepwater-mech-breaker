import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_ROOT = path.resolve(__dirname, 'assets');
const ASSET_COPY_DIRS = ['models', 'textures', 'sprites', 'vistas', 'portraits', 'audio', 'hdri', 'story'];

const MIME_TYPES = {
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ktx2': 'image/ktx2',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.bin': 'application/octet-stream',
  '.hdr': 'application/octet-stream',
};

function copyDirRecursive(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(src, dst);
    } else if (entry.isFile() && !/\.(blend\d*|fbx|psd|xcf|kra)$/i.test(entry.name)) {
      fs.copyFileSync(src, dst);
    }
  }
}

function ironreefAssetsPlugin() {
  return {
    name: 'ironreef-assets-plugin',
    configureServer(server) {
      server.middlewares.use('/assets', (req, res, next) => {
        const cleanUrl = (req.url || '/').split('?')[0].split('#')[0];
        let rel = '';
        try {
          rel = decodeURIComponent(cleanUrl).replace(/^\/+/, '');
        } catch {
          res.statusCode = 400;
          res.end('Bad Request');
          return;
        }
        if (rel.includes('\0') || rel.includes('\\')) {
          res.statusCode = 400;
          res.end('Bad Request');
          return;
        }
        const resolved = path.resolve(ASSETS_ROOT, rel);
        if (!resolved.startsWith(ASSETS_ROOT + path.sep) && resolved !== ASSETS_ROOT) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          const realAsset = fs.realpathSync(resolved);
          const realRoot = fs.realpathSync(ASSETS_ROOT);
          if (!realAsset.startsWith(realRoot + path.sep) && realAsset !== realRoot) {
            res.statusCode = 403;
            res.end('Forbidden');
            return;
          }
          const ext = path.extname(realAsset).toLowerCase();
          res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          fs.createReadStream(realAsset).pipe(res);
          return;
        }
        next();
      });
    },
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const distAssets = path.join(distDir, 'assets');
      fs.mkdirSync(distAssets, { recursive: true });
      for (const sub of ASSET_COPY_DIRS) {
        copyDirRecursive(path.join(ASSETS_ROOT, sub), path.join(distAssets, sub));
      }
      const manifestSrc = path.join(ASSETS_ROOT, 'manifest.json');
      if (fs.existsSync(manifestSrc)) {
        fs.copyFileSync(manifestSrc, path.join(distAssets, 'manifest.json'));
      }
      const nojekyllSrc = path.resolve(__dirname, '.nojekyll');
      if (fs.existsSync(nojekyllSrc)) {
        fs.copyFileSync(nojekyllSrc, path.join(distDir, '.nojekyll'));
      } else {
        fs.writeFileSync(path.join(distDir, '.nojekyll'), '');
      }
      for (const legalFile of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
        const srcLegal = path.resolve(__dirname, legalFile);
        if (fs.existsSync(srcLegal)) fs.copyFileSync(srcLegal, path.join(distDir, legalFile));
      }
    },
  };
}

export default defineConfig({
  base: './',
  publicDir: 'public',
  plugins: [ironreefAssetsPlugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('/node_modules/three/')) return 'vendor-three';
          if (norm.includes('/node_modules/@fontsource/')) return 'vendor-fonts';
          if (norm.includes('/src/ui/')) return 'ui-shell';
          if (norm.includes('/src/audio/')) return 'audio-studio';
          if (norm.includes('/src/engine/')) return 'engine-kits';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 4173,
    strictPort: false,
  },
});
