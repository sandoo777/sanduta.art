import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { describe, it, expect } from 'vitest';
import { AppModule } from '../../backend/src/app.module';

describe('NestJS backend health', () => {
  it('boots and exposes a non-sensitive health endpoint', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const app: INestApplication = moduleRef.createNestApplication();
    await app.init();

    const response = await request(app.getHttpServer()).get('/health').expect(200);

    expect(response.body.ok).toBe(true);
    expect(response.body.service).toBe('sanduta-art-backend');
    expect(response.body).not.toHaveProperty('databaseUrl');
    expect(response.body).not.toHaveProperty('DATABASE_URL');

    await app.close();
  });
});
