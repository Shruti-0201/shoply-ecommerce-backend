import { Controller, Get, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { AdminService } from './admin.service.js';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  /**
   * GET /admin/access-check
   * Minimal verification endpoint testing RBAC authorization.
   * Requires a valid JWT and verified Role.ADMIN privilege.
   */
  @Get('access-check')
  @Roles(Role.ADMIN)
  accessCheck(@CurrentUser() user: any) {
    return {
      success: true,
      message: 'Admin access verified',
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    };
  }

  /**
   * GET /admin/dashboard/summary
   * Aggregates store performance metrics: total products, total orders, total customers,
   * and total confirmed paid revenue.
   */
  @Get('dashboard/summary')
  @Roles(Role.ADMIN)
  getDashboardSummary() {
    return this.adminService.getDashboardSummary();
  }

  /**
   * GET /admin/dashboard/recent-orders
   * Retrieves the latest 5 orders with customer profile snapshots.
   */
  @Get('dashboard/recent-orders')
  @Roles(Role.ADMIN)
  getRecentOrders() {
    return this.adminService.getRecentOrders();
  }

  /**
   * GET /admin/dashboard/top-products
   * Retrieves top 5 bestselling products ranked by historical units sold.
   */
  @Get('dashboard/top-products')
  @Roles(Role.ADMIN)
  getTopProducts() {
    return this.adminService.getTopProducts();
  }
}
