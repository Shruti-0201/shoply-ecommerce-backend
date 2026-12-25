import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { Role } from '@prisma/client';
import { ROLES_KEY } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';

describe('ProductsController', () => {
  let controller: ProductsController;
  const reflector = new Reflector();

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ProductsController],
      providers: [{ provide: ProductsService, useValue: {} }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ProductsController>(ProductsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('keeps GET endpoints public with no auth guards or role restrictions', () => {
    expect(
      reflector.get(GUARDS_METADATA, ProductsController.prototype.findAll),
    ).toBeUndefined();
    expect(
      reflector.get(ROLES_KEY, ProductsController.prototype.findAll),
    ).toBeUndefined();
    expect(
      reflector.get(GUARDS_METADATA, ProductsController.prototype.findOne),
    ).toBeUndefined();
    expect(
      reflector.get(ROLES_KEY, ProductsController.prototype.findOne),
    ).toBeUndefined();
  });

  it.each(['create', 'update', 'remove'] as const)(
    'protects %s with JwtAuthGuard, RolesGuard, and @Roles(Role.ADMIN)',
    (method) => {
      const guards = reflector.get(
        GUARDS_METADATA,
        ProductsController.prototype[method],
      );
      const roles = reflector.get(
        ROLES_KEY,
        ProductsController.prototype[method],
      );

      expect(guards).toEqual([JwtAuthGuard, RolesGuard]);
      expect(roles).toEqual([Role.ADMIN]);
    },
  );
});
