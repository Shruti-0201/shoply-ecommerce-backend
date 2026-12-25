import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { ReviewsController } from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';

describe('ReviewsController', () => {
  let controller: ReviewsController;
  let service: {
    findAllByProduct: any;
    getProductRatingSummary: any;
    findOne: any;
    create: any;
    update: any;
    remove: any;
  };

  beforeEach(async () => {
    service = {
      findAllByProduct: vi.fn(),
      getProductRatingSummary: vi.fn(),
      findOne: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReviewsController],
      providers: [
        {
          provide: ReviewsService,
          useValue: service,
        },
      ],
    }).compile();

    controller = module.get<ReviewsController>(ReviewsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('Public Endpoints', () => {
    it('GET /reviews/products/:productId should call service.findAllByProduct without authentication', async () => {
      service.findAllByProduct.mockResolvedValue([]);
      await controller.findAllByProduct(10);
      expect(service.findAllByProduct).toHaveBeenCalledWith(10);
    });

    it('GET /reviews/:id should call service.findOne without authentication', async () => {
      service.findOne.mockResolvedValue({ id: 1, rating: 5 });
      await controller.findOne(1);
      expect(service.findOne).toHaveBeenCalledWith(1);
    });

    it('GET /reviews/products/:productId/summary should call service.getProductRatingSummary without authentication', async () => {
      service.getProductRatingSummary.mockResolvedValue({
        productId: 10,
        averageRating: 4.0,
        reviewCount: 3,
        ratingDistribution: { '1': 0, '2': 0, '3': 1, '4': 1, '5': 1 },
      });
      const summary = await controller.getProductRatingSummary(10);
      expect(service.getProductRatingSummary).toHaveBeenCalledWith(10);
      expect(summary.averageRating).toBe(4.0);
    });
  });

  describe('Protected Endpoints (Authentication & Ownership)', () => {
    it('POST /reviews/products/:productId should reject unauthenticated request with 401', () => {
      expect(() =>
        controller.create(10, { rating: 5 }, {} as any),
      ).toThrow(UnauthorizedException);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('POST /reviews/products/:productId should proceed when user is authenticated in session', async () => {
      service.create.mockResolvedValue({ id: 1, rating: 5, userId: 42 });
      const req = { user: { id: 42, email: 'user@test.com' } } as any;

      const result = await controller.create(10, { rating: 5 }, req);
      expect(service.create).toHaveBeenCalledWith(10, 42, { rating: 5 });
      expect(result).toEqual({ id: 1, rating: 5, userId: 42 });
    });

    it('PATCH /reviews/:id should reject unauthenticated request with 401', () => {
      expect(() =>
        controller.update(1, { rating: 4 }, {} as any),
      ).toThrow(UnauthorizedException);
      expect(service.update).not.toHaveBeenCalled();
    });

    it('PATCH /reviews/:id should proceed with authenticated user ID', async () => {
      service.update.mockResolvedValue({ id: 1, rating: 4, userId: 42 });
      const req = { user: { id: 42 } } as any;

      const result = await controller.update(1, { rating: 4 }, req);
      expect(service.update).toHaveBeenCalledWith(1, 42, { rating: 4 });
      expect(result).toEqual({ id: 1, rating: 4, userId: 42 });
    });

    it('DELETE /reviews/:id should reject unauthenticated request with 401', () => {
      expect(() => controller.remove(1, {} as any)).toThrow(
        UnauthorizedException,
      );
      expect(service.remove).not.toHaveBeenCalled();
    });

    it('DELETE /reviews/:id should proceed with authenticated user ID', async () => {
      service.remove.mockResolvedValue({ message: 'Deleted' });
      const req = { user: { id: 42 } } as any;

      const result = await controller.remove(1, req);
      expect(service.remove).toHaveBeenCalledWith(1, 42);
      expect(result).toEqual({ message: 'Deleted' });
    });
  });
});
