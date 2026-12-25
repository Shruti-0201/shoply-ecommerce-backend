import {
  Body,
  Controller,
  Delete,
  Get,
  MethodNotAllowedException,
  Param,
  ParseIntPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { AdminOrdersService } from './admin-orders.service.js';
import { QueryAdminOrdersDto } from './dto/query-admin-orders.dto.js';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto.js';
import { UpdateOrderCustomerNameDto } from '../../orders/dto/update-order-customer-name.dto.js';
import { CancelOrderItemDto } from '../../orders/dto/cancel-order-item.dto.js';

@Controller('admin/orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminOrdersController {
  constructor(private readonly adminOrdersService: AdminOrdersService) {}

  /**
   * GET /admin/orders
   * Retrieve paginated orders with filters (status, paymentStatus, paymentMethod, search, sorting).
   * Admin only.
   */
  @Get()
  findAll(@Query() query: QueryAdminOrdersDto) {
    return this.adminOrdersService.findAll(query);
  }

  /**
   * GET /admin/orders/:id
   * Retrieve full details of an order by primary key ID.
   * Admin only.
   */
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.adminOrdersService.findOne(id);
  }

  /**
   * GET /admin/orders/:id/history
   * Retrieve chronological audit history of status changes for an order.
   * Admin only.
   */
  @Get(':id/history')
  getOrderHistory(@Param('id', ParseIntPipe) id: number) {
    return this.adminOrdersService.getOrderHistory(id);
  }

  /**
   * PATCH /admin/orders/:id/status
   * Update the status of an order with lifecycle validation, audit history, and atomic inventory restoration.
   * Admin actor identity is extracted securely from authenticated JWT.
   * Admin only.
   */
  @Patch(':id/status')
  updateStatus(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser('id') adminId: number,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.adminOrdersService.updateStatus(id, dto, adminId);
  }

  /**
   * PATCH /admin/orders/:id/customer-name
   * Update the recipient customerName on a PENDING or CONFIRMED order.
   * Admin actor identity is extracted securely from authenticated JWT.
   * Admin only.
   */
  @Patch(':id/customer-name')
  updateCustomerName(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser('id') adminId: number,
    @Body() dto: UpdateOrderCustomerNameDto,
  ) {
    return this.adminOrdersService.updateCustomerName(id, dto, adminId);
  }

  /**
   * PATCH /admin/orders/:id/items/:itemId/cancel
   * Partially or fully cancel an order item's quantity on a PENDING, CONFIRMED, or PROCESSING order.
   * Admin actor identity is extracted securely from authenticated JWT.
   * Admin only.
   */
  @Patch(':id/items/:itemId/cancel')
  cancelOrderItem(
    @Param('id', ParseIntPipe) id: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @CurrentUser('id') adminId: number,
    @Body() dto: CancelOrderItemDto,
  ) {
    return this.adminOrdersService.cancelOrderItem(id, itemId, dto, adminId);
  }

  /**
   * DELETE /admin/orders/:id
   * Permanent order deletion is strictly prohibited.
   * Orders must be cancelled via the cancellation workflow to preserve accounting records.
   */
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) _id: number) {
    throw new MethodNotAllowedException(
      'Permanent deletion of orders is strictly prohibited. Orders must be cancelled via the cancellation workflow.',
    );
  }
}
