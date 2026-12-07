import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { User } from './schemas/user.schema';
import { createUsersTestingModule, userData } from '../../../test/helpers/users-testing-module';

// HTTP contract of /users (guards and the response interceptor live in AppModule, not here)
describe('UsersController (HTTP contract)', () => {
  let app: INestApplication;
  let userModel: Model<User>;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const t = await createUsersTestingModule();
    userModel = t.userModel;
    app = t.moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
    close = t.close;
  }, 60_000);

  afterAll(async () => {
    await close?.();
  });

  beforeEach(async () => {
    await userModel.deleteMany({});
  });

  it('GET /users lists users', async () => {
    const u = await userModel.create(userData());
    const res = await request(app.getHttpServer()).get('/users').expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ _id: String(u._id), email: u.email, role: 'user', status: 'active' });
  });

  it('PATCH /users/:id updates role/status', async () => {
    const u = await userModel.create(userData());
    const res = await request(app.getHttpServer()).patch(`/users/${String(u._id)}`).send({ role: 'admin' }).expect(200);
    expect(res.body).toMatchObject({ _id: String(u._id), role: 'admin' });
  });

  it('PATCH /users/:id error responses keep their status and body', async () => {
    const server = app.getHttpServer();
    const bad = await request(server).patch('/users/not-an-id').send({}).expect(400);
    expect(bad.body).toEqual({ statusCode: 400, message: 'Invalid user ID', error: 'Bad Request' });

    const missing = await request(server).patch(`/users/${new Types.ObjectId().toString()}`).send({}).expect(404);
    expect(missing.body).toEqual({ statusCode: 404, message: 'User not found', error: 'Not Found' });

    const admin = await userModel.create(userData({ role: 'admin' }));
    const last = await request(server).patch(`/users/${String(admin._id)}`).send({ role: 'user' }).expect(409);
    expect(last.body).toEqual({
      statusCode: 409,
      message: 'Cannot demote or disable the last active admin',
      error: 'Conflict',
    });

    await request(server).patch(`/users/${String(admin._id)}`).send({ role: 'root' }).expect(400);
    await request(server).patch(`/users/${String(admin._id)}`).send({ email: 'x@y.z' }).expect(400);
  });
});
