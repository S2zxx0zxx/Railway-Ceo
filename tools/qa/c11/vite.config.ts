import {defineConfig} from 'vite';
import {resolve} from 'node:path';
export default defineConfig({root:resolve('tools/qa/c11'),base:'./',publicDir:false,build:{outDir:resolve('c11-qa-dist'),emptyOutDir:true,target:'esnext'}});
