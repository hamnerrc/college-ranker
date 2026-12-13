import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build` inlines code, styles and data into one dist/index.html that
// opens by double-clicking, with no server.
export default defineConfig({ plugins: [viteSingleFile()] });
