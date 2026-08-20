import 'dotenv/config';
import { z } from 'zod';
const schema = z.object({
  NODE_ENV: z.enum(['development','test','production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1),
  LOG_LEVEL: z.string().default('info'),
  SESSION_ID: z.string().default('default'),
  AUTO_REPLY_ENABLED: z.coerce.boolean().default(false),
  AUTO_REPLY_TEXT: z.string().default('Halo 👋 pesan Anda sudah diterima.'),
  ADMIN_USERNAME: z.string().default('admin'),
  ADMIN_PASSWORD: z.string().min(8).default('admin12345'),
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().int().positive().default(6379),
  REDIS_PASSWORD: z.string().optional(),
  QUEUE_CONCURRENCY: z.coerce.number().int().positive().default(2),
});
export const env = schema.parse(process.env);
