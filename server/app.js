import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { config } from './config/env.js';
import apiRoutes from './routes/index.js';
import { gatewayWebhook } from './controllers/paymentController.js';
import { apiLimiter, deviceLimiter } from './middleware/rateLimiters.js';
import { iclockRouter } from './routes/biometricRoutes.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { rejectOperatorKeys } from './middleware/sanitize.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(
    helmet({
      // The API serves JSON/files; the SPA (if served from here) sets its own CSP-compatible assets.
      contentSecurityPolicy: config.serveClient
        ? {
            directives: {
              defaultSrc: ["'self'"],
              // Razorpay Checkout loads its script, frames and assets from razorpay.com subdomains.
              scriptSrc: ["'self'", 'https://checkout.razorpay.com', 'https://*.razorpay.com'],
              frameSrc: ["'self'", 'https://*.razorpay.com'],
              connectSrc: ["'self'", 'https://*.razorpay.com'],
              imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
              styleSrc: ["'self'", "'unsafe-inline'"],
              mediaSrc: ["'self'", 'blob:'],
            },
          }
        : false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.use(
    cors({
      origin(origin, cb) {
        if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: false,
      exposedHeaders: ['Content-Disposition'],
    }),
  );

  // Razorpay webhook needs the exact raw body for signature verification - register before JSON parsing.
  app.post('/api/payments/gateway/webhook', express.raw({ type: '*/*', limit: '1mb' }), gatewayWebhook);

  // Fingerprint devices (ADMS / iClock push): plain-text bodies, identified by registered serial number.
  app.use('/iclock', deviceLimiter, express.text({ type: () => true, limit: '2mb' }), (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  }, iclockRouter);

  app.use(express.json({ limit: '200kb' }));
  app.use(express.urlencoded({ extended: false, limit: '200kb' }));
  app.use(rejectOperatorKeys);

  // Uploaded images (logos, library photos, avatars). Allowed cross-origin so a separately hosted SPA can show them.
  app.use(
    '/uploads',
    (req, res, next) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'");
      next();
    },
    express.static(config.uploadDir, { maxAge: '7d', index: false, dotfiles: 'deny' }),
  );

  // API responses carry personal data (names, phone numbers, payments): never let browsers or proxies cache them.
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', apiLimiter, apiRoutes);
  app.use('/api', notFound);

  // Optional: serve the built React app from the same origin (single-service deployment).
  const indexHtml = path.join(config.clientDist, 'index.html');
  if (config.serveClient && fs.existsSync(indexHtml)) {
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
      res.sendFile(indexHtml);
    });
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
