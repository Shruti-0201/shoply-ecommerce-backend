import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { OrderStatus, PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';
import { AdminOrdersService } from './admin-orders.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AdminOrderSortBy, AdminOrderSortOrder } from './dto/query-admin-orders.dto.js';

describe('AdminOrdersService', () => {
  let service: AdminOrdersService;
  let prisma: PrismaService;

  const mockTx = {
    $queryRaw: vi.fn(),
    order: {
      updateMany: vi.fn(),
      findUnique: vi.fn(),
    },
    orderItem: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
    product: {
      update: vi.fn(),
    },
    orderStatusHistory: {
      create: vi.fn(),
    },
    orderItemCancellationHistory: {
      create: vi.fn(),
    },
  };

  const mockPrisma = {
    order: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    orderStatusHistory: {
      findMany: vi.fn(),
    },
    $transaction: vi.fn((cb) => cb(mockTx)),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminOrdersService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
      ],
    }).compile();

    service = module.get<AdminOrdersService>(AdminOrdersService);
    prisma = module.get<PrismaService>(PrismaService);
    vi.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('should query orders with pagination, search, and status filters', async () => {
      const mockOrders = [
        {
          id: 1,
          orderNumber: 'ORD-1001',
          customerName: 'Alice Johnson',
          customerEmail: 'alice@example.com',
          customerPhone: '9876543210',
          shippingAddress: '123 Main St',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400001',
          subtotal: new Prisma.Decimal('1000.00'),
          deliveryFee: new Prisma.Decimal('50.00'),
          total: new Prisma.Decimal('1050.00'),
          status: OrderStatus.PENDING,
          paymentMethod: PaymentMethod.COD,
          paymentStatus: PaymentStatus.PENDING,
          cancellationReason: null,
          cancelledAt: null,
          isStockRestored: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          user: { id: 10, name: 'Alice', email: 'alice@example.com' },
          items: [
            {
              id: 1,
              productId: 5,
              productName: 'Sample Product',
              thumbnail: 'https://example.com/p.jpg',
              price: new Prisma.Decimal('500.00'),
              quantity: 2,
            },
          ],
        },
      ];

      mockPrisma.order.count.mockResolvedValue(1);
      mockPrisma.order.findMany.mockResolvedValue(mockOrders);

      const result = await service.findAll({
        search: 'Alice',
        status: OrderStatus.PENDING,
        page: 1,
        limit: 10,
        sortBy: AdminOrderSortBy.CREATED_AT,
        sortOrder: AdminOrderSortOrder.DESC,
      });

      expect(prisma.order.count).toHaveBeenCalled();
      expect(prisma.order.findMany).toHaveBeenCalled();
      expect(result.total).toBe(1);
      expect(result.orders.length).toBe(1);
      expect(result.orders[0].subtotal).toBe(1000);
      expect(result.orders[0].deliveryFee).toBe(50);
      expect(result.orders[0].total).toBe(1050);
      expect(result.orders[0].totalItems).toBe(2);
    });
  });

  describe('findOne', () => {
    it('should return complete order details without exposing sensitive user credentials', async () => {
      const mockOrder = {
        id: 1,
        orderNumber: 'ORD-1001',
        customerName: 'Alice Johnson',
        customerEmail: 'alice@example.com',
        customerPhone: '9876543210',
        shippingAddress: '123 Main St',
        apartment: 'Apt 4B',
        city: 'Mumbai',
        state: 'Maharashtra',
        pincode: '400001',
        subtotal: new Prisma.Decimal('2000.00'),
        deliveryFee: new Prisma.Decimal('0.00'),
        total: new Prisma.Decimal('2000.00'),
        status: OrderStatus.CONFIRMED,
        paymentMethod: PaymentMethod.COD,
        paymentStatus: PaymentStatus.PENDING,
        cancellationReason: null,
        cancelledAt: null,
        isStockRestored: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: { id: 10, name: 'Alice', email: 'alice@example.com', role: 'CUSTOMER' },
        cancelledByUser: null,
        items: [
          {
            id: 1,
            productId: 5,
            productName: 'Sample Product',
            thumbnail: 'https://example.com/p.jpg',
            price: new Prisma.Decimal('1000.00'),
            quantity: 2,
            product: { id: 5, name: 'Sample Product', imageUrl: 'https://example.com/p.jpg', stock: 15 },
          },
        ],
        statusHistory: [],
      };

      mockPrisma.order.findUnique.mockResolvedValue(mockOrder);

      const result = await service.findOne(1);
      expect(result.id).toBe(1);
      expect(result.total).toBe(2000);
      expect(result.user).toEqual({ id: 10, name: 'Alice', email: 'alice@example.com', role: 'CUSTOMER' });
      expect((result.user as any).password).toBeUndefined();
    });

    it('should throw NotFoundException if order does not exist', async () => {
      mockPrisma.order.findUnique.mockResolvedValue(null);
      await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateStatus', () => {
    it('should allow valid transition PENDING -> CONFIRMED, log history, and preserve paymentStatus', async () => {
      const existing = {
        id: 1,
        orderNumber: 'ORD-1001',
        status: OrderStatus.PENDING,
        paymentStatus: PaymentStatus.PENDING,
        items: [],
      };

      mockTx.order.findUnique.mockResolvedValueOnce(existing);
      mockTx.order.updateMany.mockResolvedValue({ count: 1 });
      mockTx.orderStatusHistory.create.mockResolvedValue({ id: 10 });
      mockTx.order.findUnique.mockResolvedValueOnce({
        ...existing,
        status: OrderStatus.CONFIRMED,
        subtotal: 0,
        deliveryFee: 0,
        total: 0,
        items: [],
        statusHistory: [],
      });

      const result = await service.updateStatus(1, { status: OrderStatus.CONFIRMED }, 81);
      expect(mockPrisma.order.findUnique).not.toHaveBeenCalled();
      expect(mockTx.order.findUnique).toHaveBeenCalledTimes(2);
      expect(mockTx.order.updateMany).toHaveBeenCalledWith({
        where: { id: 1, status: OrderStatus.PENDING },
        data: { status: OrderStatus.CONFIRMED },
      });
      expect(mockTx.orderStatusHistory.create).toHaveBeenCalledWith({
        data: {
          orderId: 1,
          previousStatus: OrderStatus.PENDING,
          newStatus: OrderStatus.CONFIRMED,
          changedByUserId: 81,
          reason: null,
        },
      });
      expect(result.status).toBe(OrderStatus.CONFIRMED);
    });

    it('should allow cancellation of PENDING order, restore inventory, and record audit history', async () => {
      const existing = {
        id: 1,
        orderNumber: 'ORD-1001',
        status: OrderStatus.PENDING,
        paymentStatus: PaymentStatus.PENDING,
        items: [
          {
            id: 101,
            productId: 5,
            productName: 'Item 1',
            price: new Prisma.Decimal('100.00'),
            quantity: 2,
            cancelledQuantity: 0,
          },
          {
            id: 102,
            productId: 7,
            productName: 'Item 2',
            price: new Prisma.Decimal('200.00'),
            quantity: 1,
            cancelledQuantity: 0,
          },
        ],
      };

      mockTx.order.findUnique.mockResolvedValueOnce(existing);
      mockTx.order.updateMany.mockResolvedValue({ count: 1 });
      mockTx.orderItem.updateMany.mockResolvedValue({ count: 1 });
      mockTx.product.update.mockResolvedValue({ id: 5 });
      mockTx.orderItemCancellationHistory.create.mockResolvedValue({ id: 20 });
      mockTx.orderStatusHistory.create.mockResolvedValue({ id: 11 });
      mockTx.order.findUnique.mockResolvedValueOnce({
        ...existing,
        status: OrderStatus.CANCELLED,
        cancellationReason: 'Customer requested cancellation',
        isStockRestored: true,
        subtotal: 0,
        deliveryFee: 0,
        total: 0,
        items: [],
        statusHistory: [],
      });

      const result = await service.updateStatus(
        1,
        { status: OrderStatus.CANCELLED, reason: 'Customer requested cancellation' },
        81,
      );

      // Verify atomic update with isStockRestored safeguard
      expect(mockTx.order.updateMany).toHaveBeenCalledWith({
        where: {
          id: 1,
          status: { in: [OrderStatus.PENDING, OrderStatus.CONFIRMED, OrderStatus.PROCESSING] },
          isStockRestored: false,
        },
        data: {
          status: OrderStatus.CANCELLED,
          cancellationReason: 'Customer requested cancellation',
          cancelledAt: expect.any(Date),
          cancelledByUserId: 81,
          isStockRestored: true,
        },
      });

      // Verify inventory restoration
      expect(mockTx.product.update).toHaveBeenCalledWith({
        where: { id: 5 },
        data: { stock: { increment: 2 } },
      });
      expect(mockTx.product.update).toHaveBeenCalledWith({
        where: { id: 7 },
        data: { stock: { increment: 1 } },
      });

      // Verify audit history
      expect(mockTx.orderStatusHistory.create).toHaveBeenCalledWith({
        data: {
          orderId: 1,
          previousStatus: OrderStatus.PENDING,
          newStatus: OrderStatus.CANCELLED,
          changedByUserId: 81,
          reason: 'Customer requested cancellation',
        },
      });

      expect(result.status).toBe(OrderStatus.CANCELLED);
    });

    it('should reject cancellation without a reason with BadRequestException', async () => {
      const existing = {
        id: 1,
        status: OrderStatus.PENDING,
        items: [],
      };
      mockTx.order.findUnique.mockResolvedValueOnce(existing);

      await expect(
        service.updateStatus(1, { status: OrderStatus.CANCELLED, reason: '' }, 81),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject cancellation of SHIPPED order with BadRequestException', async () => {
      const existing = {
        id: 1,
        status: OrderStatus.SHIPPED,
        items: [],
      };
      mockTx.order.findUnique.mockResolvedValueOnce(existing);

      await expect(
        service.updateStatus(1, { status: OrderStatus.CANCELLED, reason: 'Cancelled late' }, 81),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject transition from terminal state DELIVERED with BadRequestException', async () => {
      const existing = {
        id: 1,
        status: OrderStatus.DELIVERED,
        items: [],
      };
      mockTx.order.findUnique.mockResolvedValueOnce(existing);

      await expect(
        service.updateStatus(1, { status: OrderStatus.CANCELLED, reason: 'Too late' }, 81),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject transition from terminal state CANCELLED with BadRequestException', async () => {
      const existing = {
        id: 1,
        status: OrderStatus.CANCELLED,
        items: [],
      };
      mockTx.order.findUnique.mockResolvedValueOnce(existing);

      await expect(
        service.updateStatus(1, { status: OrderStatus.CONFIRMED }, 81),
      ).rejects.toThrow(BadRequestException);
    });

    it('should treat sequential duplicate cancellation as idempotent no-op without restoring stock or writing history', async () => {
      const existing = {
        id: 1,
        orderNumber: 'ORD-1001',
        status: OrderStatus.CANCELLED,
        isStockRestored: true,
        cancellationReason: 'Original reason',
        cancelledAt: new Date(),
        subtotal: 0,
        deliveryFee: 0,
        total: 0,
        items: [{ id: 1, productId: 2, productName: 'Item', price: 100, quantity: 2 }],
        statusHistory: [],
      };
      mockTx.order.findUnique
        .mockResolvedValueOnce(existing)
        .mockResolvedValueOnce(existing);

      const result = await service.updateStatus(
        1,
        { status: OrderStatus.CANCELLED, reason: 'Duplicate request' },
        81,
      );

      expect(result.status).toBe(OrderStatus.CANCELLED);
      expect(mockTx.order.updateMany).not.toHaveBeenCalled();
      expect(mockTx.product.update).not.toHaveBeenCalled();
      expect(mockTx.orderStatusHistory.create).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException inside transaction if order does not exist', async () => {
      mockTx.order.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.updateStatus(999, { status: OrderStatus.CANCELLED, reason: 'Missing' }, 81),
      ).rejects.toThrow(NotFoundException);
      expect(mockPrisma.order.findUnique).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException if concurrent cancellation occurred (updateMany returns count 0)', async () => {
      const existing = {
        id: 1,
        status: OrderStatus.PENDING,
        items: [{ id: 1, productId: 2, quantity: 1 }],
      };
      mockTx.order.findUnique.mockResolvedValueOnce(existing);
      mockTx.order.updateMany.mockResolvedValue({ count: 0 }); // Concurrent collision!

      await expect(
        service.updateStatus(1, { status: OrderStatus.CANCELLED, reason: 'Duplicate attempt' }, 81),
      ).rejects.toThrow(BadRequestException);

      expect(mockPrisma.order.findUnique).not.toHaveBeenCalled();
      expect(mockTx.product.update).not.toHaveBeenCalled();
      expect(mockTx.orderStatusHistory.create).not.toHaveBeenCalled();
    });
  });

  describe('getOrderHistory', () => {
    it('should return chronological status history with safe user projection', async () => {
      mockPrisma.order.findUnique.mockResolvedValue({ id: 1 });
      const mockHistory = [
        {
          id: 10,
          orderId: 1,
          previousStatus: OrderStatus.PENDING,
          newStatus: OrderStatus.CONFIRMED,
          reason: 'Initial check',
          createdAt: new Date(),
          changedByUser: { id: 81, name: 'Admin', email: 'admin@shoply.com', role: 'ADMIN' },
        },
      ];
      mockPrisma.orderStatusHistory.findMany.mockResolvedValue(mockHistory);

      const result = await service.getOrderHistory(1);
      expect(result.length).toBe(1);
      expect(result[0].previousStatus).toBe(OrderStatus.PENDING);
      expect(result[0].newStatus).toBe(OrderStatus.CONFIRMED);
      expect(result[0].changedBy?.name).toBe('Admin');
    });

    it('should throw NotFoundException if order does not exist', async () => {
      mockPrisma.order.findUnique.mockResolvedValue(null);
      await expect(service.getOrderHistory(999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('cancelOrderItem', () => {
    it('should allow admin to partially cancel an order item with row locking and audit record', async () => {
      const existing = {
        id: 1,
        orderNumber: 'ORD-1001',
        status: OrderStatus.CONFIRMED,
        isStockRestored: false,
        subtotal: new Prisma.Decimal('1000.00'),
        deliveryFee: new Prisma.Decimal('0.00'),
        appliedDeliveryFee: new Prisma.Decimal('99.00'),
        appliedFreeDeliveryThreshold: new Prisma.Decimal('1000.00'),
        total: new Prisma.Decimal('1000.00'),
        items: [
          {
            id: 101,
            productId: 5,
            productName: 'Wireless Keyboard',
            price: new Prisma.Decimal('500.00'),
            quantity: 2,
            cancelledQuantity: 0,
          },
        ],
      };

      mockTx.order.findUnique
        .mockResolvedValueOnce(existing)
        .mockResolvedValueOnce({
          ...existing,
          subtotal: new Prisma.Decimal('500.00'),
          deliveryFee: new Prisma.Decimal('99.00'),
          total: new Prisma.Decimal('599.00'),
          user: { id: 10, name: 'Alice', email: 'alice@example.com', role: 'CUSTOMER' },
          cancelledByUser: null,
          items: [
            {
              ...existing.items[0],
              cancelledQuantity: 1,
              product: { id: 5, name: 'Wireless Keyboard', imageUrl: null, stock: 12 },
            },
          ],
          statusHistory: [],
          customerNameHistory: [],
          itemCancellationHistory: [],
        });
      mockTx.orderItem.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.product.update.mockResolvedValueOnce({ id: 5, stock: 12 });
      mockTx.order.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.orderItemCancellationHistory.create.mockResolvedValueOnce({ id: 55 });

      const result = await service.cancelOrderItem(
        1,
        101,
        { quantity: 1, reason: 'Customer support reduced quantity' },
        81,
      );

      expect(mockTx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(result.subtotal).toBe(500);
      expect(result.deliveryFee).toBe(99);
      expect(result.total).toBe(599);
      expect(result.items[0].cancelledQuantity).toBe(1);
      expect(result.items[0].activeQuantity).toBe(1);
    });
  });
});
