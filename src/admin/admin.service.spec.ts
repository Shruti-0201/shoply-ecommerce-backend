import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AdminService } from './admin.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { OrderStatus, PaymentStatus, Role, Prisma } from '@prisma/client';

describe('AdminService', () => {
  let service: AdminService;

  const mockPrisma = {
    product: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    order: {
      count: vi.fn(),
      aggregate: vi.fn(),
      findMany: vi.fn(),
    },
    user: {
      count: vi.fn(),
    },
    orderItem: {
      groupBy: vi.fn(),
      findMany: vi.fn(),
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
      ],
    }).compile();

    service = module.get<AdminService>(AdminService);
    vi.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getDashboardSummary', () => {
    it('should aggregate metrics with confirmed paid revenue excluding cancelled orders', async () => {
      mockPrisma.product.count.mockResolvedValue(27);
      mockPrisma.order.count.mockResolvedValue(10);
      mockPrisma.user.count.mockResolvedValue(5);
      mockPrisma.order.aggregate.mockResolvedValue({
        _sum: { total: new Prisma.Decimal(12500.5) },
      });

      const result = await service.getDashboardSummary();

      expect(mockPrisma.product.count).toHaveBeenCalledTimes(1);
      expect(mockPrisma.order.count).toHaveBeenCalledTimes(1);
      expect(mockPrisma.user.count).toHaveBeenCalledWith({
        where: { role: Role.CUSTOMER },
      });
      expect(mockPrisma.order.aggregate).toHaveBeenCalledWith({
        _sum: { total: true },
        where: {
          paymentStatus: PaymentStatus.PAID,
          status: { not: OrderStatus.CANCELLED },
        },
      });

      expect(result).toEqual({
        totalProducts: 27,
        totalOrders: 10,
        totalCustomers: 5,
        totalRevenue: 12500.5,
      });
    });

    it('should return 0 revenue when no paid orders exist', async () => {
      mockPrisma.product.count.mockResolvedValue(0);
      mockPrisma.order.count.mockResolvedValue(0);
      mockPrisma.user.count.mockResolvedValue(0);
      mockPrisma.order.aggregate.mockResolvedValue({
        _sum: { total: null },
      });

      const result = await service.getDashboardSummary();

      expect(result).toEqual({
        totalProducts: 0,
        totalOrders: 0,
        totalCustomers: 0,
        totalRevenue: 0,
      });
    });
  });

  describe('getRecentOrders', () => {
    it('should return formatted recent orders with safe customer fields', async () => {
      const now = new Date();
      mockPrisma.order.findMany.mockResolvedValue([
        {
          id: 1,
          orderNumber: 'SHP-20261123-ABC',
          total: new Prisma.Decimal(1999),
          status: 'DELIVERED',
          paymentMethod: 'UPI',
          paymentStatus: 'PAID',
          customerName: 'Alice Smith',
          customerEmail: 'alice@example.com',
          createdAt: now,
          user: {
            id: 10,
            name: 'Alice Smith',
            email: 'alice@example.com',
          },
        },
        {
          id: 2,
          orderNumber: 'SHP-20261123-DEF',
          total: new Prisma.Decimal(499),
          status: 'PENDING',
          paymentMethod: 'COD',
          paymentStatus: 'PENDING',
          customerName: '',
          customerEmail: '',
          createdAt: now,
          user: {
            id: 11,
            name: 'Bob Jones',
            email: 'bob@example.com',
          },
        },
      ]);

      const result = await service.getRecentOrders(5);

      expect(mockPrisma.order.findMany).toHaveBeenCalledWith({
        take: 5,
        orderBy: { createdAt: 'desc' },
        select: expect.objectContaining({
          id: true,
          orderNumber: true,
          total: true,
          user: {
            select: { id: true, name: true, email: true },
          },
        }),
      });

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        id: 1,
        orderNumber: 'SHP-20261123-ABC',
        customerName: 'Alice Smith',
        customerEmail: 'alice@example.com',
        total: 1999,
        status: 'DELIVERED',
        paymentMethod: 'UPI',
        paymentStatus: 'PAID',
        createdAt: now,
      });
      // Fallback to user.name and user.email when customer fields are empty
      expect(result[1].customerName).toBe('Bob Jones');
      expect(result[1].customerEmail).toBe('bob@example.com');
      expect(result[1].total).toBe(499);
    });
  });

  describe('getTopProducts', () => {
    it('should return empty array if no order items exist', async () => {
      mockPrisma.orderItem.groupBy.mockResolvedValue([]);

      const result = await service.getTopProducts(5);
      expect(result).toEqual([]);
      expect(mockPrisma.product.findMany).not.toHaveBeenCalled();
    });

    it('should return top products ranked by units sold with historical sales value and exclude cancelled orders', async () => {
      mockPrisma.orderItem.groupBy.mockResolvedValue([
        {
          productId: 2,
          _sum: { quantity: 15 },
        },
        {
          productId: 5,
          _sum: { quantity: 8 },
        },
      ]);

      mockPrisma.product.findMany.mockResolvedValue([
        {
          id: 2,
          name: 'Wireless Headphones',
          imageUrl: 'https://example.com/item2.jpg',
          price: new Prisma.Decimal(1999),
        },
        {
          id: 5,
          name: 'Mechanical Keyboard',
          imageUrl: 'https://example.com/item5.jpg',
          price: new Prisma.Decimal(2499),
        },
      ]);

      mockPrisma.orderItem.findMany.mockResolvedValue([
        {
          productId: 2,
          productName: 'Wireless Headphones',
          price: new Prisma.Decimal(1999),
          quantity: 10,
          thumbnail: 'https://example.com/item2.jpg',
        },
        {
          productId: 2,
          productName: 'Wireless Headphones',
          price: new Prisma.Decimal(1899), // Discounted historical order price
          quantity: 5,
          thumbnail: 'https://example.com/item2.jpg',
        },
        {
          productId: 5,
          productName: 'Mechanical Keyboard',
          price: new Prisma.Decimal(2499),
          quantity: 8,
          thumbnail: 'https://example.com/item5.jpg',
        },
      ]);

      const result = await service.getTopProducts(5);

      // Verify that cancelled orders are excluded in both groupBy and findMany queries
      expect(mockPrisma.orderItem.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            order: {
              status: {
                not: OrderStatus.CANCELLED,
              },
            },
          },
        }),
      );

      expect(mockPrisma.orderItem.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            productId: { in: [2, 5] },
            order: {
              status: {
                not: OrderStatus.CANCELLED,
              },
            },
          },
        }),
      );

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        productId: 2,
        name: 'Wireless Headphones',
        imageUrl: 'https://example.com/item2.jpg',
        currentPrice: 1999,
        totalUnitsSold: 15,
        // Preserves historical price snapshots: (10 * 1999) + (5 * 1899) = 19990 + 9495 = 29485
        totalSalesValue: 29485,
      });

      expect(result[1]).toEqual({
        productId: 5,
        name: 'Mechanical Keyboard',
        imageUrl: 'https://example.com/item5.jpg',
        currentPrice: 2499,
        totalUnitsSold: 8,
        // 8 * 2499 = 19992
        totalSalesValue: 19992,
      });
    });

    it('should exclude cancelled item quantities and fully cancelled items from units sold and sales value', async () => {
      mockPrisma.orderItem.groupBy.mockResolvedValue([
        {
          productId: 2,
          _sum: { quantity: 10, cancelledQuantity: 4 }, // 6 active units
        },
        {
          productId: 5,
          _sum: { quantity: 3, cancelledQuantity: 3 }, // 0 active units -> excluded!
        },
      ]);

      mockPrisma.product.findMany.mockResolvedValue([
        {
          id: 2,
          name: 'Wireless Headphones',
          imageUrl: 'https://example.com/item2.jpg',
          price: new Prisma.Decimal(1999),
        },
      ]);

      mockPrisma.orderItem.findMany.mockResolvedValue([
        {
          productId: 2,
          productName: 'Wireless Headphones',
          price: new Prisma.Decimal(1999),
          quantity: 10,
          cancelledQuantity: 4,
          thumbnail: 'https://example.com/item2.jpg',
        },
      ]);

      const result = await service.getTopProducts(5);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        productId: 2,
        name: 'Wireless Headphones',
        imageUrl: 'https://example.com/item2.jpg',
        currentPrice: 1999,
        totalUnitsSold: 6,
        totalSalesValue: 11994,
      });
    });
  });
});
