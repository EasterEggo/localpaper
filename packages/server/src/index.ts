import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 3000);
const dataDir = process.env.DATA_DIR ?? path.resolve(__dirname, '../../../data');
const webDistDir = process.env.WEB_DIST_DIR ?? path.resolve(__dirname, '../../web/dist');

const { app } = createApp({ dataDir, webDistDir });

app.listen(port, () => {
  console.log(`LocalPaper self-hosted server listening on http://localhost:${port}`);
  console.log(`Data directory: ${dataDir}`);
});
