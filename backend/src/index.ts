import { createServer } from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { disconnectPrisma } from './lib/prisma.js';
import { disconnectRedis, redis } from './lib/redis.js';
import { startDemoSimulator, stopDemoSimulator } from './services/simulator.js';
import { createWebSocketServer } from './ws/server.js';

const app = createApp();
const server = createServer(app);
const wsHub = createWebSocketServer(server);

let isShuttingDown = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info('Graceful shutdown initiated', { signal });

  const forceExitTimer = setTimeout(() => {
    logger.warn('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  try {
    stopDemoSimulator();
    await wsHub.close();
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve();
      });
    });
    await Promise.allSettled([disconnectRedis(), disconnectPrisma()]);
    logger.info('Shutdown complete');
    process.exit(0);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('Error during shutdown', { error: message });
    process.exit(1);
  }
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

server.listen(env.PORT, () => {
  logger.info('Krikbuzz Live backend listening', {
    port: env.PORT,
    env: env.NODE_ENV,
    wsPath: '/ws',
  });

  if (redis.status === 'wait') {
    void redis.connect().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn('Redis unavailable at startup; continuing with local event bus', {
        error: message,
      });
    });
  }

  startDemoSimulator();
});
