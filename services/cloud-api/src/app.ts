import Fastify from 'fastify';
import cors from '@fastify/cors';
import type { SqliteDb } from './db/client.js';
import { registerRoutes } from './routes/register.js';

export async function buildApp(db: SqliteDb) {
  const app = Fastify({
    logger: process.env.LOG_LEVEL ? { level: process.env.LOG_LEVEL } : false,
    genReqId: () => `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
  });

  await app.register(cors, { origin: true });
  await registerRoutes(app, db);
  return app;
}
