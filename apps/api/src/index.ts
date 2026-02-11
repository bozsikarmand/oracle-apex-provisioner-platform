import 'dotenv/config'; // Must be first to load .env before other imports
import express from 'express';
import cors from 'cors';
import { PrismaClient } from '@prisma/client';
import { authRouter } from './routes/auth.js';
import { userRouter } from './routes/users.js';
import { tenantRouter } from './routes/tenants.js';
import { jobRouter } from './routes/jobs.js';
import { healthRouter } from './routes/health.js';
import { eventsRouter } from './routes/events.js';
import { auditRouter } from './routes/audit.js';
import { resourceRouter } from './routes/resources.js';
import { backupRouter } from './routes/backup.js';
import { apexRouter } from './routes/apex.js';
import { setupRouter } from './routes/setup.js';
import { proxmoxRouter } from './routes/proxmox.js';
import { sharedDatabaseRouter } from './routes/shared-databases.js';
import { workspaceRequestRouter } from './routes/workspace-requests.js';
import { workspaceRouter } from './routes/workspaces.js';
import { getSubdomainService } from './services/subdomain.js';
import { authenticate } from './middleware/auth.js';
import { initializeEmail } from './services/email.js';
import { apiRateLimit, authRateLimit } from './middleware/rateLimit.js';
import { requestLogger } from './middleware/requestLogger.js';

// Initialize email service
initializeEmail();

const app = express();
const prisma = new PrismaClient();

const PORT = process.env.API_PORT || 3001;
const HOST = process.env.API_HOST || '0.0.0.0';

// Middleware
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000').split(',');
app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}));
app.use(express.json());
app.use(requestLogger);

// Routes
app.use('/api/health', healthRouter);
app.use('/api/setup', apiRateLimit, setupRouter); // Setup - mostly public, no auth required
app.use('/api/auth', authRateLimit, authRouter);

// Protected routes (with rate limiting)
app.use('/api/users', authenticate, apiRateLimit, userRouter);
app.use('/api/tenants', authenticate, apiRateLimit, tenantRouter);
app.use('/api/jobs', authenticate, apiRateLimit, jobRouter);
app.use('/api/events', authenticate, eventsRouter); // SSE - no rate limit
app.use('/api/audit', authenticate, apiRateLimit, auditRouter);
app.use('/api/resources', authenticate, apiRateLimit, resourceRouter);
app.use('/api/backup', authenticate, backupRouter);
app.use('/api/apex', authenticate, apiRateLimit, apexRouter);
app.use('/api/proxmox', authenticate, apiRateLimit, proxmoxRouter);

// Shared APEX hosting routes (Phase 2)
app.use('/api/shared-databases', authenticate, apiRateLimit, sharedDatabaseRouter);
app.use('/api/workspace-requests', authenticate, apiRateLimit, workspaceRequestRouter);
app.use('/api/workspaces', authenticate, apiRateLimit, workspaceRouter);

// Traefik dynamic config endpoint (public — polled by Traefik HTTP provider)
app.get('/api/traefik/config', async (_req, res) => {
  try {
    const config = await getSubdomainService().generateTraefikConfig();
    res.json(config);
  } catch {
    res.status(500).json({ http: { routers: {}, services: {} } });
  }
});

// Error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Graceful shutdown
const shutdown = async () => {
  console.log('Shutting down...');
  await prisma.$disconnect();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

app.listen(Number(PORT), HOST, () => {
  console.log(`API server running on http://${HOST}:${PORT}`);
});

export { prisma };
