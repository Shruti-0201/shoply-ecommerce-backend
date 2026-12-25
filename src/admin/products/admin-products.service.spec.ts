import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { AdminProductsService } from './admin-products.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { Prisma } from '@prisma/client';

describe('AdminProductsService', () => {
  let service: AdminProductsService;

  const mockPrisma = {
    product: {
      create: vi.fn(),
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    category: {
      findUnique: vi.fn(),
    },
    orderItem: {
      count: vi.fn(),
    },
    review: {
      count: vi.fn(),
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminProductsService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
      ],
    }).compile();

    service = module.get<AdminProductsService>(AdminProductsService);
    vi.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create product with category verification and pricing checks', async () => {
      mockPrisma.category.findUnique.mockResolvedValue({ id: 1, name: 'Electronics' });
      mockPrisma.product.create.mockResolvedValue({
        id: 1,
        name: 'Headphones',
        description: 'Noise cancelling',
        price: new Prisma.Decimal(1999),
        originalPrice: new Prisma.Decimal(2499),
        imageUrl: '/test.jpg',
        stock: 25,
        categoryId: 1,
        category: { id: 1, name: 'Electronics' },
      });

      const result = await service.create({
        name: ' Headphones ',
        description: ' Noise cancelling ',
        price: 1999,
        originalPrice: 2499,
        imageUrl: ' /test.jpg ',
        stock: 25,
        categoryId: 1,
      });

      expect(mockPrisma.category.findUnique).toHaveBeenCalledWith({ where: { id: 1 } });
      expect(mockPrisma.product.create).toHaveBeenCalledWith({
        data: {
          name: 'Headphones',
          description: 'Noise cancelling',
          price: 1999,
          originalPrice: 2499,
          imageUrl: '/test.jpg',
          stock: 25,
          categoryId: 1,
        },
        include: { category: true },
      });
      expect(result.id).toBe(1);
    });

    it('should reject if originalPrice is less than price', async () => {
      await expect(
        service.create({
          name: 'Invalid Product',
          price: 2000,
          originalPrice: 1500, // Invalid: originalPrice < price
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject if category does not exist', async () => {
      mockPrisma.category.findUnique.mockResolvedValue(null);

      await expect(
        service.create({
          name: 'Product with Bad Category',
          price: 1000,
          categoryId: 999,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('findAll', () => {
    it('should return paginated products and total count', async () => {
      mockPrisma.product.count.mockResolvedValue(25);
      mockPrisma.product.findMany.mockResolvedValue([
        { id: 1, name: 'Product 1', price: new Prisma.Decimal(500) },
        { id: 2, name: 'Product 2', price: new Prisma.Decimal(700) },
      ]);

      const result = await service.findAll({ page: 2, limit: 10, search: 'Prod' });

      expect(mockPrisma.product.count).toHaveBeenCalled();
      expect(mockPrisma.product.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 10,
          take: 10,
          where: expect.objectContaining({
            name: { contains: 'Prod', mode: 'insensitive' },
          }),
        }),
      );
      expect(result.total).toBe(25);
      expect(result.page).toBe(2);
      expect(result.limit).toBe(10);
      expect(result.totalPages).toBe(3);
    });
  });

  describe('findOne', () => {
    it('should return product by id', async () => {
      const mockProd = { id: 10, name: 'Found Product', category: { id: 1, name: 'Tech' } };
      mockPrisma.product.findUnique.mockResolvedValue(mockProd);

      const result = await service.findOne(10);
      expect(result).toEqual(mockProd);
    });

    it('should throw NotFoundException if product not found', async () => {
      mockPrisma.product.findUnique.mockResolvedValue(null);
      await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('should update product partially preserving untouched fields', async () => {
      mockPrisma.product.findUnique.mockResolvedValue({
        id: 5,
        name: 'Old Name',
        price: new Prisma.Decimal(1000),
        originalPrice: new Prisma.Decimal(1500),
      });
      mockPrisma.product.update.mockResolvedValue({
        id: 5,
        name: 'New Name',
        price: new Prisma.Decimal(1000),
        originalPrice: new Prisma.Decimal(1500),
      });

      const result = await service.update(5, { name: 'New Name' });
      expect(mockPrisma.product.update).toHaveBeenCalledWith({
        where: { id: 5 },
        data: expect.objectContaining({ name: 'New Name' }),
        include: { category: true },
      });
      expect(result.name).toBe('New Name');
    });

    it('should reject update if new originalPrice is less than effective price', async () => {
      mockPrisma.product.findUnique.mockResolvedValue({
        id: 5,
        name: 'Product 5',
        price: new Prisma.Decimal(1000),
        originalPrice: new Prisma.Decimal(1500),
      });

      await expect(service.update(5, { originalPrice: 800 })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw NotFoundException if updating non-existent product', async () => {
      mockPrisma.product.findUnique.mockResolvedValue(null);
      await expect(service.update(999, { name: 'Test' })).rejects.toThrow(NotFoundException);
    });
  });

  describe('remove', () => {
    it('should block deletion with 409 Conflict if order items reference product', async () => {
      mockPrisma.product.findUnique.mockResolvedValue({ id: 2, name: 'Wireless Headphones' });
      mockPrisma.orderItem.count.mockResolvedValue(3); // Dependent orders exist

      await expect(service.remove(2)).rejects.toThrow(ConflictException);
      expect(mockPrisma.product.delete).not.toHaveBeenCalled();
    });

    it('should block deletion with 409 Conflict if customer reviews reference product', async () => {
      mockPrisma.product.findUnique.mockResolvedValue({ id: 2, name: 'Wireless Headphones' });
      mockPrisma.orderItem.count.mockResolvedValue(0);
      mockPrisma.review.count.mockResolvedValue(5); // Dependent reviews exist

      await expect(service.remove(2)).rejects.toThrow(ConflictException);
      expect(mockPrisma.product.delete).not.toHaveBeenCalled();
    });

    it('should safely delete product when no order items and no reviews reference it', async () => {
      mockPrisma.product.findUnique.mockResolvedValue({ id: 99, name: 'Orphaned Product' });
      mockPrisma.orderItem.count.mockResolvedValue(0);
      mockPrisma.review.count.mockResolvedValue(0);
      mockPrisma.product.delete.mockResolvedValue({ id: 99 });

      const result = await service.remove(99);
      expect(mockPrisma.product.delete).toHaveBeenCalledWith({ where: { id: 99 } });
      expect(result).toEqual({
        success: true,
        message: 'Product deleted successfully',
        id: 99,
      });
    });

    it('should throw NotFoundException if deleting non-existent product', async () => {
      mockPrisma.product.findUnique.mockResolvedValue(null);
      await expect(service.remove(999)).rejects.toThrow(NotFoundException);
    });
  });
});
