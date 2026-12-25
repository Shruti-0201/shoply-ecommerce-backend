import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { AdminCategoriesService } from './admin-categories.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';

describe('AdminCategoriesService', () => {
  let service: AdminCategoriesService;

  const mockPrisma = {
    category: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    product: {
      count: vi.fn(),
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminCategoriesService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
      ],
    }).compile();

    service = module.get<AdminCategoriesService>(AdminCategoriesService);
    vi.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('should return all categories ordered by id', async () => {
      const mockCategories = [
        { id: 2, name: 'Fashion', description: null, _count: { products: 4 } },
        { id: 3, name: 'Home & Kitchen', description: null, _count: { products: 4 } },
      ];
      mockPrisma.category.findMany.mockResolvedValue(mockCategories);

      const result = await service.findAll();
      expect(mockPrisma.category.findMany).toHaveBeenCalledWith({
        where: {},
        include: {
          _count: {
            select: { products: true },
          },
        },
        orderBy: { id: 'asc' },
      });
      expect(result).toEqual(mockCategories);
    });

    it('should filter categories by search term case-insensitively', async () => {
      mockPrisma.category.findMany.mockResolvedValue([]);

      await service.findAll({ search: 'elec' });
      expect(mockPrisma.category.findMany).toHaveBeenCalledWith({
        where: {
          name: {
            contains: 'elec',
            mode: 'insensitive',
          },
        },
        include: {
          _count: {
            select: { products: true },
          },
        },
        orderBy: { id: 'asc' },
      });
    });
  });

  describe('findOne', () => {
    it('should return single category with products and count', async () => {
      const mockCategory = {
        id: 4,
        name: 'Electronics',
        description: 'Gadgets and hardware',
        products: [{ id: 1, name: 'Phone', price: 9999, stock: 10, imageUrl: null }],
        _count: { products: 1 },
      };
      mockPrisma.category.findUnique.mockResolvedValue(mockCategory);

      const result = await service.findOne(4);
      expect(result).toEqual(mockCategory);
    });

    it('should throw NotFoundException if category does not exist', async () => {
      mockPrisma.category.findUnique.mockResolvedValue(null);

      await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('create', () => {
    it('should create category when name is unique', async () => {
      mockPrisma.category.findFirst.mockResolvedValue(null);
      const createdCategory = {
        id: 10,
        name: 'Smart Home',
        description: 'Smart appliances',
        _count: { products: 0 },
      };
      mockPrisma.category.create.mockResolvedValue(createdCategory);

      const result = await service.create({
        name: '  Smart Home  ',
        description: '  Smart appliances  ',
      });

      expect(mockPrisma.category.findFirst).toHaveBeenCalledWith({
        where: {
          name: {
            equals: 'Smart Home',
            mode: 'insensitive',
          },
        },
      });
      expect(mockPrisma.category.create).toHaveBeenCalledWith({
        data: {
          name: 'Smart Home',
          description: 'Smart appliances',
        },
        include: {
          _count: {
            select: { products: true },
          },
        },
      });
      expect(result).toEqual(createdCategory);
    });

    it('should throw ConflictException if category name already exists (case-insensitive)', async () => {
      mockPrisma.category.findFirst.mockResolvedValue({
        id: 4,
        name: 'Electronics',
      });

      await expect(
        service.create({ name: 'electronics' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('update', () => {
    it('should update category when new name is unique', async () => {
      const existing = { id: 10, name: 'Old Name', products: [], _count: { products: 0 } };
      mockPrisma.category.findUnique.mockResolvedValue(existing);
      mockPrisma.category.findFirst.mockResolvedValue(null);
      const updatedCategory = { id: 10, name: 'New Name', description: 'Updated' };
      mockPrisma.category.update.mockResolvedValue(updatedCategory);

      const result = await service.update(10, {
        name: 'New Name',
        description: 'Updated',
      });

      expect(mockPrisma.category.findFirst).toHaveBeenCalledWith({
        where: {
          name: {
            equals: 'New Name',
            mode: 'insensitive',
          },
          NOT: {
            id: 10,
          },
        },
      });
      expect(result).toEqual(updatedCategory);
    });

    it('should throw ConflictException if new name belongs to another category', async () => {
      const existing = { id: 10, name: 'Home Tech', products: [], _count: { products: 0 } };
      mockPrisma.category.findUnique.mockResolvedValue(existing);
      mockPrisma.category.findFirst.mockResolvedValue({ id: 4, name: 'Electronics' });

      await expect(
        service.update(10, { name: 'Electronics' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('remove', () => {
    it('should safely delete category when no products are assigned', async () => {
      const category = { id: 10, name: 'Seasonal', products: [], _count: { products: 0 } };
      mockPrisma.category.findUnique.mockResolvedValue(category);
      mockPrisma.product.count.mockResolvedValue(0);
      mockPrisma.category.delete.mockResolvedValue(category);

      const result = await service.remove(10);
      expect(mockPrisma.product.count).toHaveBeenCalledWith({
        where: { categoryId: 10 },
      });
      expect(mockPrisma.category.delete).toHaveBeenCalledWith({
        where: { id: 10 },
      });
      expect(result).toEqual({
        success: true,
        message: 'Category "Seasonal" deleted successfully',
        id: 10,
      });
    });

    it('should throw ConflictException and block deletion when products are assigned', async () => {
      const category = { id: 4, name: 'Electronics', products: [], _count: { products: 6 } };
      mockPrisma.category.findUnique.mockResolvedValue(category);
      mockPrisma.product.count.mockResolvedValue(6);

      await expect(service.remove(4)).rejects.toThrow(ConflictException);
      expect(mockPrisma.category.delete).not.toHaveBeenCalled();
    });
  });
});
