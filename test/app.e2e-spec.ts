import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('has no fake checkout routes unless PAYMENT_FAKE_GATEWAY=true', async () => {
    expect(process.env.PAYMENT_FAKE_GATEWAY).not.toBe('true');
    const res = await request(app.getHttpServer())
      .get('/dev/fake-checkout/fake_00000000-0000-4000-8000-000000000000')
      .expect(404);
    // Nest's own "no such route", not our "Payment not found" from the controller
    expect(res.body.message).toMatch(/^Cannot GET/);
  });

  afterEach(async () => {
    await app.close();
  });
});
