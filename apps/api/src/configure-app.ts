import { INestApplication } from '@nestjs/common';
import compression from 'compression';
import { json, urlencoded } from 'express'; // Import express body parsers
import helmet from 'helmet';
import { AllExceptionsFilter } from './all-exceptions.filter';

/** Everything the server does around its routes, for the end-to-end tests too. */
export function configureApp(app: INestApplication): void {
  // NOTE: Global prefix is now handled via RouterModule in AppModule
  // This avoids conflicts with static asset serving and SPA routes
  // The API routes are mounted under /api via RouterModule

  // Apply Helmet security headers
  app.use(
    helmet({
      contentSecurityPolicy: false, // Disabled to prevent blocking assets in Ingress
      crossOriginEmbedderPolicy: false, // Home Assistant compatibility
      hsts: false, // Disabled (supports both HTTP and HTTPS)
      noSniff: true,
      xssFilter: true,
      frameguard: false, // Allow iframing (required for Home Assistant Ingress)
    }),
  );

  // Enable CORS for same-origin and localhost development
  // Ingress requests are same-origin (no CORS needed) but we allow localhost for dev
  app.enableCors({
    origin: true, // Reflects the request origin.
    // This is required because we don't know the Home Assistant URL (origin)
    // to allow-list it, and browsers send 'Origin' headers for POST requests even in Ingress.
    // Security is handled by IngressSecurityMiddleware which blocks non-Ingress network traffic.
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    credentials: true,
  });

  app.useGlobalFilters(new AllExceptionsFilter());

  // The transactions list is unpaginated by design (the UI filters
  // client-side), so a multi-year ledger is tens of megabytes of JSON. gzip
  // brings that down roughly tenfold on the wire for Ingress and Docker users.
  app.use(compression());

  // Configure express to handle JSON and URL-encoded bodies (reduced from 50mb for security)
  app.use(json({ limit: '10mb' }));
  app.use(urlencoded({ extended: true, limit: '10mb' }));
}
