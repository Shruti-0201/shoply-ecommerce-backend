import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AdminReviewsService,
  SAFE_ADMIN_REVIEW_PRODUCT_SELECT,
  SAFE_ADMIN_REVIEW_USER_SELECT,
} from './admin-reviews.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ReviewsService } from '../../reviews/reviews.service.js';
import {
  AdminReviewSortBy,
  AdminReviewSortOrder,
} from './dto/query-admin-reviews.dto.js';

describe('AdminReviewsService', () => {
  let service: AdminReviewsService;

  const mockPrisma = {
    review: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    user: {
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    product: {
      delete: vi.fn(),
      update: vi.fn(),
    },
    order: {
      update: vi.fn(),
      delete: vi.fn(),
    },
  };

  const mockReviewsService = {
    getProductRatingSummary: vi.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminReviewsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: ReviewsService, useValue: mockReviewsService },
      ],
    }).compile();

    service = module.get<AdminReviewsService>(AdminReviewsService);
    vi.clearAllMocks();
  });

  describe('findAll', () => {
    it('should query reviews with pagination, search, rating/product filters, sorting, and safe select', async () => {
      const createdAt = new Date('2026-12-01T10:00:00.000Z');
      mockPrisma.review.count.mockResolvedValue(1);
      mockPrisma.review.findMany.mockResolvedValue([
        {
          id: 101,
          rating: 4,
          comment: 'Great wireless sound',
          productId: 2,
          userId: 58,
          createdAt,
          updatedAt: createdAt,
          user: {
            id: 58,
            name: 'Test Customer',
            email: 'customer@example.com',
          },
          product: {
            id: 2,
            name: 'Wireless Headphones',
            imageUrl: '/products/electronics/wireless-headphones.jpg',
          },
        },
      ]);

      const result = await service.findAll({
        page: 2,
        limit: 5,
        search: 'wireless',
        rating: 4,
        productId: 2,
        sortBy: AdminReviewSortBy.CREATED_AT,
        sortOrder: AdminReviewSortOrder.ASC,
      });

      expect(mockPrisma.review.count).toHaveBeenCalledWith({
        where: {
          rating: 4,
          productId: 2,
          OR: [
            { comment: { contains: 'wireless', mode: 'insensitive' } },
            { user: { name: { contains: 'wireless', mode: 'insensitive' } } },
            { user: { email: { contains: 'wireless', mode: 'insensitive' } } },
            { product: { name: { contains: 'wireless', mode: 'insensitive' } } },
          ],
        },
      });

      expect(mockPrisma.review.findMany).toHaveBeenCalledWith({
        where: expect.any(Object),
        skip: 5,
        take: 5,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          rating: true,
          comment: true,
          productId: true,
          userId: true,
          createdAt: true,
          updatedAt: true,
          user: { select: SAFE_ADMIN_REVIEW_USER_SELECT },
          product: { select: SAFE_ADMIN_REVIEW_PRODUCT_SELECT },
        },
      });

      expect((SAFE_ADMIN_REVIEW_USER_SELECT as any).password).toBeUndefined();
      expect(result).toEqual({
        reviews: [
          {
            id: 101,
            rating: 4,
            comment: 'Great wireless sound',
            productId: 2,
            userId: 58,
            createdAt,
            updatedAt: createdAt,
            customer: {
              id: 58,
              name: 'Test Customer',
              email: 'customer@example.com',
            },
            product: {
              id: 2,
              name: 'Wireless Headphones',
              imageUrl: '/products/electronics/wireless-headphones.jpg',
            },
          },
        ],
        total: 1,
        page: 2,
        limit: 5,
        totalPages: 1,
      });
    });

    it('should default to newest first (createdAt desc) and page 1 limit 10', async () => {
      mockPrisma.review.count.mockResolvedValue(0);
      mockPrisma.review.findMany.mockResolvedValue([]);

      const result = await service.findAll({});
      expect(mockPrisma.review.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 0,
          take: 10,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
      );
      expect(result.totalPages).toBe(1);
    });
  });

  describe('findOne', () => {
    it('should return complete review details with customer, product info, and live rating summary', async () => {
      const createdAt = new Date('2026-12-01T10:00:00.000Z');
      mockPrisma.review.findUnique.mockResolvedValue({
        id: 101,
        rating: 5,
        comment: 'Excellent battery life',
        productId: 2,
        userId: 58,
        createdAt,
        updatedAt: createdAt,
        user: {
          id: 58,
          name: 'Test Customer',
          email: 'customer@example.com',
        },
        product: {
          id: 2,
          name: 'Wireless Headphones',
          imageUrl: '/products/electronics/wireless-headphones.jpg',
          price: new Prisma.Decimal('1999.00'),
          stock: 43,
          category: { id: 4, name: 'Electronics' },
        },
      });
      mockReviewsService.getProductRatingSummary.mockResolvedValue({
        productId: 2,
        averageRating: 5,
        reviewCount: 1,
        ratingDistribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 1 },
      });

      const result = await service.findOne(101);
      expect(result.id).toBe(101);
      expect(result.product.price).toBe(1999);
      expect(result.product.ratingSummary.averageRating).toBe(5);
      expect((result.customer as any).password).toBeUndefined();
    });

    it('should throw NotFoundException if review does not exist', async () => {
      mockPrisma.review.findUnique.mockResolvedValue(null);
      await expect(service.findOne(9999)).rejects.toThrow(NotFoundException);
      expect(mockReviewsService.getProductRatingSummary).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('should delete only the review, trigger rating recalculation, and never touch customer, product, or orders', async () => {
      mockPrisma.review.findUnique.mockResolvedValue({
        id: 101,
        productId: 2,
      });
      mockPrisma.review.delete.mockResolvedValue({ id: 101 });
      mockReviewsService.getProductRatingSummary.mockResolvedValue({
        productId: 2,
        averageRating: null,
        reviewCount: 0,
        ratingDistribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
      });

      const result = await service.remove(101);

      expect(mockPrisma.review.delete).toHaveBeenCalledWith({
        where: { id: 101 },
      });
      expect(mockReviewsService.getProductRatingSummary).toHaveBeenCalledWith(2);
      expect(mockPrisma.user.delete).not.toHaveBeenCalled();
      expect(mockPrisma.product.delete).not.toHaveBeenCalled();
      expect(mockPrisma.product.update).not.toHaveBeenCalled();
      expect(mockPrisma.order.update).not.toHaveBeenCalled();
      expect(result).toEqual({
        success: true,
        message: 'Review with ID 101 deleted permanently',
        deletedReviewId: 101,
        productId: 2,
        updatedProductRating: {
          productId: 2,
          averageRating: null,
          reviewCount: 0,
          ratingDistribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
        },
      });
    });

    it('should throw NotFoundException when deleting nonexistent review', async () => {
      mockPrisma.review.findUnique.mockResolvedValue(null);
      await expect(service.remove(9999)).rejects.toThrow(NotFoundException);
      expect(mockPrisma.review.delete).not.toHaveBeenCalled();
    });
  });
});
