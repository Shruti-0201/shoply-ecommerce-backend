import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MethodNotAllowedException } from '@nestjs/common';
import { OrderStatus, PaymentStatus } from '@prisma/client';
import { AdminOrdersController } from './admin-orders.controller.js';
import { AdminOrdersService } from './admin-orders.service.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { QueryAdminOrdersDto } from './dto/query-admin-orders.dto.js';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto.js';

describe('AdminOrdersController', () => {
  let controller: AdminOrdersController;
  let service: AdminOrdersService;

  const mockAdminOrdersService = {
    findAll: vi.fn(),
    findOne: vi.fn(),
    updateStatus: vi.fn(),
    updateCustomerName: vi.fn(),
    cancelOrderItem: vi.fn(),
    getOrderHistory: vi.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminOrdersController],
      providers: [
        {
          provide: AdminOrdersService,
          useValue: mockAdminOrdersService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<AdminOrdersController>(AdminOrdersController);
    service = module.get<AdminOrdersService>(AdminOrdersService);
    vi.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('findAll', () => {
    it('should delegate to service.findAll with query', async () => {
      const query: QueryAdminOrdersDto = {
        status: OrderStatus.PENDING,
        page: 1,
        limit: 10,
      };
      const expected = {
        orders: [],
        total: 0,
        page: 1,
        limit: 10,
        totalPages: 1,
      };
      mockAdminOrdersService.findAll.mockResolvedValue(expected);

      const result = await controller.findAll(query);
      expect(service.findAll).toHaveBeenCalledWith(query);
      expect(result).toEqual(expected);
    });
  });

  describe('findOne', () => {
    it('should delegate to service.findOne with id', async () => {
      const expected = {
        id: 1,
        orderNumber: 'ORD-12345',
        status: OrderStatus.PENDING,
        items: [],
      };
      mockAdminOrdersService.findOne.mockResolvedValue(expected);

      const result = await controller.findOne(1);
      expect(service.findOne).toHaveBeenCalledWith(1);
      expect(result).toEqual(expected);
    });
  });

  describe('getOrderHistory', () => {
    it('should delegate to service.getOrderHistory with id', async () => {
      const expected = [
        {
          id: 1,
          orderId: 1,
          previousStatus: OrderStatus.PENDING,
          newStatus: OrderStatus.CONFIRMED,
          reason: 'Verified',
          createdAt: new Date(),
          changedBy: { id: 81, name: 'Admin', email: 'admin@shoply.com' },
        },
      ];
      mockAdminOrdersService.getOrderHistory.mockResolvedValue(expected);

      const result = await controller.getOrderHistory(1);
      expect(service.getOrderHistory).toHaveBeenCalledWith(1);
      expect(result).toEqual(expected);
    });
  });

  describe('updateStatus', () => {
    it('should delegate to service.updateStatus with id, dto, and authenticated adminId', async () => {
      const dto: UpdateOrderStatusDto = {
        status: OrderStatus.CONFIRMED,
        reason: 'Payment confirmed by store manager',
      };
      const expected = {
        id: 1,
        orderNumber: 'ORD-12345',
        status: OrderStatus.CONFIRMED,
        paymentStatus: PaymentStatus.PENDING,
      };
      mockAdminOrdersService.updateStatus.mockResolvedValue(expected);

      const result = await controller.updateStatus(1, 81, dto);
      expect(service.updateStatus).toHaveBeenCalledWith(1, dto, 81);
      expect(result).toEqual(expected);
    });
  });

  describe('updateCustomerName', () => {
    it('should delegate to service.updateCustomerName with id, dto, and authenticated adminId', async () => {
      const dto = { customerName: 'Support Corrected Name' };
      const expected = { id: 1, customerName: 'Support Corrected Name' };
      mockAdminOrdersService.updateCustomerName.mockResolvedValue(expected);

      const result = await controller.updateCustomerName(1, 81, dto);
      expect(service.updateCustomerName).toHaveBeenCalledWith(1, dto, 81);
      expect(result).toEqual(expected);
    });
  });

  describe('cancelOrderItem', () => {
    it('should delegate to service.cancelOrderItem with orderId, itemId, dto, and adminId', async () => {
      const dto = { quantity: 1, reason: 'Customer requested item removal' };
      const expected = { id: 1, total: 500 };
      mockAdminOrdersService.cancelOrderItem.mockResolvedValue(expected);

      const result = await controller.cancelOrderItem(1, 15, 81, dto);
      expect(service.cancelOrderItem).toHaveBeenCalledWith(1, 15, dto, 81);
      expect(result).toEqual(expected);
    });
  });

  describe('remove', () => {
    it('should throw MethodNotAllowedException when permanent deletion is attempted', () => {
      expect(() => controller.remove(1)).toThrow(MethodNotAllowedException);
    });
  });
});
