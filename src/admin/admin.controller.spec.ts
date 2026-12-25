import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';

describe('AdminController', () => {
  let controller: AdminController;
  let adminService: AdminService;

  const mockAdminService = {
    getDashboardSummary: vi.fn(),
    getRecentOrders: vi.fn(),
    getTopProducts: vi.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminController],
      providers: [
        {
          provide: AdminService,
          useValue: mockAdminService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<AdminController>(AdminController);
    adminService = module.get<AdminService>(AdminService);
    vi.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('accessCheck', () => {
    it('should return admin verification payload', () => {
      const mockUser = {
        id: 81,
        email: 'admin@shoply.com',
        name: 'Shoply Administrator',
        role: 'ADMIN',
      };

      const result = controller.accessCheck(mockUser);
      expect(result).toEqual({
        success: true,
        message: 'Admin access verified',
        user: mockUser,
      });
    });
  });

  describe('getDashboardSummary', () => {
    it('should call adminService.getDashboardSummary and return the result', async () => {
      const expectedSummary = {
        totalProducts: 27,
        totalOrders: 3,
        totalCustomers: 1,
        totalRevenue: 5998,
      };
      mockAdminService.getDashboardSummary.mockResolvedValue(expectedSummary);

      const result = await controller.getDashboardSummary();
      expect(adminService.getDashboardSummary).toHaveBeenCalledTimes(1);
      expect(result).toEqual(expectedSummary);
    });
  });

  describe('getRecentOrders', () => {
    it('should call adminService.getRecentOrders and return the result', async () => {
      const expectedOrders = [
        {
          id: 12,
          orderNumber: 'SHP-20261120-674697F9',
          customerName: 'Test Customer',
          customerEmail: 'customer@example.com',
          total: 2999,
          status: 'PENDING',
          paymentMethod: 'COD',
          paymentStatus: 'PENDING',
          createdAt: new Date(),
        },
      ];
      mockAdminService.getRecentOrders.mockResolvedValue(expectedOrders);

      const result = await controller.getRecentOrders();
      expect(adminService.getRecentOrders).toHaveBeenCalledTimes(1);
      expect(result).toEqual(expectedOrders);
    });
  });

  describe('getTopProducts', () => {
    it('should call adminService.getTopProducts and return the result', async () => {
      const expectedProducts = [
        {
          productId: 2,
          name: 'Wireless Headphones',
          imageUrl: 'https://example.com/item.jpg',
          currentPrice: 1999,
          totalUnitsSold: 5,
          totalSalesValue: 9995,
        },
      ];
      mockAdminService.getTopProducts.mockResolvedValue(expectedProducts);

      const result = await controller.getTopProducts();
      expect(adminService.getTopProducts).toHaveBeenCalledTimes(1);
      expect(result).toEqual(expectedProducts);
    });
  });
});
