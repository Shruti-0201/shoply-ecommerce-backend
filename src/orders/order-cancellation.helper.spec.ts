import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  cancelOrderInTransaction,
  cancelOrderItemInTransaction,
} from './order-cancellation.helper.js';

describe('Order Cancellation Helper Unit Tests', () => {
  let mockTx: {
    $queryRaw: ReturnType<typeof vi.fn>;
    order: {
      findUnique: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    orderItem: {
      updateMany: ReturnType<typeof vi.fn>;
    };
    product: {
      update: ReturnType<typeof vi.fn>;
    };
    orderStatusHistory: {
      create: ReturnType<typeof vi.fn>;
    };
    orderItemCancellationHistory: {
      create: ReturnType<typeof vi.fn>;
    };
  };
  let mockPrisma: PrismaService;

  beforeEach(() => {
    mockTx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 21 }]),
      order: {
        findUnique: vi.fn(),
        updateMany: vi.fn(),
      },
      orderItem: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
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

    mockPrisma = {
      $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as PrismaService;
  });

  describe('cancelOrderInTransaction', () => {
    it.each([
      OrderStatus.PENDING,
      OrderStatus.CONFIRMED,
      OrderStatus.PROCESSING,
    ])(
      'locks Order row, cancels customer-owned %s order, restores remaining stock once, and writes histories',
      async (status) => {
        mockTx.order.findUnique.mockResolvedValueOnce({
          id: 21,
          userId: 77,
          status,
          isStockRestored: false,
          items: [
            {
              id: 201,
              productId: 3,
              productName: 'Item A',
              price: new Prisma.Decimal('400.00'),
              quantity: 2,
              cancelledQuantity: 0,
            },
            {
              id: 202,
              productId: 8,
              productName: 'Item B',
              price: new Prisma.Decimal('250.00'),
              quantity: 3,
              cancelledQuantity: 1, // 1 already partially cancelled earlier
            },
          ],
        });
        mockTx.order.updateMany.mockResolvedValueOnce({ count: 1 });
        mockTx.product.update.mockResolvedValue({});
        mockTx.orderStatusHistory.create.mockResolvedValue({ id: 99 });
        mockTx.orderItemCancellationHistory.create.mockResolvedValue({ id: 100 });

        const expected = { id: 21, status: OrderStatus.CANCELLED };
        const result = await cancelOrderInTransaction(mockPrisma, {
          orderId: 21,
          reason: '   Customer   cancelled   order   ',
          actorUserId: 77,
          enforceOwnerUserId: 77,
          loadOrder: async () => expected,
        });

        expect(result).toEqual(expected);
        expect(mockTx.$queryRaw).toHaveBeenCalledTimes(1);
        expect(mockTx.order.updateMany).toHaveBeenCalledWith({
          where: {
            id: 21,
            userId: 77,
            status: {
              in: [
                OrderStatus.PENDING,
                OrderStatus.CONFIRMED,
                OrderStatus.PROCESSING,
              ],
            },
            isStockRestored: false,
          },
          data: {
            status: OrderStatus.CANCELLED,
            cancellationReason: 'Customer cancelled order',
            cancelledAt: expect.any(Date),
            cancelledByUserId: 77,
            isStockRestored: true,
          },
        });
        expect(mockTx.orderItem.updateMany).toHaveBeenCalledTimes(2);
        expect(mockTx.orderItem.updateMany).toHaveBeenNthCalledWith(1, {
          where: { id: 201, orderId: 21, cancelledQuantity: 0 },
          data: { cancelledQuantity: 2 },
        });
        expect(mockTx.orderItem.updateMany).toHaveBeenNthCalledWith(2, {
          where: { id: 202, orderId: 21, cancelledQuantity: 1 },
          data: { cancelledQuantity: 3 },
        });
        expect(mockTx.product.update).toHaveBeenCalledTimes(2);
        expect(mockTx.product.update).toHaveBeenNthCalledWith(1, {
          where: { id: 3 },
          data: { stock: { increment: 2 } },
        });
        // Restores ONLY remaining 2 units of Item B (3 - 1 already cancelled)
        expect(mockTx.product.update).toHaveBeenNthCalledWith(2, {
          where: { id: 8 },
          data: { stock: { increment: 2 } },
        });
        expect(mockTx.orderItemCancellationHistory.create).toHaveBeenCalledTimes(2);
        expect(mockTx.orderStatusHistory.create).toHaveBeenCalledWith({
          data: {
            orderId: 21,
            previousStatus: status,
            newStatus: OrderStatus.CANCELLED,
            changedByUserId: 77,
            reason: 'Customer cancelled order',
          },
        });
      },
    );

    it('skips already-fully-cancelled items when completing full-order cancellation', async () => {
      mockTx.order.findUnique.mockResolvedValueOnce({
        id: 21,
        userId: 77,
        status: OrderStatus.PENDING,
        isStockRestored: false,
        items: [
          {
            id: 201,
            productId: 3,
            productName: 'Already Cancelled Line',
            price: new Prisma.Decimal('400.00'),
            quantity: 2,
            cancelledQuantity: 2,
          },
          {
            id: 202,
            productId: 8,
            productName: 'Remaining Line',
            price: new Prisma.Decimal('300.00'),
            quantity: 1,
            cancelledQuantity: 0,
          },
        ],
      });
      mockTx.order.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.product.update.mockResolvedValue({});
      mockTx.orderStatusHistory.create.mockResolvedValue({ id: 99 });

      await cancelOrderInTransaction(mockPrisma, {
        orderId: 21,
        reason: 'Cancel remaining order',
        actorUserId: 77,
        enforceOwnerUserId: 77,
        loadOrder: async () => ({ id: 21 }),
      });

      expect(mockTx.product.update).toHaveBeenCalledTimes(1);
      expect(mockTx.product.update).toHaveBeenCalledWith({
        where: { id: 8 },
        data: { stock: { increment: 1 } },
      });
      expect(mockTx.orderItemCancellationHistory.create).toHaveBeenCalledTimes(1);
    });

    it('throws 404 NotFoundException when order is missing or owned by another customer', async () => {
      mockTx.order.findUnique.mockResolvedValueOnce(null);
      await expect(
        cancelOrderInTransaction(mockPrisma, {
          orderId: 999,
          reason: 'Missing order',
          actorUserId: 77,
          enforceOwnerUserId: 77,
          loadOrder: async () => null,
        }),
      ).rejects.toThrow(NotFoundException);

      mockTx.order.findUnique.mockResolvedValueOnce({
        id: 21,
        userId: 88,
        status: OrderStatus.PENDING,
        isStockRestored: false,
        items: [],
      });
      await expect(
        cancelOrderInTransaction(mockPrisma, {
          orderId: 21,
          reason: 'Cross customer attempt',
          actorUserId: 77,
          enforceOwnerUserId: 77,
          loadOrder: async () => null,
        }),
      ).rejects.toThrow(NotFoundException);
      expect(mockTx.order.updateMany).not.toHaveBeenCalled();
    });

    it.each([
      OrderStatus.SHIPPED,
      OrderStatus.DELIVERED,
      OrderStatus.CANCELLED,
    ])('rejects customer cancellation for %s status', async (status) => {
      mockTx.order.findUnique.mockResolvedValueOnce({
        id: 21,
        userId: 77,
        status,
        isStockRestored: status === OrderStatus.CANCELLED,
        items: [{ id: 1, productId: 3, quantity: 2, cancelledQuantity: 0 }],
      });

      await expect(
        cancelOrderInTransaction(mockPrisma, {
          orderId: 21,
          reason: 'Attempted late cancel',
          actorUserId: 77,
          enforceOwnerUserId: 77,
          allowAlreadyCancelledNoOp: false,
          loadOrder: async () => null,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(mockTx.order.updateMany).not.toHaveBeenCalled();
      expect(mockTx.product.update).not.toHaveBeenCalled();
      expect(mockTx.orderStatusHistory.create).not.toHaveBeenCalled();
    });

    it('blocks duplicate stock restoration when concurrent updateMany affects 0 rows', async () => {
      mockTx.order.findUnique.mockResolvedValueOnce({
        id: 21,
        userId: 77,
        status: OrderStatus.PROCESSING,
        isStockRestored: false,
        items: [{ id: 1, productId: 3, quantity: 2, cancelledQuantity: 0 }],
      });
      mockTx.order.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        cancelOrderInTransaction(mockPrisma, {
          orderId: 21,
          reason: 'Concurrent race',
          actorUserId: 77,
          enforceOwnerUserId: 77,
          loadOrder: async () => null,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(mockTx.product.update).not.toHaveBeenCalled();
      expect(mockTx.orderStatusHistory.create).not.toHaveBeenCalled();
    });
  });

  describe('cancelOrderItemInTransaction', () => {
    it('cancels partial quantity, restores exact stock, recalculates totals, and preserves order status', async () => {
      mockTx.order.findUnique.mockResolvedValueOnce({
        id: 50,
        userId: 77,
        status: OrderStatus.CONFIRMED,
        isStockRestored: false,
        subtotal: new Prisma.Decimal('1600.00'),
        deliveryFee: new Prisma.Decimal('0.00'),
        appliedDeliveryFee: new Prisma.Decimal('99.00'),
        appliedFreeDeliveryThreshold: new Prisma.Decimal('1000.00'),
        total: new Prisma.Decimal('1600.00'),
        items: [
          {
            id: 501,
            productId: 10,
            productName: 'Ceramic Mug',
            price: new Prisma.Decimal('400.00'),
            quantity: 3,
            cancelledQuantity: 0,
          },
          {
            id: 502,
            productId: 11,
            productName: 'Coffee Beans',
            price: new Prisma.Decimal('400.00'),
            quantity: 1,
            cancelledQuantity: 0,
          },
        ],
      });
      mockTx.order.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.product.update.mockResolvedValueOnce({ id: 10, stock: 21 });
      mockTx.orderItemCancellationHistory.create.mockResolvedValueOnce({ id: 901 });

      const result = await cancelOrderItemInTransaction(mockPrisma, {
        orderId: 50,
        orderItemId: 501,
        quantity: 1,
        reason: '  Only need two mugs  ',
        actorUserId: 77,
        enforceOwnerUserId: 77,
        loadOrder: async () => ({ id: 50, status: OrderStatus.CONFIRMED }),
      });

      expect(result).toEqual({ id: 50, status: OrderStatus.CONFIRMED });
      expect(mockTx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(mockTx.orderItem.updateMany).toHaveBeenCalledWith({
        where: { id: 501, orderId: 50, cancelledQuantity: 0 },
        data: { cancelledQuantity: 1 },
      });
      expect(mockTx.product.update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: { stock: { increment: 1 } },
      });
      // Remaining subtotal: (3-1)*400 + 1*400 = 1200 >= 1000 threshold -> deliveryFee stays 0
      expect(mockTx.order.updateMany).toHaveBeenCalledWith({
        where: {
          id: 50,
          userId: 77,
          status: {
            in: [
              OrderStatus.PENDING,
              OrderStatus.CONFIRMED,
              OrderStatus.PROCESSING,
            ],
          },
          isStockRestored: false,
        },
        data: {
          subtotal: new Prisma.Decimal('1200'),
          deliveryFee: new Prisma.Decimal('0'),
          total: new Prisma.Decimal('1200'),
        },
      });
      expect(mockTx.orderItemCancellationHistory.create).toHaveBeenCalledWith({
        data: {
          orderId: 50,
          orderItemId: 501,
          productId: 10,
          productNameSnapshot: 'Ceramic Mug',
          unitPrice: new Prisma.Decimal('400.00'),
          cancelledQuantity: 1,
          reason: 'Only need two mugs',
          changedByUserId: 77,
        },
      });
      expect(mockTx.orderStatusHistory.create).not.toHaveBeenCalled();
    });

    it('re-applies snapshot delivery fee when partial cancellation drops subtotal below threshold', async () => {
      mockTx.order.findUnique.mockResolvedValueOnce({
        id: 51,
        userId: 77,
        status: OrderStatus.PENDING,
        isStockRestored: false,
        subtotal: new Prisma.Decimal('1200.00'),
        deliveryFee: new Prisma.Decimal('0.00'),
        appliedDeliveryFee: new Prisma.Decimal('99.00'),
        appliedFreeDeliveryThreshold: new Prisma.Decimal('1000.00'),
        total: new Prisma.Decimal('1200.00'),
        items: [
          {
            id: 511,
            productId: 10,
            productName: 'Ceramic Mug',
            price: new Prisma.Decimal('400.00'),
            quantity: 3,
            cancelledQuantity: 0,
          },
        ],
      });
      mockTx.order.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.product.update.mockResolvedValueOnce({});
      mockTx.orderItemCancellationHistory.create.mockResolvedValueOnce({ id: 902 });

      await cancelOrderItemInTransaction(mockPrisma, {
        orderId: 51,
        orderItemId: 511,
        quantity: 2,
        reason: 'Keep only one',
        actorUserId: 77,
        enforceOwnerUserId: 77,
        loadOrder: async () => ({ id: 51 }),
      });

      // Remaining subtotal: 1 * 400 = 400 < 1000 -> appliedDeliveryFee 99 -> total 499
      expect(mockTx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            subtotal: new Prisma.Decimal('400'),
            deliveryFee: new Prisma.Decimal('99.00'),
            total: new Prisma.Decimal('499'),
          },
        }),
      );
    });

    it('preserves existing deliveryFee for historical orders with null snapshots', async () => {
      mockTx.order.findUnique.mockResolvedValueOnce({
        id: 52,
        userId: 77,
        status: OrderStatus.PROCESSING,
        isStockRestored: false,
        subtotal: new Prisma.Decimal('1200.00'),
        deliveryFee: new Prisma.Decimal('49.00'),
        appliedDeliveryFee: null,
        appliedFreeDeliveryThreshold: null,
        total: new Prisma.Decimal('1249.00'),
        items: [
          {
            id: 521,
            productId: 10,
            productName: 'Vintage Item',
            price: new Prisma.Decimal('600.00'),
            quantity: 2,
            cancelledQuantity: 0,
          },
        ],
      });
      mockTx.order.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.product.update.mockResolvedValueOnce({});
      mockTx.orderItemCancellationHistory.create.mockResolvedValueOnce({ id: 903 });

      await cancelOrderItemInTransaction(mockPrisma, {
        orderId: 52,
        orderItemId: 521,
        quantity: 1,
        reason: 'Reduce to 1',
        actorUserId: 77,
        enforceOwnerUserId: 77,
        loadOrder: async () => ({ id: 52 }),
      });

      expect(mockTx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            subtotal: new Prisma.Decimal('600'),
            deliveryFee: new Prisma.Decimal('49.00'),
            total: new Prisma.Decimal('649'),
          },
        }),
      );
    });

    it('transitions Order to CANCELLED and zeros totals when last active item quantity is cancelled', async () => {
      mockTx.order.findUnique.mockResolvedValueOnce({
        id: 53,
        userId: 77,
        status: OrderStatus.PENDING,
        isStockRestored: false,
        subtotal: new Prisma.Decimal('400.00'),
        deliveryFee: new Prisma.Decimal('99.00'),
        appliedDeliveryFee: new Prisma.Decimal('99.00'),
        appliedFreeDeliveryThreshold: new Prisma.Decimal('1000.00'),
        total: new Prisma.Decimal('499.00'),
        items: [
          {
            id: 531,
            productId: 10,
            productName: 'Mug',
            price: new Prisma.Decimal('400.00'),
            quantity: 2,
            cancelledQuantity: 1,
          },
          {
            id: 532,
            productId: 11,
            productName: 'Lid',
            price: new Prisma.Decimal('100.00'),
            quantity: 1,
            cancelledQuantity: 1, // Already cancelled earlier
          },
        ],
      });
      mockTx.order.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.product.update.mockResolvedValueOnce({});
      mockTx.orderItemCancellationHistory.create.mockResolvedValueOnce({ id: 904 });
      mockTx.orderStatusHistory.create.mockResolvedValueOnce({ id: 905 });

      await cancelOrderItemInTransaction(mockPrisma, {
        orderId: 53,
        orderItemId: 531,
        quantity: 1,
        reason: 'Cancel last unit',
        actorUserId: 90, // e.g., admin
        loadOrder: async () => ({ id: 53, status: OrderStatus.CANCELLED }),
      });

      expect(mockTx.order.updateMany).toHaveBeenCalledWith({
        where: {
          id: 53,
          status: {
            in: [
              OrderStatus.PENDING,
              OrderStatus.CONFIRMED,
              OrderStatus.PROCESSING,
            ],
          },
          isStockRestored: false,
        },
        data: {
          subtotal: new Prisma.Decimal(0),
          deliveryFee: new Prisma.Decimal(0),
          total: new Prisma.Decimal(0),
          status: OrderStatus.CANCELLED,
          isStockRestored: true,
          cancelledAt: expect.any(Date),
          cancelledByUserId: 90,
          cancellationReason: 'Cancel last unit',
        },
      });
      expect(mockTx.orderStatusHistory.create).toHaveBeenCalledWith({
        data: {
          orderId: 53,
          previousStatus: OrderStatus.PENDING,
          newStatus: OrderStatus.CANCELLED,
          changedByUserId: 90,
          reason: 'Cancel last unit',
        },
      });
    });

    it('rejects cancelling more than active remaining quantity, nonexistent items, and non-cancellable statuses', async () => {
      mockTx.order.findUnique.mockResolvedValueOnce({
        id: 54,
        userId: 77,
        status: OrderStatus.CONFIRMED,
        isStockRestored: false,
        items: [
          {
            id: 541,
            productId: 10,
            productName: 'Mug',
            price: new Prisma.Decimal('400.00'),
            quantity: 3,
            cancelledQuantity: 2,
          },
        ],
      });

      await expect(
        cancelOrderItemInTransaction(mockPrisma, {
          orderId: 54,
          orderItemId: 541,
          quantity: 2, // Only 1 left!
          reason: 'Too many',
          actorUserId: 77,
          enforceOwnerUserId: 77,
          loadOrder: async () => null,
        }),
      ).rejects.toThrow(BadRequestException);

      mockTx.order.findUnique.mockResolvedValueOnce({
        id: 54,
        userId: 77,
        status: OrderStatus.CONFIRMED,
        isStockRestored: false,
        items: [
          {
            id: 541,
            productId: 10,
            productName: 'Mug',
            price: new Prisma.Decimal('400.00'),
            quantity: 3,
            cancelledQuantity: 0,
          },
        ],
      });

      await expect(
        cancelOrderItemInTransaction(mockPrisma, {
          orderId: 54,
          orderItemId: 9999, // Wrong itemId
          quantity: 1,
          reason: 'Wrong item',
          actorUserId: 77,
          enforceOwnerUserId: 77,
          loadOrder: async () => null,
        }),
      ).rejects.toThrow(NotFoundException);

      mockTx.order.findUnique.mockResolvedValueOnce({
        id: 54,
        userId: 77,
        status: OrderStatus.SHIPPED,
        isStockRestored: false,
        items: [{ id: 541, productId: 10, quantity: 3, cancelledQuantity: 0 }],
      });

      await expect(
        cancelOrderItemInTransaction(mockPrisma, {
          orderId: 54,
          orderItemId: 541,
          quantity: 1,
          reason: 'After shipping',
          actorUserId: 77,
          enforceOwnerUserId: 77,
          loadOrder: async () => null,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws ConflictException if concurrent item cancellation already updated cancelledQuantity', async () => {
      mockTx.order.findUnique.mockResolvedValueOnce({
        id: 55,
        userId: 77,
        status: OrderStatus.CONFIRMED,
        isStockRestored: false,
        subtotal: new Prisma.Decimal('1200.00'),
        deliveryFee: new Prisma.Decimal('0.00'),
        total: new Prisma.Decimal('1200.00'),
        items: [
          {
            id: 551,
            productId: 10,
            productName: 'Mug',
            price: new Prisma.Decimal('400.00'),
            quantity: 3,
            cancelledQuantity: 0,
          },
        ],
      });
      mockTx.orderItem.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        cancelOrderItemInTransaction(mockPrisma, {
          orderId: 55,
          orderItemId: 551,
          quantity: 1,
          reason: 'Racing request',
          actorUserId: 77,
          enforceOwnerUserId: 77,
          loadOrder: async () => null,
        }),
      ).rejects.toThrow(ConflictException);

      expect(mockTx.product.update).not.toHaveBeenCalled();
    });
  });
});
