import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AdminCategoriesController } from './admin-categories.controller.js';
import { AdminCategoriesService } from './admin-categories.service.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { CreateAdminCategoryDto } from './dto/create-admin-category.dto.js';
import { UpdateAdminCategoryDto } from './dto/update-admin-category.dto.js';
import { QueryAdminCategoriesDto } from './dto/query-admin-categories.dto.js';

describe('AdminCategoriesController', () => {
  let controller: AdminCategoriesController;
  let service: AdminCategoriesService;

  const mockAdminCategoriesService = {
    findAll: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminCategoriesController],
      providers: [
        {
          provide: AdminCategoriesService,
          useValue: mockAdminCategoriesService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<AdminCategoriesController>(AdminCategoriesController);
    service = module.get<AdminCategoriesService>(AdminCategoriesService);
    vi.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('findAll', () => {
    it('should delegate to service.findAll with query', async () => {
      const query: QueryAdminCategoriesDto = { search: 'tech' };
      const expected = [{ id: 1, name: 'Tech', _count: { products: 5 } }];
      mockAdminCategoriesService.findAll.mockResolvedValue(expected);

      const result = await controller.findAll(query);
      expect(service.findAll).toHaveBeenCalledWith(query);
      expect(result).toEqual(expected);
    });
  });

  describe('findOne', () => {
    it('should delegate to service.findOne with id', async () => {
      const expected = { id: 2, name: 'Fashion', products: [], _count: { products: 0 } };
      mockAdminCategoriesService.findOne.mockResolvedValue(expected);

      const result = await controller.findOne(2);
      expect(service.findOne).toHaveBeenCalledWith(2);
      expect(result).toEqual(expected);
    });
  });

  describe('create', () => {
    it('should delegate to service.create with dto', async () => {
      const dto: CreateAdminCategoryDto = {
        name: 'Smart Home',
        description: 'Smart connected appliances and lighting',
      };
      const expected = { id: 10, ...dto, _count: { products: 0 } };
      mockAdminCategoriesService.create.mockResolvedValue(expected);

      const result = await controller.create(dto);
      expect(service.create).toHaveBeenCalledWith(dto);
      expect(result).toEqual(expected);
    });
  });

  describe('update', () => {
    it('should delegate to service.update with id and dto', async () => {
      const dto: UpdateAdminCategoryDto = {
        name: 'Home Automation',
      };
      const expected = { id: 10, name: 'Home Automation', _count: { products: 0 } };
      mockAdminCategoriesService.update.mockResolvedValue(expected);

      const result = await controller.update(10, dto);
      expect(service.update).toHaveBeenCalledWith(10, dto);
      expect(result).toEqual(expected);
    });
  });

  describe('remove', () => {
    it('should delegate to service.remove with id', async () => {
      const expected = {
        success: true,
        message: 'Category "Smart Home" deleted successfully',
        id: 10,
      };
      mockAdminCategoriesService.remove.mockResolvedValue(expected);

      const result = await controller.remove(10);
      expect(service.remove).toHaveBeenCalledWith(10);
      expect(result).toEqual(expected);
    });
  });
});
