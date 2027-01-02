import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);

  // HOST defaults to '::' (all interfaces) for the Home Assistant add-on and
  // Docker. The desktop app sets HOST=127.0.0.1 so the server is reachable only
  // from the local machine: that keeps it on IngressSecurityMiddleware's
  // loopback allow-list and avoids a Windows Firewall prompt on first launch.
  // Without HOST, let Node pick: it binds '::' (all interfaces, dual-stack)
  // and falls back to '0.0.0.0' when IPv6 is unavailable. An explicit '::'
  // has no such fallback and fails with EAFNOSUPPORT on hosts that disable
  // IPv6.
  const port = process.env.PORT ?? 3000;
  if (process.env.HOST) {
    await app.listen(port, process.env.HOST);
  } else {
    await app.listen(port);
  }
  Logger.log(`Listening on ${await app.getUrl()}`, 'Bootstrap');
}

// Surface a boot failure as a non-zero exit code rather than an unhandled
// rejection, so a supervising process (the desktop app) can report it.
bootstrap().catch((error) => {
  // eslint-disable-next-line no-console -- there may be no logger yet
  console.error(error);
  process.exit(1);
});
