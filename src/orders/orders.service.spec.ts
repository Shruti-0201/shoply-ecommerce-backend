import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { OrdersService } from './orders.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StoreSettingsService } from '../store-settings/store-settings.service.js';
import {
  ORDER_ITEM_CANCELLATION_HISTORY_INCLUDE,
} from './order-cancellation.helper.js';
import { ORDER_NAME_EDIT_HISTORY_INCLUDE } from './order-customer-name.helper.js';
import { PaymentMethod, OrderStatus, Prisma } from '@prisma/client';
import { CreateOrderDto } from './dto/create-order.dto.js';

describe('OrdersService', () => {
  let service: OrdersService;
  let mockPrisma: any;
  let mockTx: any;

  const validDto: CreateOrderDto = {
    customerName: 'Test Customer',
    customerPhone: '9876543210',
    customerEmail: 'customer@example.com',
    shippingAddress: 'Flat 101, Marine Drive',
    apartment: 'Floor 1',
    city: 'Mumbai',
    state: 'Maharashtra',
    pincode: '400001',
    paymentMethod: PaymentMethod.COD,
    items: [
      {
        productId: 2,
        quantity: 1,
      },
    ],
  };

  const defaultStoreSettings = {
    id: 1,
    storeName: 'Shoply',
    supportEmail: null,
    supportPhone: null,
    storeAddress: null,
    deliveryFee: 99,
    freeDeliveryThreshold: 1000,
    enabledPaymentMethods: [
      PaymentMethod.COD,
      PaymentMethod.UPI,
      PaymentMethod.CARD,
    ],
    createdAt: new Date('2026-12-15T00:00:00.000Z'),
    updatedAt: new Date('2026-12-15T00:00:00.000Z'),
  };

  beforeEach(async () => {
    mockTx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 1 }]),
      storeSettings: {
        findUnique: vi.fn().mockResolvedValue(defaultStoreSettings),
        upsert: vi.fn().mockResolvedValue(defaultStoreSettings),
      },
      product: {
        findMany: vi.fn(),
        updateMany: vi.fn(),
        update: vi.fn(),
      },
      order: {
        create: vi.fn(),
        findUnique: vi.fn(),
        updateMany: vi.fn(),
      },
      orderItem: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      orderStatusHistory: {
        create: vi.fn(),
      },
      orderItemCancellationHistory: {
        create: vi.fn(),
      },
    };

    mockPrisma = {
      $transaction: vi.fn(async (cb) => cb(mockTx)),
      storeSettings: {
        findUnique: vi.fn().mockResolvedValue(defaultStoreSettings),
        upsert: vi.fn().mockResolvedValue(defaultStoreSettings),
      },
      order: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        StoreSettingsService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should successfully create an order with ₹99 delivery fee when subtotal is < ₹1000', async () => {
      const mockProduct = {
        id: 2,
        name: 'Wireless Mouse',
        price: new Prisma.Decimal(499),
        imageUrl: 'https://example.com/mouse.jpg',
        stock: 10,
      };

      mockTx.product.findMany.mockResolvedValue([mockProduct]);
      mockTx.product.updateMany.mockResolvedValue({ count: 1 });
      mockTx.order.create.mockImplementation((args: any) => ({
        id: 1,
        ...args.data,
      }));

      const result = await service.create(1, validDto);

      expect(mockPrisma.$transaction).toHaveBeenCalled();
      expect(mockTx.product.findMany).toHaveBeenCalledWith({
        where: { id: { in: [2] } },
      });
      expect(mockTx.product.updateMany).toHaveBeenCalledWith({
        where: { id: 2, stock: { gte: 1 } },
        data: { stock: { decrement: 1 } },
      });

      // Subtotal 499 < 1000 -> deliveryFee 99, total 598 + checkout policy snapshots stored
      expect(result.subtotal.toString()).toBe('499');
      expect(result.deliveryFee.toString()).toBe('99');
      expect((result as any).appliedDeliveryFee.toString()).toBe('99');
      expect((result as any).appliedFreeDeliveryThreshold.toString()).toBe('1000');
      expect(result.total.toString()).toBe('598');
      expect(result.orderNumber).toMatch(/^SHP-\d{8}-[A-F0-9]{8}$/);
      expect(result.status).toBe('PENDING');
      expect(result.paymentStatus).toBe('PENDING');
      expect(mockTx.orderStatusHistory.create).toHaveBeenCalledTimes(1);
      expect(mockTx.orderStatusHistory.create).toHaveBeenCalledWith({
        data: {
          orderId: 1,
          previousStatus: OrderStatus.PENDING,
          newStatus: OrderStatus.PENDING,
          changedByUserId: 1,
          reason: 'Order placed',
        },
      });
    });

    it('should provide free delivery (₹0) when subtotal is >= ₹1000', async () => {
      const mockProduct = {
        id: 5,
        name: 'Mechanical Keyboard',
        price: new Prisma.Decimal(1500),
        imageUrl: 'https://example.com/keyboard.jpg',
        stock: 5,
      };

      mockTx.product.findMany.mockResolvedValue([mockProduct]);
      mockTx.product.updateMany.mockResolvedValue({ count: 1 });
      mockTx.order.create.mockImplementation((args: any) => ({
        id: 2,
        ...args.data,
      }));

      const dtoWithExpensiveItem: CreateOrderDto = {
        ...validDto,
        items: [{ productId: 5, quantity: 1 }],
      };

      const result = await service.create(1, dtoWithExpensiveItem);

      expect(result.subtotal.toString()).toBe('1500');
      expect(result.deliveryFee.toString()).toBe('0');
      expect(result.total.toString()).toBe('1500');
    });

    it('should aggregate duplicate product IDs safely in the same order', async () => {
      const mockProduct = {
        id: 2,
        name: 'Wireless Mouse',
        price: new Prisma.Decimal(400),
        imageUrl: 'https://example.com/mouse.jpg',
        stock: 10,
      };

      mockTx.product.findMany.mockResolvedValue([mockProduct]);
      mockTx.product.updateMany.mockResolvedValue({ count: 1 });
      mockTx.order.create.mockImplementation((args: any) => ({
        id: 3,
        ...args.data,
      }));

      const dtoWithDuplicates: CreateOrderDto = {
        ...validDto,
        items: [
          { productId: 2, quantity: 1 },
          { productId: 2, quantity: 2 },
        ],
      };

      const result = await service.create(1, dtoWithDuplicates);

      // Total quantity should be 1 + 2 = 3. Subtotal: 3 * 400 = 1200 >= 1000 -> delivery 0
      expect(mockTx.product.updateMany).toHaveBeenCalledWith({
        where: { id: 2, stock: { gte: 3 } },
        data: { stock: { decrement: 3 } },
      });
      expect(result.subtotal.toString()).toBe('1200');
      expect(result.deliveryFee.toString()).toBe('0');
      expect(result.total.toString()).toBe('1200');
    });

    it('should reject order if items array is empty', async () => {
      const emptyDto: CreateOrderDto = {
        ...validDto,
        items: [],
      };

      await expect(service.create(1, emptyDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should reject order if item quantity is zero or negative', async () => {
      const invalidQtyDto: CreateOrderDto = {
        ...validDto,
        items: [{ productId: 2, quantity: 0 }],
      };

      await expect(service.create(1, invalidQtyDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should reject order if product ID does not exist', async () => {
      mockTx.product.findMany.mockResolvedValue([]); // not found

      await expect(service.create(1, validDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should reject order if requested quantity exceeds available stock', async () => {
      const mockProduct = {
        id: 2,
        name: 'Wireless Mouse',
        price: new Prisma.Decimal(500),
        imageUrl: null,
        stock: 2, // only 2 available
      };

      mockTx.product.findMany.mockResolvedValue([mockProduct]);

      const excessiveDto: CreateOrderDto = {
        ...validDto,
        items: [{ productId: 2, quantity: 5 }], // requested 5
      };

      await expect(service.create(1, excessiveDto)).rejects.toThrow(
        BadRequestException,
      );
      expect(mockTx.product.updateMany).not.toHaveBeenCalled();
    });

    it('should abort and rollback if concurrent stock update fails (count !== 1)', async () => {
      const mockProduct = {
        id: 2,
        name: 'Wireless Mouse',
        price: new Prisma.Decimal(500),
        imageUrl: null,
        stock: 5,
      };

      mockTx.product.findMany.mockResolvedValue([mockProduct]);
      // Simulate race condition where another customer bought it just before update
      mockTx.product.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.create(1, validDto)).rejects.toThrow(
        BadRequestException,
      );
      expect(mockTx.order.create).not.toHaveBeenCalled();
      expect(mockTx.orderStatusHistory.create).not.toHaveBeenCalled();
    });

    it('should record exactly one initial PENDING history entry attributed to the customer', async () => {
      const mockProduct = {
        id: 2,
        name: 'Wireless Mouse',
        price: new Prisma.Decimal(500),
        imageUrl: null,
        stock: 5,
      };

      mockTx.product.findMany.mockResolvedValue([mockProduct]);
      mockTx.product.updateMany.mockResolvedValue({ count: 1 });
      mockTx.order.create.mockResolvedValue({
        id: 42,
        orderNumber: 'SHP-20261207-ABCD1234',
        userId: 77,
        status: OrderStatus.PENDING,
        paymentStatus: 'PENDING',
        subtotal: new Prisma.Decimal(500),
        deliveryFee: new Prisma.Decimal(99),
        total: new Prisma.Decimal(599),
        items: [],
      });

      await service.create(77, validDto);

      expect(mockTx.orderStatusHistory.create).toHaveBeenCalledTimes(1);
      expect(mockTx.orderStatusHistory.create).toHaveBeenCalledWith({
        data: {
          orderId: 42,
          previousStatus: OrderStatus.PENDING,
          newStatus: OrderStatus.PENDING,
          changedByUserId: 77,
          reason: 'Order placed',
        },
      });
    });

    it('should apply custom StoreSettings delivery fee and threshold dynamically and ignore client-supplied totals', async () => {
      mockTx.storeSettings.findUnique.mockResolvedValue({
        ...defaultStoreSettings,
        deliveryFee: 149,
        freeDeliveryThreshold: 2000,
        enabledPaymentMethods: [PaymentMethod.UPI, PaymentMethod.CARD],
      });

      const mockProduct = {
        id: 2,
        name: 'Wireless Mouse',
        price: new Prisma.Decimal(1500),
        imageUrl: null,
        stock: 10,
      };
      mockTx.product.findMany.mockResolvedValue([mockProduct]);
      mockTx.product.updateMany.mockResolvedValue({ count: 1 });
      mockTx.order.create.mockImplementation((args: any) => ({
        id: 55,
        ...args.data,
      }));

      // Attempt client-side tampering with deliveryFee: 0 and total: 1
      const tamperedDto = {
        ...validDto,
        paymentMethod: PaymentMethod.UPI,
        deliveryFee: 0,
        total: 1,
      } as CreateOrderDto;

      const belowThresholdOrder = await service.create(1, tamperedDto);
      expect(belowThresholdOrder.subtotal.toString()).toBe('1500');
      expect(belowThresholdOrder.deliveryFee.toString()).toBe('149');
      expect(belowThresholdOrder.total.toString()).toBe('1649');

      // Now quantity 2 => subtotal 3000 >= 2000 => free delivery 0
      const aboveThresholdOrder = await service.create(1, {
        ...tamperedDto,
        items: [{ productId: 2, quantity: 2 }],
      });
      expect(aboveThresholdOrder.subtotal.toString()).toBe('3000');
      expect(aboveThresholdOrder.deliveryFee.toString()).toBe('0');
      expect(aboveThresholdOrder.total.toString()).toBe('3000');
    });

    it('should reject orders using a disabled payment method before deducting inventory', async () => {
      mockTx.storeSettings.findUnique.mockResolvedValue({
        ...defaultStoreSettings,
        enabledPaymentMethods: [PaymentMethod.UPI],
      });

      await expect(
        service.create(1, {
          ...validDto,
          paymentMethod: PaymentMethod.COD,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(mockTx.product.findMany).not.toHaveBeenCalled();
      expect(mockTx.product.updateMany).not.toHaveBeenCalled();
      expect(mockTx.order.create).not.toHaveBeenCalled();
    });
  });

  describe('findMyOrders', () => {
    it('should return all orders for the authenticated customer ordered by newest first', async () => {
      const mockOrders = [
        { id: 2, userId: 10, createdAt: new Date('2026-11-19'), items: [] },
        { id: 1, userId: 10, createdAt: new Date('2026-11-18'), items: [] },
      ];

      mockPrisma.order.findMany.mockResolvedValue(mockOrders);

      const result = await service.findMyOrders(10);

      expect(mockPrisma.order.findMany).toHaveBeenCalledWith({
        where: { userId: 10 },
        include: {
          items: { orderBy: { id: 'asc' } },
          customerNameHistory: ORDER_NAME_EDIT_HISTORY_INCLUDE,
          itemCancellationHistory: ORDER_ITEM_CANCELLATION_HISTORY_INCLUDE,
        },
        orderBy: { createdAt: 'desc' },
      });
      expect(result).toEqual(
        mockOrders.map((o) => ({
          ...o,
          nameEditHistory: [],
          itemCancellationHistory: [],
        })),
      );
    });

    it('should return an empty array if customer has no orders', async () => {
      mockPrisma.order.findMany.mockResolvedValue([]);

      const result = await service.findMyOrders(99);

      expect(result).toEqual([]);
    });

    it('should preserve cancellationReason and cancelledAt for cancelled orders', async () => {
      const cancelledAt = new Date('2026-11-27T07:18:28.010Z');
      const mockCancelledOrders = [
        {
          id: 61,
          userId: 182,
          status: OrderStatus.CANCELLED,
          cancellationReason: 'Customer requested cancellation via phone support',
          cancelledAt,
          items: [],
        },
      ];

      mockPrisma.order.findMany.mockResolvedValue(mockCancelledOrders);

      const result = await service.findMyOrders(182);

      expect(result).toHaveLength(1);
      expect(result[0].status).toBe(OrderStatus.CANCELLED);
      expect(result[0].cancellationReason).toBe(
        'Customer requested cancellation via phone support',
      );
      expect(result[0].cancelledAt).toEqual(cancelledAt);
      expect(result[0].nameEditHistory).toEqual([]);
    });
  });

  describe('findOne', () => {
    it('should return order when it exists and belongs to the authenticated customer', async () => {
      const mockOrder = {
        id: 1,
        userId: 10,
        orderNumber: 'SHP-20261119-1234',
        items: [],
      };

      mockPrisma.order.findUnique.mockResolvedValue(mockOrder);

      const result = await service.findOne(1, 10);

      expect(mockPrisma.order.findUnique).toHaveBeenCalledWith({
        where: { id: 1 },
        include: {
          items: { orderBy: { id: 'asc' } },
          customerNameHistory: ORDER_NAME_EDIT_HISTORY_INCLUDE,
          itemCancellationHistory: ORDER_ITEM_CANCELLATION_HISTORY_INCLUDE,
        },
      });
      expect(result).toEqual({
        ...mockOrder,
        nameEditHistory: [],
        itemCancellationHistory: [],
      });
    });

    it('should throw NotFoundException if order does not exist', async () => {
      mockPrisma.order.findUnique.mockResolvedValue(null);

      await expect(service.findOne(999, 10)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw NotFoundException if order belongs to a different customer', async () => {
      const mockOrder = {
        id: 1,
        userId: 99, // Owned by user 99
        orderNumber: 'SHP-20261119-1234',
      };

      mockPrisma.order.findUnique.mockResolvedValue(mockOrder);

      // User 10 tries to access User 99's order -> must throw 404 Not Found
      await expect(service.findOne(1, 10)).rejects.toThrow(NotFoundException);
    });
  });

  describe('cancelOrder', () => {
    it('should cancel own CONFIRMED order, restore stock once, and return updated order', async () => {
      mockTx.order.findUnique
        .mockResolvedValueOnce({
          id: 1,
          userId: 10,
          status: OrderStatus.CONFIRMED,
          isStockRestored: false,
          items: [
            {
              id: 101,
              productId: 2,
              productName: 'Wireless Mouse',
              price: new Prisma.Decimal('499.00'),
              quantity: 3,
              cancelledQuantity: 0,
            },
          ],
        })
        .mockResolvedValueOnce({
          id: 1,
          userId: 10,
          status: OrderStatus.CANCELLED,
          cancellationReason: 'Need to update address',
          isStockRestored: true,
          cancelledByUserId: 10,
          items: [
            {
              id: 101,
              productId: 2,
              productName: 'Wireless Mouse',
              price: new Prisma.Decimal('499.00'),
              quantity: 3,
              cancelledQuantity: 3,
            },
          ],
          customerNameHistory: [],
          itemCancellationHistory: [],
        });
      mockTx.order.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.orderItem.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.product.update.mockResolvedValueOnce({ id: 2, stock: 13 });
      mockTx.orderItemCancellationHistory.create.mockResolvedValueOnce({ id: 70 });
      mockTx.orderStatusHistory.create.mockResolvedValueOnce({ id: 50 });

      const result = await service.cancelOrder(1, 10, {
        reason: 'Need to update address',
      });

      expect(result.status).toBe(OrderStatus.CANCELLED);
      expect(result.isStockRestored).toBe(true);
      expect(result.cancelledByUserId).toBe(10);
      expect(mockTx.product.update).toHaveBeenCalledWith({
        where: { id: 2 },
        data: { stock: { increment: 3 } },
      });
    });
  });

  describe('cancelOrderItem', () => {
    it('should partially cancel customer-owned order item and return updated order with item history', async () => {
      mockTx.order.findUnique
        .mockResolvedValueOnce({
          id: 1,
          userId: 10,
          status: OrderStatus.CONFIRMED,
          isStockRestored: false,
          subtotal: new Prisma.Decimal('1500.00'),
          deliveryFee: new Prisma.Decimal('0.00'),
          appliedDeliveryFee: new Prisma.Decimal('99.00'),
          appliedFreeDeliveryThreshold: new Prisma.Decimal('1000.00'),
          total: new Prisma.Decimal('1500.00'),
          items: [
            {
              id: 101,
              productId: 2,
              productName: 'Wireless Mouse',
              price: new Prisma.Decimal('500.00'),
              quantity: 3,
              cancelledQuantity: 0,
            },
          ],
        })
        .mockResolvedValueOnce({
          id: 1,
          userId: 10,
          status: OrderStatus.CONFIRMED,
          subtotal: new Prisma.Decimal('1000.00'),
          deliveryFee: new Prisma.Decimal('0.00'),
          total: new Prisma.Decimal('1000.00'),
          items: [
            {
              id: 101,
              productId: 2,
              productName: 'Wireless Mouse',
              price: new Prisma.Decimal('500.00'),
              quantity: 3,
              cancelledQuantity: 1,
            },
          ],
          customerNameHistory: [],
          itemCancellationHistory: [
            {
              id: 1,
              orderId: 1,
              orderItemId: 101,
              productId: 2,
              productNameSnapshot: 'Wireless Mouse',
              unitPrice: new Prisma.Decimal('500.00'),
              cancelledQuantity: 1,
              reason: 'Need only 2',
              createdAt: new Date(),
              changedByUser: {
                id: 10,
                name: 'Customer',
                email: 'c@example.com',
                role: 'CUSTOMER',
              },
            },
          ],
        });
      mockTx.orderItem.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.product.update.mockResolvedValueOnce({ id: 2, stock: 11 });
      mockTx.order.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.orderItemCancellationHistory.create.mockResolvedValueOnce({ id: 1 });

      const result = await service.cancelOrderItem(1, 101, 10, {
        quantity: 1,
        reason: 'Need only 2',
      });

      expect(result.status).toBe(OrderStatus.CONFIRMED);
      expect(result.items[0].cancelledQuantity).toBe(1);
      expect(result.items[0].activeQuantity).toBe(2);
      expect(result.itemCancellationHistory).toHaveLength(1);
    });
  });
});
