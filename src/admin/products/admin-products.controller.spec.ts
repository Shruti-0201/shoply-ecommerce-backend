import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AdminProductsController } from './admin-products.controller.js';
import { AdminProductsService } from './admin-products.service.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { CreateAdminProductDto } from './dto/create-admin-product.dto.js';
import { UpdateAdminProductDto } from './dto/update-admin-product.dto.js';
import { QueryAdminProductsDto } from './dto/query-admin-products.dto.js';

describe('AdminProductsController', () => {
  let controller: AdminProductsController;
  let service: AdminProductsService;

  const mockAdminProductsService = {
    create: vi.fn(),
    findAll: vi.fn(),
    findOne: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminProductsController],
      providers: [
        {
          provide: AdminProductsService,
          useValue: mockAdminProductsService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<AdminProductsController>(AdminProductsController);
    service = module.get<AdminProductsService>(AdminProductsService);
    vi.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('create', () => {
    it('should call service.create with dto and return result', async () => {
      const dto: CreateAdminProductDto = {
        name: 'New Mechanical Keyboard',
        price: 2999,
        originalPrice: 3499,
        stock: 50,
        categoryId: 1,
      };
      const expected = { id: 101, ...dto, category: { id: 1, name: 'Electronics' } };
      mockAdminProductsService.create.mockResolvedValue(expected);

      const result = await controller.create(dto);
      expect(service.create).toHaveBeenCalledWith(dto);
      expect(result).toEqual(expected);
    });
  });

  describe('findAll', () => {
    it('should call service.findAll with query parameters', async () => {
      const query: QueryAdminProductsDto = { page: 1, limit: 10, search: 'Keyboard' };
      const expected = { products: [], total: 0, page: 1, limit: 10, totalPages: 1 };
      mockAdminProductsService.findAll.mockResolvedValue(expected);

      const result = await controller.findAll(query);
      expect(service.findAll).toHaveBeenCalledWith(query);
      expect(result).toEqual(expected);
    });
  });

  describe('findOne', () => {
    it('should call service.findOne with id', async () => {
      const expected = { id: 101, name: 'Sample Product' };
      mockAdminProductsService.findOne.mockResolvedValue(expected);

      const result = await controller.findOne(101);
      expect(service.findOne).toHaveBeenCalledWith(101);
      expect(result).toEqual(expected);
    });
  });

  describe('update', () => {
    it('should call service.update with id and dto', async () => {
      const dto: UpdateAdminProductDto = { price: 2799 };
      const expected = { id: 101, name: 'Sample', price: 2799 };
      mockAdminProductsService.update.mockResolvedValue(expected);

      const result = await controller.update(101, dto);
      expect(service.update).toHaveBeenCalledWith(101, dto);
      expect(result).toEqual(expected);
    });
  });

  describe('remove', () => {
    it('should call service.remove with id', async () => {
      const expected = { success: true, message: 'Product deleted successfully', id: 101 };
      mockAdminProductsService.remove.mockResolvedValue(expected);

      const result = await controller.remove(101);
      expect(service.remove).toHaveBeenCalledWith(101);
      expect(result).toEqual(expected);
    });
  });
});
