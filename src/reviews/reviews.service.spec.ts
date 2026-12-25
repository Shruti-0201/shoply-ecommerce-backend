import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ReviewsService } from './reviews.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('ReviewsService', () => {
  let service: ReviewsService;
  let prisma: {
    product: { findUnique: any };
    user: { findUnique: any };
    review: {
      findUnique: any;
      findMany: any;
      create: any;
      update: any;
      delete: any;
      aggregate: any;
      groupBy: any;
    };
  };

  const mockUser = {
    id: 1,
    name: 'Aarav Sharma',
    email: 'aarav.sharma@example.com',
    createdAt: new Date(),
  };

  const mockProduct = {
    id: 10,
    name: 'Wireless Headphones',
    imageUrl: '/products/headphones.jpg',
  };

  const mockReview = {
    id: 101,
    rating: 5,
    comment: 'Great sound quality!',
    productId: 10,
    userId: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    user: mockUser,
  };

  beforeEach(async () => {
    prisma = {
      product: {
        findUnique: vi.fn(),
      },
      user: {
        findUnique: vi.fn(),
      },
      review: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
        aggregate: vi.fn(),
        groupBy: vi.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReviewsService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<ReviewsService>(ReviewsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create()', () => {
    it('should create a valid review when product and user exist and no previous review exists', async () => {
      prisma.product.findUnique.mockResolvedValue(mockProduct);
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.review.findUnique.mockResolvedValue(null);
      prisma.review.create.mockResolvedValue(mockReview);

      const result = await service.create(10, 1, {
        rating: 5,
        comment: 'Great sound quality!',
      });

      expect(result).toEqual(mockReview);
      expect((result.user as any).password).toBeUndefined();
    });

    it('should throw NotFoundException when product does not exist', async () => {
      prisma.product.findUnique.mockResolvedValue(null);

      await expect(
        service.create(999, 1, { rating: 5 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw NotFoundException when user does not exist', async () => {
      prisma.product.findUnique.mockResolvedValue(mockProduct);
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.create(10, 999, { rating: 5 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ConflictException when user already submitted a review for this product', async () => {
      prisma.product.findUnique.mockResolvedValue(mockProduct);
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.review.findUnique.mockResolvedValue(mockReview);

      await expect(
        service.create(10, 1, { rating: 4 }),
      ).rejects.toThrow(ConflictException);
    });

    it('should catch Prisma P2002 error and throw ConflictException', async () => {
      prisma.product.findUnique.mockResolvedValue(mockProduct);
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.review.findUnique.mockResolvedValue(null);
      prisma.review.create.mockRejectedValue({ code: 'P2002' });

      await expect(
        service.create(10, 1, { rating: 5 }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('findAllByProduct()', () => {
    it('should return all reviews for a product ordered newest first', async () => {
      prisma.product.findUnique.mockResolvedValue(mockProduct);
      prisma.review.findMany.mockResolvedValue([mockReview]);

      const result = await service.findAllByProduct(10);
      expect(result).toEqual([mockReview]);
      expect(prisma.review.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { productId: 10 },
          orderBy: { createdAt: 'desc' },
        }),
      );
    });

    it('should throw NotFoundException when product does not exist', async () => {
      prisma.product.findUnique.mockResolvedValue(null);

      await expect(service.findAllByProduct(999)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('findOne()', () => {
    it('should return single review with user and product information and no password', async () => {
      prisma.review.findUnique.mockResolvedValue({
        ...mockReview,
        product: mockProduct,
      });

      const result = await service.findOne(101);
      expect(result.id).toBe(101);
      expect((result.user as any).password).toBeUndefined();
    });

    it('should throw NotFoundException when review does not exist', async () => {
      prisma.review.findUnique.mockResolvedValue(null);

      await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('update()', () => {
    it('should update review when customer is the owner', async () => {
      prisma.review.findUnique.mockResolvedValue(mockReview);
      prisma.review.update.mockResolvedValue({
        ...mockReview,
        rating: 4,
        comment: 'Updated comment',
      });

      const result = await service.update(101, 1, {
        rating: 4,
        comment: 'Updated comment',
      });

      expect(result.rating).toBe(4);
      expect(result.comment).toBe('Updated comment');
    });

    it('should throw NotFoundException when review to update does not exist', async () => {
      prisma.review.findUnique.mockResolvedValue(null);

      await expect(
        service.update(999, 1, { rating: 4 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException when user is not the review owner', async () => {
      prisma.review.findUnique.mockResolvedValue(mockReview);

      await expect(
        service.update(101, 2, { rating: 4 }), // userId 2 trying to update review owned by userId 1
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('remove()', () => {
    it('should delete review when customer is the owner', async () => {
      prisma.review.findUnique.mockResolvedValue(mockReview);
      prisma.review.delete.mockResolvedValue(mockReview);

      const result = await service.remove(101, 1);
      expect(result).toHaveProperty('message');
      expect(prisma.review.delete).toHaveBeenCalledWith({
        where: { id: 101 },
      });
    });

    it('should throw NotFoundException when review to delete does not exist', async () => {
      prisma.review.findUnique.mockResolvedValue(null);

      await expect(service.remove(999, 1)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw ForbiddenException when user is not the review owner', async () => {
      prisma.review.findUnique.mockResolvedValue(mockReview);

      await expect(
        service.remove(101, 2), // userId 2 trying to delete review owned by userId 1
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getProductRatingSummary()', () => {
    it('should throw NotFoundException when product does not exist', async () => {
      prisma.product.findUnique.mockResolvedValue(null);

      await expect(service.getProductRatingSummary(999)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should return valid empty summary when product exists but has 0 reviews', async () => {
      prisma.product.findUnique.mockResolvedValue({ id: 10 });
      prisma.review.aggregate.mockResolvedValue({
        _avg: { rating: null },
        _count: { rating: 0 },
      });
      prisma.review.groupBy.mockResolvedValue([]);

      const summary = await service.getProductRatingSummary(10);

      expect(summary).toEqual({
        productId: 10,
        averageRating: null,
        reviewCount: 0,
        ratingDistribution: {
          '1': 0,
          '2': 0,
          '3': 0,
          '4': 0,
          '5': 0,
        },
      });
    });

    it('should calculate correct summary for product with one review', async () => {
      prisma.product.findUnique.mockResolvedValue({ id: 10 });
      prisma.review.aggregate.mockResolvedValue({
        _avg: { rating: 5 },
        _count: { rating: 1 },
      });
      prisma.review.groupBy.mockResolvedValue([
        { rating: 5, _count: { rating: 1 } },
      ]);

      const summary = await service.getProductRatingSummary(10);

      expect(summary).toEqual({
        productId: 10,
        averageRating: 5.0,
        reviewCount: 1,
        ratingDistribution: {
          '1': 0,
          '2': 0,
          '3': 0,
          '4': 0,
          '5': 1,
        },
      });
    });

    it('should calculate correct summary and distribution for product with multiple reviews', async () => {
      prisma.product.findUnique.mockResolvedValue({ id: 10 });
      prisma.review.aggregate.mockResolvedValue({
        _avg: { rating: 4 },
        _count: { rating: 3 },
      });
      prisma.review.groupBy.mockResolvedValue([
        { rating: 3, _count: { rating: 1 } },
        { rating: 4, _count: { rating: 1 } },
        { rating: 5, _count: { rating: 1 } },
      ]);

      const summary = await service.getProductRatingSummary(10);

      expect(summary).toEqual({
        productId: 10,
        averageRating: 4.0,
        reviewCount: 3,
        ratingDistribution: {
          '1': 0,
          '2': 0,
          '3': 1,
          '4': 1,
          '5': 1,
        },
      });
    });

    it('should correctly round decimal averages to 1 decimal place', async () => {
      prisma.product.findUnique.mockResolvedValue({ id: 10 });
      prisma.review.aggregate.mockResolvedValue({
        _avg: { rating: 3.33333333333 },
        _count: { rating: 3 },
      });
      prisma.review.groupBy.mockResolvedValue([
        { rating: 1, _count: { rating: 1 } },
        { rating: 4, _count: { rating: 1 } },
        { rating: 5, _count: { rating: 1 } },
      ]);

      const summary = await service.getProductRatingSummary(10);
      expect(summary.averageRating).toBe(3.3);
      expect(summary.reviewCount).toBe(3);
    });
  });
});
