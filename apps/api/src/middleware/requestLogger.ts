import { Request, Response, NextFunction } from 'express';

interface RequestLog {
  timestamp: string;
  method: string;
  url: string;
  status: number;
  duration: number;
  ip: string;
  userAgent?: string;
  userId?: string;
  contentLength?: number;
}

// Keep last N requests in memory for monitoring
const requestLogs: RequestLog[] = [];
const MAX_LOGS = 1000;

// Metrics tracking
let totalRequests = 0;
let totalErrors = 0;
const statusCounts: Record<number, number> = {};
const methodCounts: Record<string, number> = {};
const endpointCounts: Record<string, number> = {};

/**
 * Request logging middleware
 */
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const startTime = process.hrtime();

  // Capture original end function
  const originalEnd = res.end;
  const originalJson = res.json;

  let responseBody: unknown;

  // Override json to capture response body size
  res.json = function (body: unknown) {
    responseBody = body;
    return originalJson.call(this, body);
  };

  // Override end to log when response is complete
  res.end = function (chunk?: unknown, encoding?: BufferEncoding | (() => void), callback?: () => void) {
    const diff = process.hrtime(startTime);
    const duration = diff[0] * 1000 + diff[1] / 1000000;

    const log: RequestLog = {
      timestamp: new Date().toISOString(),
      method: req.method,
      url: req.originalUrl || req.url,
      status: res.statusCode,
      duration: Math.round(duration * 100) / 100,
      ip: req.ip || req.socket?.remoteAddress || 'unknown',
      userAgent: req.headers['user-agent'],
      userId: (req as any).user?.id,
      contentLength: typeof chunk === 'string' ? chunk.length : undefined,
    };

    // Add to logs buffer
    requestLogs.push(log);
    if (requestLogs.length > MAX_LOGS) {
      requestLogs.shift();
    }

    // Update metrics
    totalRequests++;
    if (res.statusCode >= 400) {
      totalErrors++;
    }
    statusCounts[res.statusCode] = (statusCounts[res.statusCode] || 0) + 1;
    methodCounts[req.method] = (methodCounts[req.method] || 0) + 1;

    // Normalize endpoint for counting (remove IDs)
    const normalizedUrl = normalizeUrl(req.originalUrl || req.url);
    endpointCounts[normalizedUrl] = (endpointCounts[normalizedUrl] || 0) + 1;

    // Console log for development
    const statusColor = res.statusCode >= 500 ? '\x1b[31m' : res.statusCode >= 400 ? '\x1b[33m' : '\x1b[32m';
    console.log(
      `${statusColor}${req.method}\x1b[0m ${req.originalUrl} ${statusColor}${res.statusCode}\x1b[0m ${duration.toFixed(2)}ms`
    );

    // Call original end - cast to any to handle overloaded signatures
    if (typeof encoding === 'function') {
      return (originalEnd as any).call(this, chunk, encoding);
    }
    return (originalEnd as any).call(this, chunk, encoding, callback);
  };

  next();
}

/**
 * Normalize URL by replacing IDs with placeholders
 */
function normalizeUrl(url: string): string {
  return url
    .split('?')[0] // Remove query string
    .replace(/\/[a-f0-9-]{20,}/gi, '/:id') // Replace long hex/UUID IDs
    .replace(/\/\d+/g, '/:id'); // Replace numeric IDs
}

/**
 * Get request logs (most recent first)
 */
export function getRequestLogs(limit = 100): RequestLog[] {
  return requestLogs.slice(-limit).reverse();
}

/**
 * Get request metrics
 */
export function getRequestMetrics() {
  const recentLogs = requestLogs.slice(-100);
  const avgDuration =
    recentLogs.length > 0
      ? recentLogs.reduce((acc, log) => acc + log.duration, 0) / recentLogs.length
      : 0;

  return {
    total: totalRequests,
    errors: totalErrors,
    errorRate: totalRequests > 0 ? (totalErrors / totalRequests) * 100 : 0,
    avgDurationMs: Math.round(avgDuration * 100) / 100,
    byStatus: { ...statusCounts },
    byMethod: { ...methodCounts },
    topEndpoints: Object.entries(endpointCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([endpoint, count]) => ({ endpoint, count })),
  };
}

/**
 * Reset metrics (useful for testing)
 */
export function resetMetrics() {
  totalRequests = 0;
  totalErrors = 0;
  Object.keys(statusCounts).forEach((key) => delete statusCounts[Number(key)]);
  Object.keys(methodCounts).forEach((key) => delete methodCounts[key]);
  Object.keys(endpointCounts).forEach((key) => delete endpointCounts[key]);
  requestLogs.length = 0;
}
