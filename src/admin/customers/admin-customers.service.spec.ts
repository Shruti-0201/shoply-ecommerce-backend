import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, Prisma, Role } from '@prisma/client';
import {
  AdminCustomersService,
  SAFE_ADMIN_CUSTOMER_DETAIL_SELECT,
  SAFE_ADMIN_CUSTOMER_SELECT,
} from './admin-customers.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  AdminCustomerHasOrdersFilter,
  AdminCustomerSortBy,
  AdminCustomerSortOrder,
} from './dto/query-admin-customers.dto.js';

describe('AdminCustomersService', () => {
  let service: AdminCustomersService;

  const mockTx = {
    user: {
      findUnique: vi.fn(),
      deleteMany: vi.fn(),
    },
    order: {
      findMany: vi.fn(),
      count: vi.fn(),
      deleteMany: vi.fn(),
    },
    review: {
      count: vi.fn(),
    },
    orderStatusHistory: {
      count: vi.fn(),
      deleteMany: vi.fn(),
    },
    orderItem: {
      deleteMany: vi.fn(),
    },
    product: {
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  };

  const mockPrisma = {
    user: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    order: {
      groupBy: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    review: {
      groupBy: vi.fn(),
    },
    orderStatusHistory: {
      groupBy: vi.fn(),
      findMany: vi.fn(),
    },
    product: {
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) =>
      cb(mockTx),
    ),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminCustomersService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
      ],
    }).compile();

    service = module.get<AdminCustomersService>(AdminCustomersService);
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(
      async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx),
    );
  });

  function mockEmptyEligibilityExtras() {
    mockPrisma.review.groupBy.mockResolvedValue([]);
    mockPrisma.order.groupBy
      .mockResolvedValueOnce([]) // orderCounts
      .mockResolvedValueOnce([]) // spendAggregates
      .mockResolvedValueOnce([]) // cancelledOrderCounts
      .mockResolvedValueOnce([]) // ineligibleOrderCounts
      .mockResolvedValueOnce([]); // cancelledByCounts
    mockPrisma.orderStatusHistory.groupBy.mockResolvedValue([]);
  }

  describe('findAll', () => {
    it('should enforce Role.CUSTOMER, exclude password, aggregate by userId, and compute cleanup eligibility', async () => {
      const aliceDate = new Date('2026-11-20T10:00:00.000Z');
      const bobDate = new Date('2026-11-18T10:00:00.000Z');
      const realDate = new Date('2026-11-15T10:00:00.000Z');

      mockPrisma.user.count.mockResolvedValue(3);
      mockPrisma.user.findMany.mockResolvedValue([
        {
          id: 10,
          name: 'Alice Customer',
          email: 'alice@example.com',
          createdAt: aliceDate,
        },
        {
          id: 11,
          name: 'Bob Test Cancelled',
          email: 'bob@EXAMPLE.COM',
          createdAt: bobDate,
        },
        {
          id: 12,
          name: 'Real Customer',
          email: 'real@example.org',
          createdAt: realDate,
        },
      ]);

      mockPrisma.order.groupBy
        // 1. total orderCount per userId
        .mockResolvedValueOnce([
          { userId: 10, _count: { id: 3 } },
          { userId: 11, _count: { id: 2 } },
          { userId: 12, _count: { id: 1 } },
        ])
        // 2. totalSpent per userId (excluding CANCELLED)
        .mockResolvedValueOnce([
          { userId: 10, _sum: { total: new Prisma.Decimal('2499.50') } },
          { userId: 12, _sum: { total: new Prisma.Decimal('999.00') } },
        ])
        // 3. cancelledOrderCounts
        .mockResolvedValueOnce([
          { userId: 10, _count: { id: 1 } },
          { userId: 11, _count: { id: 2 } },
        ])
        // 4. ineligibleOrderCounts (non-cancelled or stock not restored)
        .mockResolvedValueOnce([
          { userId: 10, _count: { id: 2 } },
          { userId: 12, _count: { id: 1 } },
        ])
        // 5. cancelledByCounts
        .mockResolvedValueOnce([]);

      mockPrisma.review.groupBy.mockResolvedValue([]);
      mockPrisma.orderStatusHistory.groupBy.mockResolvedValue([]);

      const result = await service.findAll({
        page: 1,
        limit: 10,
        sortBy: AdminCustomerSortBy.CREATED_AT,
        sortOrder: AdminCustomerSortOrder.DESC,
      });

      expect(mockPrisma.user.count).toHaveBeenCalledWith({
        where: { role: Role.CUSTOMER },
      });
      expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { role: Role.CUSTOMER },
          select: SAFE_ADMIN_CUSTOMER_SELECT,
          skip: 0,
          take: 10,
        }),
      );
      expect((SAFE_ADMIN_CUSTOMER_SELECT as any).password).toBeUndefined();

      expect(result).toEqual({
        customers: [
          {
            id: 10,
            name: 'Alice Customer',
            email: 'alice@example.com',
            createdAt: aliceDate,
            orderCount: 3,
            totalSpent: 2499.5,
            cancelledOrderCount: 1,
            isTestCleanupEligible: false,
          },
          {
            id: 11,
            name: 'Bob Test Cancelled',
            email: 'bob@EXAMPLE.COM',
            createdAt: bobDate,
            orderCount: 2,
            totalSpent: 0,
            cancelledOrderCount: 2,
            isTestCleanupEligible: true,
          },
          {
            id: 12,
            name: 'Real Customer',
            email: 'real@example.org',
            createdAt: realDate,
            orderCount: 1,
            totalSpent: 999,
            cancelledOrderCount: 0,
            isTestCleanupEligible: false,
          },
        ],
        total: 3,
        page: 1,
        limit: 10,
        totalPages: 1,
      });
    });

    it('should mark @example.com account with reviews as NOT eligible', async () => {
      mockPrisma.user.count.mockResolvedValue(1);
      mockPrisma.user.findMany.mockResolvedValue([
        {
          id: 20,
          name: 'Reviewer Test',
          email: 'reviewer@example.com',
          createdAt: new Date('2026-11-20T10:00:00.000Z'),
        },
      ]);

      mockPrisma.order.groupBy
        .mockResolvedValueOnce([]) // orderCounts
        .mockResolvedValueOnce([]) // spendAggregates
        .mockResolvedValueOnce([]) // cancelledOrderCounts
        .mockResolvedValueOnce([]) // ineligibleOrderCounts
        .mockResolvedValueOnce([]); // cancelledByCounts
      mockPrisma.review.groupBy.mockResolvedValue([
        { userId: 20, _count: { id: 1 } },
      ]);
      mockPrisma.orderStatusHistory.groupBy.mockResolvedValue([]);

      const result = await service.findAll({});
      expect(result.customers[0].isTestCleanupEligible).toBe(false);
    });

    it('should support case-insensitive search across name and email while preserving Role.CUSTOMER', async () => {
      mockPrisma.user.count.mockResolvedValue(0);
      mockPrisma.user.findMany.mockResolvedValue([]);

      const result = await service.findAll({ search: 'alice@' });

      expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            role: Role.CUSTOMER,
            OR: [
              { name: { contains: 'alice@', mode: 'insensitive' } },
              { email: { contains: 'alice@', mode: 'insensitive' } },
            ],
          },
          select: SAFE_ADMIN_CUSTOMER_SELECT,
        }),
      );
      expect(mockPrisma.order.groupBy).not.toHaveBeenCalled();
      expect(result.customers).toEqual([]);
      expect(result.total).toBe(0);
      expect(result.totalPages).toBe(1);
    });

    it('should filter WITH_ORDERS and NO_ORDERS accurately with pagination', async () => {
      const users = [
        { id: 1, name: 'Zero Orders', email: 'z@example.com', createdAt: new Date('2026-11-01') },
        { id: 2, name: 'Two Orders', email: 't@example.com', createdAt: new Date('2026-11-02') },
        { id: 3, name: 'One Order', email: 'o@example.com', createdAt: new Date('2026-11-03') },
      ];

      mockPrisma.user.findMany.mockResolvedValue(users);
      mockPrisma.order.groupBy
        .mockResolvedValueOnce([
          { userId: 2, _count: { id: 2 } },
          { userId: 3, _count: { id: 1 } },
        ])
        .mockResolvedValueOnce([
          { userId: 2, _sum: { total: new Prisma.Decimal('1500') } },
          { userId: 3, _sum: { total: new Prisma.Decimal('500') } },
        ])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { userId: 2, _count: { id: 2 } },
          { userId: 3, _count: { id: 1 } },
        ])
        .mockResolvedValueOnce([]);
      mockPrisma.review.groupBy.mockResolvedValue([]);
      mockPrisma.orderStatusHistory.groupBy.mockResolvedValue([]);

      const withOrdersRes = await service.findAll({
        hasOrders: AdminCustomerHasOrdersFilter.WITH_ORDERS,
        sortBy: AdminCustomerSortBy.ORDER_COUNT,
        sortOrder: AdminCustomerSortOrder.DESC,
        page: 1,
        limit: 1,
      });

      expect(withOrdersRes.total).toBe(2);
      expect(withOrdersRes.totalPages).toBe(2);
      expect(withOrdersRes.customers).toHaveLength(1);
      expect(withOrdersRes.customers[0].id).toBe(2);

      vi.clearAllMocks();
      mockPrisma.user.findMany.mockResolvedValue(users);
      mockEmptyEligibilityExtras();
      mockPrisma.order.groupBy.mockReset();
      mockPrisma.order.groupBy
        .mockResolvedValueOnce([
          { userId: 2, _count: { id: 2 } },
          { userId: 3, _count: { id: 1 } },
        ])
        .mockResolvedValueOnce([
          { userId: 2, _sum: { total: new Prisma.Decimal('1500') } },
          { userId: 3, _sum: { total: new Prisma.Decimal('500') } },
        ])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { userId: 2, _count: { id: 2 } },
          { userId: 3, _count: { id: 1 } },
        ])
        .mockResolvedValueOnce([]);
      mockPrisma.review.groupBy.mockResolvedValue([]);
      mockPrisma.orderStatusHistory.groupBy.mockResolvedValue([]);

      const noOrdersRes = await service.findAll({
        hasOrders: AdminCustomerHasOrdersFilter.NO_ORDERS,
        page: 1,
        limit: 10,
      });

      expect(noOrdersRes.total).toBe(1);
      expect(noOrdersRes.customers.map((c) => c.id)).toEqual([1]);
      expect(noOrdersRes.customers[0].orderCount).toBe(0);
      expect(noOrdersRes.customers[0].totalSpent).toBe(0);
      expect(noOrdersRes.customers[0].isTestCleanupEligible).toBe(true);
    });
  });

  describe('removeTestCustomer', () => {
    it('should delete an eligible @example.com customer and dependent cancelled order records in exact FK order without modifying inventory', async () => {
      const callOrder: string[] = [];

      mockTx.user.findUnique.mockResolvedValue({
        id: 182,
        name: 'Stage 7.6A Customer',
        email: 'stage76a.manual.customer@EXAMPLE.com',
        role: Role.CUSTOMER,
      });
      mockTx.order.findMany.mockResolvedValue([
        {
          id: 60,
          orderNumber: 'SHP-60',
          status: OrderStatus.CANCELLED,
          isStockRestored: true,
        },
        {
          id: 61,
          orderNumber: 'SHP-61',
          status: OrderStatus.CANCELLED,
          isStockRestored: true,
        },
      ]);
      mockTx.review.count.mockResolvedValue(0);
      mockTx.order.count.mockResolvedValue(0);
      mockTx.orderStatusHistory.count.mockResolvedValue(0);

      mockTx.orderStatusHistory.deleteMany.mockImplementation(async () => {
        callOrder.push('orderStatusHistory.deleteMany');
        return { count: 2 };
      });
      mockTx.orderItem.deleteMany.mockImplementation(async () => {
        callOrder.push('orderItem.deleteMany');
        return { count: 2 };
      });
      mockTx.order.deleteMany.mockImplementation(async () => {
        callOrder.push('order.deleteMany');
        return { count: 2 };
      });
      mockTx.user.deleteMany.mockImplementation(async () => {
        callOrder.push('user.deleteMany');
        return { count: 1 };
      });

      const result = await service.removeTestCustomer(182);

      expect(result).toEqual({
        success: true,
        message:
          'Test customer "stage76a.manual.customer@EXAMPLE.com" (ID #182) and 2 cancelled order(s) permanently deleted.',
        deletedCustomerId: 182,
        deletedEmail: 'stage76a.manual.customer@EXAMPLE.com',
        deletedOrdersCount: 2,
      });

      // Exact deletion sequence
      expect(callOrder).toEqual([
        'orderStatusHistory.deleteMany',
        'orderItem.deleteMany',
        'order.deleteMany',
        'user.deleteMany',
      ]);

      // Scoped deletes (no unrelated customers or orders affected)
      expect(mockTx.orderStatusHistory.deleteMany).toHaveBeenCalledWith({
        where: { orderId: { in: [60, 61] } },
      });
      expect(mockTx.orderItem.deleteMany).toHaveBeenCalledWith({
        where: { orderId: { in: [60, 61] } },
      });
      expect(mockTx.order.deleteMany).toHaveBeenCalledWith({
        where: {
          id: { in: [60, 61] },
          userId: 182,
          status: OrderStatus.CANCELLED,
          isStockRestored: true,
        },
      });
      expect(mockTx.user.deleteMany).toHaveBeenCalledWith({
        where: {
          id: 182,
          role: Role.CUSTOMER,
        },
      });

      // Product inventory never touched
      expect(mockTx.product.update).not.toHaveBeenCalled();
      expect(mockTx.product.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.product.update).not.toHaveBeenCalled();
      expect(mockPrisma.product.updateMany).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException (404) when customer ID does not exist or on repeated deletion', async () => {
      mockTx.user.findUnique.mockResolvedValue(null);

      await expect(service.removeTestCustomer(9999)).rejects.toThrow(
        NotFoundException,
      );
      expect(mockTx.orderStatusHistory.deleteMany).not.toHaveBeenCalled();
      expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
    });

    it('should reject deletion of ADMIN accounts', async () => {
      mockTx.user.findUnique.mockResolvedValue({
        id: 81,
        name: 'Shoply Admin',
        email: 'admin@example.com',
        role: Role.ADMIN,
      });

      await expect(service.removeTestCustomer(81)).rejects.toThrow(
        BadRequestException,
      );
      expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
    });

    it('should reject deletion of non-@example.com customer accounts', async () => {
      mockTx.user.findUnique.mockResolvedValue({
        id: 58,
        name: 'Test Customer',
        email: 'customer@example.org',
        role: Role.CUSTOMER,
      });

      await expect(service.removeTestCustomer(58)).rejects.toThrow(
        BadRequestException,
      );
      expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
    });

    it('should reject deletion if customer has active / non-cancelled orders', async () => {
      mockTx.user.findUnique.mockResolvedValue({
        id: 200,
        name: 'Active Test',
        email: 'active@example.com',
        role: Role.CUSTOMER,
      });
      mockTx.order.findMany.mockResolvedValue([
        {
          id: 70,
          orderNumber: 'SHP-70',
          status: OrderStatus.PENDING,
          isStockRestored: false,
        },
      ]);

      await expect(service.removeTestCustomer(200)).rejects.toThrow(
        ConflictException,
      );
      expect(mockTx.orderStatusHistory.deleteMany).not.toHaveBeenCalled();
      expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
    });

    it('should reject deletion if a cancelled order does not have stock restored (isStockRestored = false)', async () => {
      mockTx.user.findUnique.mockResolvedValue({
        id: 201,
        name: 'Unrestored Test',
        email: 'unrestored@example.com',
        role: Role.CUSTOMER,
      });
      mockTx.order.findMany.mockResolvedValue([
        {
          id: 71,
          orderNumber: 'SHP-71',
          status: OrderStatus.CANCELLED,
          isStockRestored: false,
        },
      ]);

      await expect(service.removeTestCustomer(201)).rejects.toThrow(
        ConflictException,
      );
      expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
    });

    it('should reject deletion if associated reviews exist', async () => {
      mockTx.user.findUnique.mockResolvedValue({
        id: 202,
        name: 'Reviewer Test',
        email: 'reviewer@example.com',
        role: Role.CUSTOMER,
      });
      mockTx.order.findMany.mockResolvedValue([]);
      mockTx.review.count.mockResolvedValue(1);

      await expect(service.removeTestCustomer(202)).rejects.toThrow(
        ConflictException,
      );
      expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
    });

    it('should reject deletion if user is referenced as cancelling actor or audit actor outside scope', async () => {
      mockTx.user.findUnique.mockResolvedValue({
        id: 203,
        name: 'Referenced Test',
        email: 'referenced@example.com',
        role: Role.CUSTOMER,
      });
      mockTx.order.findMany.mockResolvedValue([]);
      mockTx.review.count.mockResolvedValue(0);
      mockTx.order.count.mockResolvedValue(1);
      mockTx.orderStatusHistory.count.mockResolvedValue(0);

      await expect(service.removeTestCustomer(203)).rejects.toThrow(
        ConflictException,
      );
      expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
    });

    it('should abort and propagate transaction failure when deletion fails mid-transaction', async () => {
      mockTx.user.findUnique.mockResolvedValue({
        id: 182,
        name: 'Stage 7.6A Customer',
        email: 'stage76a.manual.customer@example.com',
        role: Role.CUSTOMER,
      });
      mockTx.order.findMany.mockResolvedValue([
        {
          id: 60,
          orderNumber: 'SHP-60',
          status: OrderStatus.CANCELLED,
          isStockRestored: true,
        },
      ]);
      mockTx.review.count.mockResolvedValue(0);
      mockTx.order.count.mockResolvedValue(0);
      mockTx.orderStatusHistory.count.mockResolvedValue(0);

      mockTx.orderStatusHistory.deleteMany.mockResolvedValue({ count: 1 });
      mockTx.orderItem.deleteMany.mockResolvedValue({ count: 1 });
      mockTx.order.deleteMany.mockRejectedValue(
        new Error('Simulated DB failure mid-transaction'),
      );

      await expect(service.removeTestCustomer(182)).rejects.toThrow(
        'Simulated DB failure mid-transaction',
      );
      // User deletion must not execute after failure
      expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('findOne', () => {
    it('should return customer details, separate recipient from account owner, exclude password, and compute stats strictly by userId', async () => {
      const regDate = new Date('2026-11-18T09:56:44.453Z');
      const order1Date = new Date('2026-11-27T06:39:58.706Z');
      const order2Date = new Date('2026-11-20T15:51:36.839Z');

      mockPrisma.user.findFirst.mockResolvedValue({
        id: 58,
        name: 'Test Customer',
        email: 'customer@example.com',
        role: Role.CUSTOMER,
        createdAt: regDate,
      });

      mockPrisma.order.findMany.mockResolvedValue([
        {
          id: 37,
          orderNumber: 'SHP-20261127-B2EBE9B4',
          createdAt: order1Date,
          updatedAt: order1Date,
          status: OrderStatus.CANCELLED,
          paymentMethod: 'COD',
          paymentStatus: 'PENDING',
          subtotal: new Prisma.Decimal('1899.00'),
          deliveryFee: new Prisma.Decimal('0.00'),
          total: new Prisma.Decimal('1899.00'),
          cancellationReason: null,
          cancelledAt: null,
          isStockRestored: false,
          customerName: 'Test Recipient',
          customerPhone: '9876543221',
          customerEmail: 'recipient@example.com',
          shippingAddress: 'Near Star Pales',
          apartment: 'Sunshine building',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400000',
          items: [
            {
              id: 37,
              productId: 11,
              productName: 'Running Shoes',
              thumbnail: '/products/fashion/running-shoes.jpg',
              price: new Prisma.Decimal('1899.00'),
              quantity: 1,
            },
          ],
          statusHistory: [], // older order with no recorded history entries
        },
        {
          id: 12,
          orderNumber: 'SHP-20261120-674697F9',
          createdAt: order2Date,
          updatedAt: order2Date,
          status: OrderStatus.PROCESSING,
          paymentMethod: 'COD',
          paymentStatus: 'PENDING',
          subtotal: new Prisma.Decimal('2999.00'),
          deliveryFee: new Prisma.Decimal('0.00'),
          total: new Prisma.Decimal('2999.00'),
          cancellationReason: null,
          cancelledAt: null,
          isStockRestored: false,
          customerName: 'Test Customer',
          customerPhone: '9876543211',
          customerEmail: 'customer@example.com',
          shippingAddress: 'Star Apartments',
          apartment: 'A-1',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400061',
          items: [
            {
              id: 12,
              productId: 6,
              productName: 'Smart Watch',
              thumbnail: '/products/electronics/smart-watch.jpg',
              price: new Prisma.Decimal('2999.00'),
              quantity: 1,
            },
          ],
          statusHistory: [
            {
              id: 1,
              previousStatus: OrderStatus.PENDING,
              newStatus: OrderStatus.PROCESSING,
              reason: 'Verified',
              createdAt: order2Date,
              changedByUser: {
                id: 81,
                name: 'Shoply Administrator',
                email: 'admin@shoply.com',
                role: Role.ADMIN,
              },
            },
          ],
        },
      ]);

      const result = await service.findOne(58);

      // Enforces Role.CUSTOMER and safe select
      expect(mockPrisma.user.findFirst).toHaveBeenCalledWith({
        where: { id: 58, role: Role.CUSTOMER },
        select: SAFE_ADMIN_CUSTOMER_DETAIL_SELECT,
      });
      expect((SAFE_ADMIN_CUSTOMER_DETAIL_SELECT as any).password).toBeUndefined();

      // Associates orders strictly by Order.userId
      expect(mockPrisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 58 },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
      );

      expect(result.name).toBe('Test Customer');
      expect(result.email).toBe('customer@example.com');
      expect((result as any).password).toBeUndefined();
      expect(result.orderCount).toBe(2); // Includes CANCELLED
      expect(result.cancelledOrderCount).toBe(1);
      expect(result.totalSpent).toBe(2999); // Excludes CANCELLED (1899)

      // Delivery recipient does not replace account owner
      expect(result.orders[0].shippingRecipient).toEqual({
        name: 'Test Recipient',
        phone: '9876543221',
        email: 'recipient@example.com',
        address: 'Near Star Pales',
        apartment: 'Sunshine building',
        city: 'Mumbai',
        state: 'Maharashtra',
        postalCode: '400000',
        country: 'India',
      });
      // Missing historical status entries are NOT fabricated
      expect(result.orders[0].statusHistory).toEqual([]);
      expect(result.orders[1].statusHistory).toHaveLength(1);
      expect(result.orders[1].statusHistory[0].actor?.email).toBe('admin@shoply.com');
    });

    it('should throw NotFoundException for nonexistent customer or ADMIN account', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(null);
      await expect(service.findOne(81)).rejects.toThrow(NotFoundException);
      expect(mockPrisma.order.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getCustomerOrderHistory', () => {
    it('should verify Order.userId ownership and return history without fabricating empty entries', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({ id: 58 });
      mockPrisma.order.findFirst.mockResolvedValue({ id: 37 });
      mockPrisma.orderStatusHistory.findMany.mockResolvedValue([]);

      const result = await service.getCustomerOrderHistory(58, 37);

      expect(mockPrisma.order.findFirst).toHaveBeenCalledWith({
        where: { id: 37, userId: 58 },
        select: { id: true },
      });
      expect(result).toEqual([]);
    });

    it('should throw NotFoundException if requested order belongs to a different customer', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({ id: 58 });
      mockPrisma.order.findFirst.mockResolvedValue(null);

      await expect(service.getCustomerOrderHistory(58, 60)).rejects.toThrow(
        NotFoundException,
      );
      expect(mockPrisma.orderStatusHistory.findMany).not.toHaveBeenCalled();
    });
  });
});
