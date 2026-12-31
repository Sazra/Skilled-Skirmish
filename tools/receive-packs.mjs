/**
 * Take one export from the Foundry page (tools/export-packs.js) and write it as pack sources.
 *
 *   node tools/receive-packs.mjs https://your-foundry-host
 *
 * The argument is the origin of the Foundry server; only that page is accepted.
 */
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePackSources } from './pack-sources.mjs';

const PORT = 8765;
const origin = process.argv[2];
if (!/^https?:\/\/[^/]+$/.test(origin ?? '')) {
  console.error('Usage: node tools/receive-packs.mjs https://your-foundry-host');
  process.exit(1);
}
const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'packs-src');

const server = createServer((request, response) => {
  const cors = {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Private-Network': 'true',
  };
  if (request.headers.origin !== origin) return response.writeHead(403).end();
  if (request.method === 'OPTIONS') return response.writeHead(204, cors).end();
  if (request.method !== 'POST') return response.writeHead(405, cors).end();
  const chunks = [];
  request.on('data', chunk => chunks.push(chunk));
  request.on('end', async () => {
    try {
      const written = await writePackSources(target, JSON.parse(Buffer.concat(chunks).toString('utf8')));
      response.writeHead(200, cors).end(JSON.stringify(written));
      console.log('written', written);
    } catch (error) {
      response.writeHead(500, cors).end(error.message);
      console.error(error);
      process.exitCode = 1;
    }
    server.close();
  });
});
server.listen(PORT, '127.0.0.1', () => console.log(`waiting for the export on port ${PORT}`));
setTimeout(() => { console.error('nothing received'); process.exit(1); }, 180_000).unref();
