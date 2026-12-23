import { Router } from 'express';
import { askRouter } from './ask.route.js';
import { authRouter } from './auth.route.js';
import { chatRouter } from './chat.route.js';
import { healthRouter } from './health.route.js';
import { matchesRouter } from './matches.route.js';
import { predictionsRouter } from './predictions.route.js';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/matches', matchesRouter);
apiRouter.use('/matches', predictionsRouter);
apiRouter.use('/matches', chatRouter);
apiRouter.use('/matches', askRouter);
