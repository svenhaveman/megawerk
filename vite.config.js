import react from '@vitejs/plugin-react';
import laravel from 'laravel-vite-plugin';
import { readdirSync, readFileSync } from 'node:fs';
import {
    defineConfig
} from 'vite';
import tailwindcss from "@tailwindcss/vite";

// Meet's background blur runs MediaPipe in the browser. Its WebAssembly and the segmentation model are served by
// MegaWerk itself (build/mediapipe/), not fetched from a CDN, so nothing about a call reaches a third party.
function mediapipe() {
    const wasm = 'node_modules/@mediapipe/tasks-vision/wasm';

    return {
        name: 'megawerk-mediapipe',
        apply: 'build',
        generateBundle() {
            // Only the browser build needs them, not the server-side rendering one.
            if (this.environment?.config.build.ssr) return;
            for (const file of readdirSync(wasm)) {
                this.emitFile({ type: 'asset', fileName: `mediapipe/${file}`, source: readFileSync(`${wasm}/${file}`) });
            }
            this.emitFile({ type: 'asset', fileName: 'mediapipe/selfie_segmenter.tflite', source: readFileSync('resources/meet/selfie_segmenter.tflite') });
        },
    };
}

export default defineConfig({
    plugins: [
        laravel({
            input: ['resources/css/app.css', 'resources/js/app.tsx'],
            ssr: 'resources/js/ssr.jsx',
            refresh: true,
        }),
        react(),
        tailwindcss(),
        mediapipe(),
    ],
    esbuild: {
        jsx: 'automatic',
    },
    build: {
        rollupOptions: {
            output: {
                // Meet's media libraries in a chunk of their own: shared by the meeting page and the blur it loads later,
                // which otherwise folds the page into an unnamed chunk the manifest can't find.
                manualChunks: (id) => (/node_modules\/(livekit-client|@livekit)\//.test(id) ? 'livekit' : undefined),
            },
        },
    },
});
