import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Customer Authentication API (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const testCustomer1 = {
    name: 'Test User',
    email: 'test.user.auth@example.com',
    password: 'StrongPassword123',
  };

  const testCustomer2 = {
    name: 'Rohan',
    email: 'rohan.auth.test@example.com',
    password: 'Password456Secure',
  };

  let tokenCustomer1: string;
  let tokenCustomer2: string;
  let customer1Id: number;
  let testProductId: number;
  let testReviewId: number;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    prisma = app.get(PrismaService);

    // Clean up any stale test accounts from previous runs
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [testCustomer1.email, testCustomer2.email, 'duplicate@example.com'],
        },
      },
    });

    // Find an existing product for review tests
    const product = await prisma.product.findFirst();
    if (!product) {
      throw new Error('Database must contain at least one product for e2e tests');
    }
    testProductId = product.id;
  });

  afterAll(async () => {
    // Clean up temporary reviews and users created during testing
    if (testReviewId) {
      await prisma.review.deleteMany({
        where: { id: testReviewId },
      });
    }

    await prisma.user.deleteMany({
      where: {
        email: {
          in: [testCustomer1.email, testCustomer2.email, 'duplicate@example.com'],
        },
      },
    });

    await app.close();
  });

  describe('1. Customer Registration (POST /auth/register)', () => {
    it('should successfully register a customer, return safe data and a valid JWT access token', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send(testCustomer1)
        .expect(201);

      expect(res.body.accessToken).toBeDefined();
      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.user).toBeDefined();
      expect(res.body.user.name).toBe(testCustomer1.name);
      expect(res.body.user.email).toBe(testCustomer1.email.toLowerCase());
      expect(res.body.user.password).toBeUndefined(); // Never return password
      expect(res.body.user.id).toBeDefined();

      tokenCustomer1 = res.body.accessToken;
      customer1Id = res.body.user.id;
    });

    it('should verify password is stored as a bcrypt hash in PostgreSQL, not plain text', async () => {
      const dbUser = await prisma.user.findUnique({
        where: { email: testCustomer1.email.toLowerCase() },
      });

      expect(dbUser).toBeDefined();
      expect(dbUser?.password).not.toBe(testCustomer1.password);
      expect(dbUser?.password.startsWith('$2b$') || dbUser?.password.startsWith('$2a$')).toBe(true);

      const isMatch = await bcrypt.compare(testCustomer1.password, dbUser!.password);
      expect(isMatch).toBe(true);
    });

    it('should reject duplicate email addresses with HTTP 409 Conflict', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send(testCustomer1)
        .expect(409);

      expect(res.body.message).toContain('already exists');
    });

    it('should reject invalid email format with HTTP 400 Bad Request', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          name: 'Invalid Email User',
          email: 'not-an-email',
          password: 'Password123',
        })
        .expect(400);

      expect(Array.isArray(res.body.message)).toBe(true);
      expect(res.body.message.some((m: string) => m.toLowerCase().includes('email'))).toBe(true);
    });

    it('should reject missing required fields with HTTP 400 Bad Request', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ name: 'Only Name' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'only@email.com' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/auth/register')
        .send({})
        .expect(400);
    });

    it('should register second test customer for multi-user tests', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send(testCustomer2)
        .expect(201);

      tokenCustomer2 = res.body.accessToken;
      expect(res.body.user.id).toBeDefined();
    });
  });

  describe('2. Customer Login (POST /auth/login)', () => {
    it('should successfully log in with valid credentials and return JWT token', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: testCustomer1.email,
          password: testCustomer1.password,
        })
        .expect(200);

      expect(res.body.accessToken).toBeDefined();
      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.user).toBeDefined();
      expect(res.body.user.email).toBe(testCustomer1.email.toLowerCase());
      expect(res.body.user.password).toBeUndefined();
    });

    it('should reject incorrect password with HTTP 401 Unauthorized', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: testCustomer1.email,
          password: 'WrongPassword999',
        })
        .expect(401);

      expect(res.body.message).toContain('Invalid email or password');
    });

    it('should reject nonexistent email with HTTP 401 Unauthorized without disclosing account existence', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'ghost.user.nonexistent@example.com',
          password: 'SomePassword123',
        })
        .expect(401);

      expect(res.body.message).toContain('Invalid email or password');
    });
  });

  describe('3. Customer Profile (GET /auth/profile)', () => {
    it('should return profile for authenticated customer with valid JWT', async () => {
      const res = await request(app.getHttpServer())
        .get('/auth/profile')
        .set('Authorization', `Bearer ${tokenCustomer1}`)
        .expect(200);

      expect(res.body.id).toBe(customer1Id);
      expect(res.body.name).toBe(testCustomer1.name);
      expect(res.body.email).toBe(testCustomer1.email.toLowerCase());
      expect(res.body.password).toBeUndefined();
    });

    it('should return 401 Unauthorized when no token is provided', async () => {
      const res = await request(app.getHttpServer())
        .get('/auth/profile')
        .expect(401);

      expect(res.body.message).toContain('Authentication required');
    });

    it('should return 401 Unauthorized when token is invalid or malformed', async () => {
      const res = await request(app.getHttpServer())
        .get('/auth/profile')
        .set('Authorization', 'Bearer invalid_garbage_token_12345')
        .expect(401);

      expect(res.body.message).toContain('Authentication required');
    });
  });

  describe('4. Review API Protected Operations Integration', () => {
    it('POST /reviews/products/:productId - should reject review creation without token (401)', async () => {
      const res = await request(app.getHttpServer())
        .post(`/reviews/products/${testProductId}`)
        .send({ rating: 5, comment: 'Great product!' })
        .expect(401);

      expect(res.body.message).toContain('Authentication required');
    });

    it('POST /reviews/products/:productId - should create review with valid JWT token', async () => {
      const res = await request(app.getHttpServer())
        .post(`/reviews/products/${testProductId}`)
        .set('Authorization', `Bearer ${tokenCustomer1}`)
        .send({ rating: 5, comment: 'Authentic review from customer 1' })
        .expect(201);

      expect(res.body.id).toBeDefined();
      expect(res.body.userId).toBe(customer1Id);
      expect(res.body.rating).toBe(5);
      expect(res.body.comment).toBe('Authentic review from customer 1');

      testReviewId = res.body.id;
    });

    it('PATCH /reviews/:id - should reject update by non-owner customer with 403 Forbidden', async () => {
      await request(app.getHttpServer())
        .patch(`/reviews/${testReviewId}`)
        .set('Authorization', `Bearer ${tokenCustomer2}`)
        .send({ rating: 2, comment: 'Tampered review attempt' })
        .expect(403);
    });

    it('PATCH /reviews/:id - should allow update by review owner', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/reviews/${testReviewId}`)
        .set('Authorization', `Bearer ${tokenCustomer1}`)
        .send({ rating: 4, comment: 'Updated review by owner' })
        .expect(200);

      expect(res.body.rating).toBe(4);
      expect(res.body.comment).toBe('Updated review by owner');
    });

    it('DELETE /reviews/:id - should reject deletion by non-owner customer with 403 Forbidden', async () => {
      await request(app.getHttpServer())
        .delete(`/reviews/${testReviewId}`)
        .set('Authorization', `Bearer ${tokenCustomer2}`)
        .expect(403);
    });

    it('DELETE /reviews/:id - should allow deletion by review owner', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/reviews/${testReviewId}`)
        .set('Authorization', `Bearer ${tokenCustomer1}`)
        .expect(200);

      expect(res.body.message).toContain('deleted successfully');
    });
  });
});
