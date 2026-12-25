import {
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { AdminCustomersService } from './admin-customers.service.js';
import { QueryAdminCustomersDto } from './dto/query-admin-customers.dto.js';

@Controller('admin/customers')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminCustomersController {
  constructor(
    private readonly adminCustomersService: AdminCustomersService,
  ) {}

  /**
   * GET /admin/customers
   * Retrieve paginated customer accounts with search, order-activity filtering, and sorting.
   * Admin only.
   */
  @Get()
  findAll(@Query() query: QueryAdminCustomersDto) {
    return this.adminCustomersService.findAll(query);
  }

  /**
   * GET /admin/customers/:id
   * Retrieve detailed profile, metrics, and order history for a single customer account.
   * Admin only. Returns 404 for nonexistent IDs or ADMIN accounts.
   */
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.adminCustomersService.findOne(id);
  }

  /**
   * GET /admin/customers/:id/orders/:orderId/history
   * Retrieve status lifecycle history for a specific order belonging to the customer.
   * Admin only.
   */
  @Get(':id/orders/:orderId/history')
  getCustomerOrderHistory(
    @Param('id', ParseIntPipe) id: number,
    @Param('orderId', ParseIntPipe) orderId: number,
  ) {
    return this.adminCustomersService.getCustomerOrderHistory(id, orderId);
  }

  /**
   * DELETE /admin/customers/:id
   * Permanently delete an eligible test customer account and its associated cancelled orders.
   * Admin only. Enforces strict server-side eligibility checks inside a transaction.
   */
  @Delete(':id')
  removeTestCustomer(@Param('id', ParseIntPipe) id: number) {
    return this.adminCustomersService.removeTestCustomer(id);
  }
}
