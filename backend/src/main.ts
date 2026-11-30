import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const port = Number(process.env.BACKEND_PORT ?? process.env.PORT ?? 4100);
  const host = process.env.BACKEND_HOST ?? '127.0.0.1';

  await app.listen(port, host);
  console.log(`NestJS backend running on http://${host}:${port}`);
}

bootstrap().catch((error: unknown) => {
  console.error('NestJS backend failed to start', error);
  process.exitCode = 1;
});
