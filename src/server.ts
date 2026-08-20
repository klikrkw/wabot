import http from 'node:http';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { createSocketServer } from './socket/socket.server.js';
import { WhatsAppService } from './modules/whatsapp/whatsapp.service.js';
import { pool } from './database/client.js';
import { ensureAdmin } from './auth.js';
import { startQueueWorker, messageQueue } from './queue.js';

// Express is the single HTTP request handler. Socket.IO is attached to the
// same HTTP server. Do not use server.on('request', app), because Socket.IO
// also installs an HTTP request listener and the two handlers can both try to
// write the same response, causing ERR_HTTP_HEADERS_SENT.
const whatsapp = new WhatsAppService();
const app = createApp(whatsapp);
const server = http.createServer(app);
const io = createSocketServer(server);
whatsapp.setSocketServer(io);
const queueWorker = startQueueWorker(whatsapp);

server.listen(env.PORT, async () => {
  try {
    await ensureAdmin(env.ADMIN_USERNAME, env.ADMIN_PASSWORD);
    console.log(`WhatsApp Bot running at http://localhost:${env.PORT}`);
    console.log(`Default admin: ${env.ADMIN_USERNAME}`);
    await whatsapp.initialize();
  } catch (error) {
    console.error('Startup error:', error);
    await shutdown();
  }
});

const shutdown = async () => {
  try {
    await queueWorker.close();
    await messageQueue.close();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await pool.end();
  } finally {
    process.exit(0);
  }
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
