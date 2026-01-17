import express from 'express';
import cors from 'cors';
import { config } from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { authRouter } from './routes/auth.js';
import { userRouter } from './routes/users.js';
import { tenantRouter } from './routes/tenants.js';
import { jobRouter } from './routes/jobs.js';
import { healthRouter } from './routes/health.js';
import { authenticate } from './middleware/auth.js';

config();

const app = express();
const prisma = new PrismaClient();

const PORT = process.env.API_PORT || 3001;
const HOST = process.env.API_HOST || '0.0.0.0';

// Middleware
app.use(cors());
app.use(express.json());

// Routes
app.use('/api/health', healthRouter);
app.use('/api/auth', authRouter);

// Protected routes
app.use('/api/users', authenticate, userRouter);
app.use('/api/tenants', authenticate, tenantRouter);
app.use('/api/jobs', authenticate, jobRouter);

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
