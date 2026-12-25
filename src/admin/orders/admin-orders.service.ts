import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  AdminOrderSortBy,
  AdminOrderSortOrder,
  QueryAdminOrdersDto,
} from './dto/query-admin-orders.dto.js';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto.js';
import { UpdateOrderCustomerNameDto } from '../../orders/dto/update-order-customer-name.dto.js';
import { CancelOrderItemDto } from '../../orders/dto/cancel-order-item.dto.js';
import {
  mapOrderNameEditHistoryEntries,
  ORDER_NAME_EDIT_HISTORY_INCLUDE,
  updateOrderCustomerNameInTransaction,
} from '../../orders/order-customer-name.helper.js';
import {
  cancelOrderInTransaction,
  cancelOrderItemInTransaction,
  deriveOrderItemQuantities,
  lockOrderRowInTransaction,
  mapOrderItemCancellationHistoryEntries,
  ORDER_ITEM_CANCELLATION_HISTORY_INCLUDE,
} from '../../orders/order-cancellation.helper.js';

@Injectable()
export class AdminOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Permitted order lifecycle state transitions:
   * - PENDING -> CONFIRMED, CANCELLED
   * - CONFIRMED -> PROCESSING, CANCELLED
   * - PROCESSING -> SHIPPED, CANCELLED
   * - SHIPPED -> DELIVERED (SHIPPED orders cannot be cancelled)
   * - DELIVERED -> [] (Terminal state)
   * - CANCELLED -> [] (Terminal state)
   */
  private readonly allowedTransitions: Record<OrderStatus, OrderStatus[]> = {
    [OrderStatus.PENDING]: [
      OrderStatus.CONFIRMED,
      OrderStatus.CANCELLED,
    ],
    [OrderStatus.CONFIRMED]: [
      OrderStatus.PROCESSING,
      OrderStatus.CANCELLED,
    ],
    [OrderStatus.PROCESSING]: [
      OrderStatus.SHIPPED,
      OrderStatus.CANCELLED,
    ],
    [OrderStatus.SHIPPED]: [
      OrderStatus.DELIVERED,
    ],
    [OrderStatus.DELIVERED]: [], // Terminal state
    [OrderStatus.CANCELLED]: [], // Terminal state
  };

  /**
   * GET /admin/orders
   * Retrieve all customer orders with filtering, search, sorting, and pagination.
   * Admin only. Never exposes sensitive authentication hashes or tokens.
   */
  async findAll(query: QueryAdminOrdersDto) {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? query.limit : 10;
    const skip = (page - 1) * limit;

    const where: Prisma.OrderWhereInput = {};

    // Search across order number, customer name, and customer email
    if (query.search && query.search.trim()) {
      const term = query.search.trim();
      where.OR = [
        {
          orderNumber: {
            contains: term,
            mode: 'insensitive',
          },
        },
        {
          customerName: {
            contains: term,
            mode: 'insensitive',
          },
        },
        {
          customerEmail: {
            contains: term,
            mode: 'insensitive',
          },
        },
      ];
    }

    // Filter by order status
    if (query.status) {
      where.status = query.status;
    }

    // Filter by payment status
    if (query.paymentStatus) {
      where.paymentStatus = query.paymentStatus;
    }

    // Filter by payment method
    if (query.paymentMethod) {
      where.paymentMethod = query.paymentMethod;
    }

    // Sorting
    const sortBy = query.sortBy || AdminOrderSortBy.CREATED_AT;
    const sortOrder = query.sortOrder || AdminOrderSortOrder.DESC;

    const orderBy: Prisma.OrderOrderByWithRelationInput = {
      [sortBy]: sortOrder,
    };

    const [total, orders] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        select: {
          id: true,
          orderNumber: true,
          customerName: true,
          customerEmail: true,
          customerPhone: true,
          shippingAddress: true,
          city: true,
          state: true,
          pincode: true,
          subtotal: true,
          deliveryFee: true,
          total: true,
          status: true,
          paymentMethod: true,
          paymentStatus: true,
          cancellationReason: true,
          cancelledAt: true,
          isStockRestored: true,
          createdAt: true,
          updatedAt: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          items: {
            select: {
              id: true,
              productId: true,
              productName: true,
              thumbnail: true,
              price: true,
              quantity: true,
              cancelledQuantity: true,
            },
          },
        },
      }),
    ]);

    const formattedOrders = orders.map((order) => {
      const totalItemCount = order.items.reduce(
        (sum, item) => sum + deriveOrderItemQuantities(item).activeQuantity,
        0,
      );

      return {
        id: order.id,
        orderNumber: order.orderNumber,
        customerName:
          order.customerName || order.user?.name || 'Unknown Customer',
        customerEmail: order.customerEmail || order.user?.email || '',
        customerPhone: order.customerPhone || '',
        shippingAddress: order.shippingAddress,
        city: order.city,
        state: order.state,
        pincode: order.pincode,
        subtotal: Number(order.subtotal),
        deliveryFee: Number(order.deliveryFee),
        total: Number(order.total),
        status: order.status,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        cancellationReason: order.cancellationReason,
        cancelledAt: order.cancelledAt,
        isStockRestored: order.isStockRestored,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        totalItems: totalItemCount,
        uniqueItemCount: order.items.length,
        items: order.items.map((item) => {
          const quantities = deriveOrderItemQuantities(item);
          return {
            id: item.id,
            productId: item.productId,
            productName: item.productName,
            thumbnail: item.thumbnail,
            price: Number(item.price),
            quantity: quantities.quantity,
            cancelledQuantity: quantities.cancelledQuantity,
            activeQuantity: quantities.activeQuantity,
            itemTotal: Number(item.price) * quantities.activeQuantity,
          };
        }),
      };
    });

    return {
      orders: formattedOrders,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  /**
   * GET /admin/orders/:id
   * Retrieve complete order details by primary key ID.
   * Strips all internal user credentials and returns full product snapshots and audit history.
   */
  async findOne(id: number, txClient?: Prisma.TransactionClient) {
    const client = txClient || this.prisma;
    const order = await client.order.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
        cancelledByUser: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                imageUrl: true,
                stock: true,
              },
            },
          },
          orderBy: {
            id: 'asc',
          },
        },
        statusHistory: {
          orderBy: {
            createdAt: 'asc',
          },
          include: {
            changedByUser: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
          },
        },
        customerNameHistory: ORDER_NAME_EDIT_HISTORY_INCLUDE,
        itemCancellationHistory: ORDER_ITEM_CANCELLATION_HISTORY_INCLUDE,
      },
    });

    if (!order) {
      throw new NotFoundException(`Order with ID ${id} not found`);
    }

    const orderWithOptionalHistories = order as typeof order & {
      customerNameHistory?: Parameters<typeof mapOrderNameEditHistoryEntries>[0];
      itemCancellationHistory?: Parameters<
        typeof mapOrderItemCancellationHistoryEntries
      >[0];
      appliedDeliveryFee?: Prisma.Decimal | number | null;
      appliedFreeDeliveryThreshold?: Prisma.Decimal | number | null;
    };

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      customerName:
        order.customerName || order.user?.name || 'Unknown Customer',
      customerEmail: order.customerEmail || order.user?.email || '',
      customerPhone: order.customerPhone || '',
      shippingAddress: order.shippingAddress,
      apartment: order.apartment,
      city: order.city,
      state: order.state,
      pincode: order.pincode,
      subtotal: Number(order.subtotal),
      deliveryFee: Number(order.deliveryFee),
      appliedDeliveryFee:
        orderWithOptionalHistories.appliedDeliveryFee !== null &&
        orderWithOptionalHistories.appliedDeliveryFee !== undefined
          ? Number(orderWithOptionalHistories.appliedDeliveryFee)
          : null,
      appliedFreeDeliveryThreshold:
        orderWithOptionalHistories.appliedFreeDeliveryThreshold !== null &&
        orderWithOptionalHistories.appliedFreeDeliveryThreshold !== undefined
          ? Number(orderWithOptionalHistories.appliedFreeDeliveryThreshold)
          : null,
      total: Number(order.total),
      status: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      cancellationReason: order.cancellationReason,
      cancelledAt: order.cancelledAt,
      isStockRestored: order.isStockRestored,
      cancelledByUser: order.cancelledByUser,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      user: order.user,
      items: order.items.map((item) => {
        const quantities = deriveOrderItemQuantities(item);
        return {
          id: item.id,
          productId: item.productId,
          productName: item.productName,
          thumbnail: item.thumbnail || item.product?.imageUrl || null,
          price: Number(item.price),
          quantity: quantities.quantity,
          cancelledQuantity: quantities.cancelledQuantity,
          activeQuantity: quantities.activeQuantity,
          itemTotal: Number(item.price) * quantities.activeQuantity,
          currentStock: item.product ? item.product.stock : null,
        };
      }),
      statusHistory: order.statusHistory.map((hist) => ({
        id: hist.id,
        orderId: hist.orderId,
        previousStatus: hist.previousStatus,
        newStatus: hist.newStatus,
        reason: hist.reason,
        createdAt: hist.createdAt,
        changedBy: hist.changedByUser,
      })),
      nameEditHistory: mapOrderNameEditHistoryEntries(
        orderWithOptionalHistories.customerNameHistory,
      ),
      itemCancellationHistory: mapOrderItemCancellationHistoryEntries(
        orderWithOptionalHistories.itemCancellationHistory,
      ),
    };
  }

  /**
   * PATCH /admin/orders/:id/items/:itemId/cancel
   * Partially or fully cancel an order item's quantity on a PENDING, CONFIRMED, or PROCESSING order.
   * Uses the shared transactional cancellation, stock restoration, and pricing recalculation helper.
   */
  async cancelOrderItem(
    id: number,
    itemId: number,
    dto: CancelOrderItemDto,
    adminId: number,
  ) {
    return cancelOrderItemInTransaction(this.prisma, {
      orderId: id,
      orderItemId: itemId,
      quantity: dto.quantity,
      reason: dto.reason,
      actorUserId: adminId,
      loadOrder: (tx) => this.findOne(id, tx),
    });
  }

  /**
   * PATCH /admin/orders/:id/customer-name
   * Update the recipient customerName on any PENDING or CONFIRMED order.
   * Records previousName, newName, and authenticated admin actor in OrderCustomerNameHistory.
   */
  async updateCustomerName(
    id: number,
    dto: UpdateOrderCustomerNameDto,
    adminId: number,
  ) {
    return updateOrderCustomerNameInTransaction(this.prisma, {
      orderId: id,
      customerName: dto.customerName,
      actorUserId: adminId,
      loadUpdatedOrder: (tx) => this.findOne(id, tx),
    });
  }

  /**
   * PATCH /admin/orders/:id/status
   * Update the order fulfillment status with lifecycle validation, audit history, and atomic inventory restoration.
   * Concurrency-safe: executes inside a single Prisma interactive transaction.
   */
  async updateStatus(
    id: number,
    dto: UpdateOrderStatusDto,
    adminId?: number,
  ) {
    // Delegate cancellations to the shared atomic cancellation + stock restoration helper
    if (dto.status === OrderStatus.CANCELLED) {
      return cancelOrderInTransaction(this.prisma, {
        orderId: id,
        reason: dto.reason,
        actorUserId: adminId ?? null,
        allowAlreadyCancelledNoOp: true,
        loadOrder: (tx) => this.findOne(id, tx),
      });
    }

    // Execute lookup, lifecycle validation, and fulfillment progression in one transaction
    // holding the same parent Order FOR UPDATE lock used by item/order cancellation.
    return this.prisma.$transaction(async (tx) => {
      await lockOrderRowInTransaction(tx, id);

      const existing = await tx.order.findUnique({
        where: { id },
        include: {
          items: true,
        },
      });

      if (!existing) {
        throw new NotFoundException(`Order with ID ${id} not found`);
      }

      // No-op if status is unchanged
      if (existing.status === dto.status) {
        return this.findOne(id, tx);
      }

      // Check terminal states
      if (existing.status === OrderStatus.DELIVERED) {
        throw new BadRequestException(
          'Cannot transition order from terminal status "DELIVERED".',
        );
      }
      if (existing.status === OrderStatus.CANCELLED) {
        throw new BadRequestException(
          'Cannot transition order from terminal status "CANCELLED". Order is already cancelled.',
        );
      }

      // Validate lifecycle transition rules against permitted matrix
      const allowed = this.allowedTransitions[existing.status] || [];
      if (!allowed.includes(dto.status)) {
        throw new BadRequestException(
          `Cannot transition order from status "${existing.status}" to "${dto.status}". Allowed transitions from "${existing.status}": ${
            allowed.length > 0 ? allowed.join(', ') : 'None (terminal state)'
          }`,
        );
      }

      const reason = dto.reason?.trim() || null;
      const actorId = adminId ?? null;

      // Normal fulfillment transition
      const updateResult = await tx.order.updateMany({
        where: {
          id: existing.id,
          status: existing.status,
        },
        data: {
          status: dto.status,
        },
      });

      if (updateResult.count !== 1) {
        throw new BadRequestException(
          'Order status transition conflicted with a concurrent update.',
        );
      }

      // Record audit history entry
      await tx.orderStatusHistory.create({
        data: {
          orderId: existing.id,
          previousStatus: existing.status,
          newStatus: dto.status,
          changedByUserId: actorId,
          reason,
        },
      });

      return this.findOne(id, tx);
    });
  }

  /**
   * GET /admin/orders/:id/history
   * Retrieve chronological audit history of status changes for an order.
   * Admin only. Never exposes internal authentication hashes.
   */
  async getOrderHistory(id: number) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!order) {
      throw new NotFoundException(`Order with ID ${id} not found`);
    }

    const history = await this.prisma.orderStatusHistory.findMany({
      where: { orderId: id },
      orderBy: { createdAt: 'asc' },
      include: {
        changedByUser: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });

    return history.map((entry) => ({
      id: entry.id,
      orderId: entry.orderId,
      previousStatus: entry.previousStatus,
      newStatus: entry.newStatus,
      reason: entry.reason,
      createdAt: entry.createdAt,
      changedBy: entry.changedByUser
        ? {
            id: entry.changedByUser.id,
            name: entry.changedByUser.name,
            email: entry.changedByUser.email,
            role: entry.changedByUser.role,
          }
        : null,
    }));
  }
}
