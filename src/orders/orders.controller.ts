import {
  Body,
  Controller,
  Delete,
  Get,
  MethodNotAllowedException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { OrdersService } from './orders.service.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { UpdateOrderCustomerNameDto } from './dto/update-order-customer-name.dto.js';
import { CancelOrderDto } from './dto/cancel-order.dto.js';
import { CancelOrderItemDto } from './dto/cancel-order-item.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';

@Controller('orders')
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  /**
   * POST /orders
   * Create a new customer order with server-side validation and atomic inventory deduction.
   */
  @Post()
  create(
    @CurrentUser('id') userId: number,
    @Body() dto: CreateOrderDto,
  ) {
    return this.ordersService.create(userId, dto);
  }

  /**
   * GET /orders/my-orders
   * Retrieve all orders belonging to the currently authenticated customer.
   */
  @Get('my-orders')
  findMyOrders(@CurrentUser('id') userId: number) {
    return this.ordersService.findMyOrders(userId);
  }

  /**
   * GET /orders/:id
   * Retrieve a single order by ID for the authenticated customer.
   * Returns 404 if not found or owned by another user.
   */
  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser('id') userId: number,
  ) {
    return this.ordersService.findOne(id, userId);
  }

  /**
   * PATCH /orders/:id/customer-name
   * Update the recipient customerName on the authenticated customer's PENDING or CONFIRMED order.
   */
  @Patch(':id/customer-name')
  updateCustomerName(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser('id') userId: number,
    @Body() dto: UpdateOrderCustomerNameDto,
  ) {
    return this.ordersService.updateCustomerName(id, userId, dto);
  }

  /**
   * PATCH /orders/:id/cancel
   * Cancel the authenticated customer's PENDING, CONFIRMED, or PROCESSING order
   * and restore product stock atomically.
   */
  @Patch(':id/cancel')
  cancelOrder(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser('id') userId: number,
    @Body() dto: CancelOrderDto,
  ) {
    return this.ordersService.cancelOrder(id, userId, dto);
  }

  /**
   * PATCH /orders/:id/items/:itemId/cancel
   * Cancel part or all of a specific item's quantity on the authenticated customer's
   * PENDING, CONFIRMED, or PROCESSING order with atomic stock restoration and total recalculation.
   */
  @Patch(':id/items/:itemId/cancel')
  cancelOrderItem(
    @Param('id', ParseIntPipe) id: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @CurrentUser('id') userId: number,
    @Body() dto: CancelOrderItemDto,
  ) {
    return this.ordersService.cancelOrderItem(id, itemId, userId, dto);
  }

  /**
   * DELETE /orders/:id
   * Permanent order deletion is strictly prohibited.
   */
  @Delete(':id')
  remove() {
    throw new MethodNotAllowedException(
      'Permanent deletion of orders is strictly prohibited.',
    );
  }
}
