import { Test, TestingModule } from '@nestjs/testing';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { PaymentMethod } from '@prisma/client';
import { CreateOrderDto } from './dto/create-order.dto.js';

describe('OrdersController', () => {
  let controller: OrdersController;
  let service: {
    create: any;
    findMyOrders: any;
    findOne: any;
    updateCustomerName: any;
    cancelOrder: any;
    cancelOrderItem: any;
  };

  const mockOrderDto: CreateOrderDto = {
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

  const mockCreatedOrder = {
    id: 1,
    orderNumber: 'SHP-20261119-ABCD1234',
    userId: 5,
    customerName: 'Test Customer',
    customerPhone: '9876543210',
    customerEmail: 'customer@example.com',
    shippingAddress: 'Flat 101, Marine Drive',
    apartment: 'Floor 1',
    city: 'Mumbai',
    state: 'Maharashtra',
    pincode: '400001',
    status: 'PENDING',
    paymentMethod: 'COD',
    paymentStatus: 'PENDING',
    subtotal: '79.99',
    deliveryFee: '99.00',
    total: '178.99',
    createdAt: new Date(),
    updatedAt: new Date(),
    items: [
      {
        id: 1,
        orderId: 1,
        productId: 2,
        productName: 'Wireless Headphones',
        thumbnail: 'https://example.com/headphones.jpg',
        price: '79.99',
        quantity: 1,
      },
    ],
  };

  beforeEach(async () => {
    service = {
      create: vi.fn(),
      findMyOrders: vi.fn(),
      findOne: vi.fn(),
      updateCustomerName: vi.fn(),
      cancelOrder: vi.fn(),
      cancelOrderItem: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [
        {
          provide: OrdersService,
          useValue: service,
        },
      ],
    }).compile();

    controller = module.get<OrdersController>(OrdersController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('POST /orders', () => {
    it('should call service.create with authenticated userId and dto', async () => {
      service.create.mockResolvedValue(mockCreatedOrder);

      const result = await controller.create(5, mockOrderDto);

      expect(service.create).toHaveBeenCalledWith(5, mockOrderDto);
      expect(result).toEqual(mockCreatedOrder);
    });
  });

  describe('GET /orders/my-orders', () => {
    it('should call service.findMyOrders with authenticated userId', async () => {
      service.findMyOrders.mockResolvedValue([mockCreatedOrder]);

      const result = await controller.findMyOrders(5);

      expect(service.findMyOrders).toHaveBeenCalledWith(5);
      expect(result).toEqual([mockCreatedOrder]);
    });

    it('should return empty array when customer has no orders', async () => {
      service.findMyOrders.mockResolvedValue([]);

      const result = await controller.findMyOrders(99);

      expect(service.findMyOrders).toHaveBeenCalledWith(99);
      expect(result).toEqual([]);
    });
  });

  describe('GET /orders/:id', () => {
    it('should call service.findOne with orderId and authenticated userId', async () => {
      service.findOne.mockResolvedValue(mockCreatedOrder);

      const result = await controller.findOne(1, 5);

      expect(service.findOne).toHaveBeenCalledWith(1, 5);
      expect(result).toEqual(mockCreatedOrder);
    });
  });

  describe('PATCH /orders/:id/customer-name', () => {
    it('should delegate to service.updateCustomerName with orderId, userId, and dto', async () => {
      const updated = { ...mockCreatedOrder, customerName: 'Riya Sharma' };
      service.updateCustomerName.mockResolvedValue(updated);

      const result = await controller.updateCustomerName(1, 5, {
        customerName: 'Riya Sharma',
      });

      expect(service.updateCustomerName).toHaveBeenCalledWith(1, 5, {
        customerName: 'Riya Sharma',
      });
      expect(result).toEqual(updated);
    });
  });

  describe('PATCH /orders/:id/cancel', () => {
    it('should call service.cancelOrder with orderId, authenticated userId, and dto', async () => {
      const cancelled = {
        ...mockCreatedOrder,
        status: 'CANCELLED',
        cancellationReason: 'Customer changed mind',
        isStockRestored: true,
      };
      service.cancelOrder.mockResolvedValue(cancelled);

      const result = await controller.cancelOrder(1, 5, {
        reason: 'Customer changed mind',
      });

      expect(service.cancelOrder).toHaveBeenCalledWith(1, 5, {
        reason: 'Customer changed mind',
      });
      expect(result).toEqual(cancelled);
    });
  });

  describe('PATCH /orders/:id/items/:itemId/cancel', () => {
    it('should call service.cancelOrderItem with orderId, itemId, userId, and dto', async () => {
      const updated = { ...mockCreatedOrder, total: '100.00' };
      service.cancelOrderItem.mockResolvedValue(updated);

      const result = await controller.cancelOrderItem(1, 12, 5, {
        quantity: 1,
        reason: 'Ordered one extra unit',
      });

      expect(service.cancelOrderItem).toHaveBeenCalledWith(1, 12, 5, {
        quantity: 1,
        reason: 'Ordered one extra unit',
      });
      expect(result).toEqual(updated);
    });
  });
});
