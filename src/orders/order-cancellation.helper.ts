import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

export const CANCELLABLE_ORDER_STATUSES: readonly OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.CONFIRMED,
  OrderStatus.PROCESSING,
];

export const SAFE_ORDER_AUDIT_ACTOR_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
} as const;

export const ORDER_ITEM_CANCELLATION_HISTORY_INCLUDE = {
  orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
  include: {
    changedByUser: {
      select: SAFE_ORDER_AUDIT_ACTOR_SELECT,
    },
  },
};

export interface OrderAuditActor {
  id: number;
  name: string;
  email: string;
  role: Role;
}

export interface OrderItemCancellationHistoryEntry {
  id: number;
  orderId: number;
  orderItemId: number;
  productId: number;
  productNameSnapshot: string;
  unitPrice: number;
  cancelledQuantity: number;
  reason: string;
  createdAt: Date;
  changedByUser: OrderAuditActor | null;
}

interface RawOrderItemCancellationHistoryRecord {
  id: number;
  orderId: number;
  orderItemId: number;
  productId: number;
  productNameSnapshot: string;
  unitPrice: Prisma.Decimal | number | string;
  cancelledQuantity: number;
  reason: string;
  createdAt: Date;
  changedByUser: OrderAuditActor | null;
}

export function mapOrderItemCancellationHistoryEntries(
  entries: RawOrderItemCancellationHistoryRecord[] | undefined | null,
): OrderItemCancellationHistoryEntry[] {
  if (!entries || entries.length === 0) {
    return [];
  }

  return entries.map((entry) => ({
    id: entry.id,
    orderId: entry.orderId,
    orderItemId: entry.orderItemId,
    productId: entry.productId,
    productNameSnapshot: entry.productNameSnapshot,
    unitPrice: Number(entry.unitPrice),
    cancelledQuantity: entry.cancelledQuantity,
    reason: entry.reason,
    createdAt: entry.createdAt,
    changedByUser: entry.changedByUser
      ? {
          id: entry.changedByUser.id,
          name: entry.changedByUser.name,
          email: entry.changedByUser.email,
          role: entry.changedByUser.role,
        }
      : null,
  }));
}

export function deriveOrderItemQuantities(item: {
  quantity: number;
  cancelledQuantity?: number | null;
}): {
  quantity: number;
  cancelledQuantity: number;
  activeQuantity: number;
} {
  const cancelledQuantity = item.cancelledQuantity ?? 0;
  const activeQuantity = Math.max(0, item.quantity - cancelledQuantity);
  return {
    quantity: item.quantity,
    cancelledQuantity,
    activeQuantity,
  };
}

/**
 * Acquire an exclusive PostgreSQL row lock on the parent Order row inside an
 * interactive transaction before reading its status or items, preventing races
 * across partial cancellations, whole-order cancellations, and fulfillment transitions.
 */
export async function lockOrderRowInTransaction(
  tx: Prisma.TransactionClient,
  orderId: number,
): Promise<void> {
  if (typeof (tx as Partial<Prisma.TransactionClient>).$queryRaw === 'function') {
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`,
    );
  }
}

export function normalizeAndValidateCancellationReason(rawReason: unknown): string {
  if (typeof rawReason !== 'string') {
    throw new BadRequestException(
      'A cancellation reason is required when cancelling an order.',
    );
  }

  const normalized = rawReason.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    throw new BadRequestException(
      'A cancellation reason is required when cancelling an order.',
    );
  }
  if (normalized.length < 3) {
    throw new BadRequestException(
      'Cancellation reason must be at least 3 characters long.',
    );
  }
  if (normalized.length > 500) {
    throw new BadRequestException(
      'Cancellation reason cannot exceed 500 characters.',
    );
  }

  return normalized;
}

export function normalizeAndValidateCancellationQuantity(
  rawQuantity: unknown,
  remainingQuantity: number,
): number {
  if (typeof rawQuantity !== 'number' || !Number.isInteger(rawQuantity)) {
    throw new BadRequestException('Cancellation quantity must be an integer.');
  }

  if (rawQuantity < 1) {
    throw new BadRequestException(
      'Cancellation quantity must be at least 1.',
    );
  }

  if (remainingQuantity <= 0) {
    throw new BadRequestException(
      'This order item has already been fully cancelled.',
    );
  }

  if (rawQuantity > remainingQuantity) {
    throw new BadRequestException(
      `Cannot cancel ${rawQuantity} unit(s). Only ${remainingQuantity} active unit(s) remain for this item.`,
    );
  }

  return rawQuantity;
}

export interface CancelOrderTransactionParams<TResult> {
  orderId: number;
  reason: unknown;
  actorUserId: number | null;
  enforceOwnerUserId?: number;
  allowAlreadyCancelledNoOp?: boolean;
  loadOrder: (tx: Prisma.TransactionClient) => Promise<TResult>;
}

/**
 * Shared atomic order cancellation & single-execution inventory restoration helper.
 * Used by both customer self-service (PATCH /orders/:id/cancel) and admin cancellation
 * (PATCH /admin/orders/:id/status).
 *
 * Coordinates safely with partial item cancellations by restoring only
 * (quantity - cancelledQuantity) per item and logging remaining item cancellations.
 */
export async function cancelOrderInTransaction<TResult>(
  prisma: PrismaService,
  params: CancelOrderTransactionParams<TResult>,
): Promise<TResult> {
  return prisma.$transaction(async (tx) => {
    await lockOrderRowInTransaction(tx, params.orderId);

    const existing = await tx.order.findUnique({
      where: { id: params.orderId },
      include: {
        items: {
          orderBy: { id: 'asc' },
        },
      },
    });

    if (
      !existing ||
      (params.enforceOwnerUserId !== undefined &&
        existing.userId !== params.enforceOwnerUserId)
    ) {
      throw new NotFoundException(`Order with ID ${params.orderId} not found`);
    }

    if (existing.status === OrderStatus.CANCELLED) {
      if (params.allowAlreadyCancelledNoOp) {
        return params.loadOrder(tx);
      }
      throw new BadRequestException(
        'Cannot transition order from terminal status "CANCELLED". Order is already cancelled.',
      );
    }

    if (existing.status === OrderStatus.DELIVERED) {
      throw new BadRequestException(
        'Cannot transition order from terminal status "DELIVERED".',
      );
    }

    if (existing.status === OrderStatus.SHIPPED) {
      throw new BadRequestException(
        'Cannot transition order from status "SHIPPED" to "CANCELLED". Shipped orders cannot be cancelled.',
      );
    }

    if (!CANCELLABLE_ORDER_STATUSES.includes(existing.status)) {
      throw new BadRequestException(
        `Order in status "${existing.status}" cannot be cancelled.`,
      );
    }

    const normalizedReason = normalizeAndValidateCancellationReason(params.reason);

    // Concurrency & exact-once stock restoration safeguard:
    // Require eligible status and isStockRestored = false atomically.
    const updateResult = await tx.order.updateMany({
      where: {
        id: existing.id,
        ...(params.enforceOwnerUserId !== undefined
          ? { userId: params.enforceOwnerUserId }
          : {}),
        status: {
          in: [
            OrderStatus.PENDING,
            OrderStatus.CONFIRMED,
            OrderStatus.PROCESSING,
          ],
        },
        isStockRestored: false,
      },
      data: {
        status: OrderStatus.CANCELLED,
        cancellationReason: normalizedReason,
        cancelledAt: new Date(),
        cancelledByUserId: params.actorUserId,
        isStockRestored: true,
      },
    });

    if (updateResult.count !== 1) {
      throw new BadRequestException(
        'Order cancellation conflicted with a concurrent update or order was already cancelled. Inventory was not restored.',
      );
    }

    // Restore inventory atomically ONLY for remaining active units inside the same transaction
    for (const item of existing.items) {
      const alreadyCancelled = item.cancelledQuantity ?? 0;
      const remainingQty = Math.max(0, item.quantity - alreadyCancelled);

      if (remainingQty <= 0) {
        continue;
      }

      const itemUpdate = await tx.orderItem.updateMany({
        where: {
          id: item.id,
          orderId: existing.id,
          cancelledQuantity: alreadyCancelled,
        },
        data: {
          cancelledQuantity: item.quantity,
        },
      });

      if (itemUpdate.count !== 1) {
        throw new ConflictException(
          'Order item quantities changed concurrently during order cancellation. Inventory was not restored.',
        );
      }

      await tx.product.update({
        where: { id: item.productId },
        data: {
          stock: {
            increment: remainingQty,
          },
        },
      });

      await tx.orderItemCancellationHistory.create({
        data: {
          orderId: existing.id,
          orderItemId: item.id,
          productId: item.productId,
          productNameSnapshot: item.productName ?? 'Product',
          unitPrice: new Prisma.Decimal(item.price ?? 0),
          cancelledQuantity: remainingQty,
          reason: normalizedReason,
          changedByUserId: params.actorUserId,
        },
      });
    }

    // Record status transition audit history attributed to actorUserId
    await tx.orderStatusHistory.create({
      data: {
        orderId: existing.id,
        previousStatus: existing.status,
        newStatus: OrderStatus.CANCELLED,
        changedByUserId: params.actorUserId,
        reason: normalizedReason,
      },
    });

    return params.loadOrder(tx);
  });
}

export interface CancelOrderItemTransactionParams<TResult> {
  orderId: number;
  orderItemId: number;
  quantity: unknown;
  reason: unknown;
  actorUserId: number | null;
  enforceOwnerUserId?: number;
  loadOrder: (tx: Prisma.TransactionClient) => Promise<TResult>;
}

/**
 * Shared atomic partial order item cancellation helper.
 * Used by both customer (PATCH /orders/:id/items/:itemId/cancel) and admin
 * (PATCH /admin/orders/:id/items/:itemId/cancel).
 *
 * - Acquires parent Order FOR UPDATE lock before reading items/status.
 * - Restores Product.stock strictly for the cancelled quantity.
 * - Recalculates subtotal, deliveryFee, and total using Prisma.Decimal arithmetic.
 * - Automatically transitions the Order to CANCELLED when all remaining units reach zero.
 */
export async function cancelOrderItemInTransaction<TResult>(
  prisma: PrismaService,
  params: CancelOrderItemTransactionParams<TResult>,
): Promise<TResult> {
  return prisma.$transaction(async (tx) => {
    await lockOrderRowInTransaction(tx, params.orderId);

    const existing = await tx.order.findUnique({
      where: { id: params.orderId },
      include: {
        items: {
          orderBy: { id: 'asc' },
        },
      },
    });

    if (
      !existing ||
      (params.enforceOwnerUserId !== undefined &&
        existing.userId !== params.enforceOwnerUserId)
    ) {
      throw new NotFoundException(`Order with ID ${params.orderId} not found`);
    }

    if (existing.status === OrderStatus.CANCELLED) {
      throw new BadRequestException(
        'Cannot cancel items on an order that is already "CANCELLED".',
      );
    }

    if (existing.status === OrderStatus.DELIVERED) {
      throw new BadRequestException(
        'Cannot cancel items on an order with terminal status "DELIVERED".',
      );
    }

    if (existing.status === OrderStatus.SHIPPED) {
      throw new BadRequestException(
        'Cannot cancel items on an order in status "SHIPPED". Shipped orders cannot be modified.',
      );
    }

    if (!CANCELLABLE_ORDER_STATUSES.includes(existing.status)) {
      throw new BadRequestException(
        `Items cannot be cancelled when order is in status "${existing.status}".`,
      );
    }

    const targetItem = existing.items.find(
      (item) => item.id === params.orderItemId,
    );

    if (!targetItem) {
      throw new NotFoundException(
        `Order item with ID ${params.orderItemId} not found in order ${params.orderId}`,
      );
    }

    const normalizedReason = normalizeAndValidateCancellationReason(params.reason);
    const alreadyCancelled = targetItem.cancelledQuantity ?? 0;
    const remainingForTarget = targetItem.quantity - alreadyCancelled;
    const requestedQuantity = normalizeAndValidateCancellationQuantity(
      params.quantity,
      remainingForTarget,
    );

    const nextCancelledQuantityForItem = alreadyCancelled + requestedQuantity;

    const itemUpdateResult = await tx.orderItem.updateMany({
      where: {
        id: targetItem.id,
        orderId: existing.id,
        cancelledQuantity: alreadyCancelled,
      },
      data: {
        cancelledQuantity: nextCancelledQuantityForItem,
      },
    });

    if (itemUpdateResult.count !== 1) {
      throw new ConflictException(
        'Order item cancellation conflicted with a concurrent update. Please refresh and try again.',
      );
    }

    await tx.product.update({
      where: { id: targetItem.productId },
      data: {
        stock: {
          increment: requestedQuantity,
        },
      },
    });

    let remainingTotalUnits = 0;
    let remainingSubtotal = new Prisma.Decimal(0);

    for (const item of existing.items) {
      const effectiveCancelled =
        item.id === targetItem.id
          ? nextCancelledQuantityForItem
          : (item.cancelledQuantity ?? 0);
      const activeQty = Math.max(0, item.quantity - effectiveCancelled);
      remainingTotalUnits += activeQty;

      if (activeQty > 0) {
        const lineSubtotal = new Prisma.Decimal(item.price).mul(activeQty);
        remainingSubtotal = remainingSubtotal.add(lineSubtotal);
      }
    }

    const allItemsCancelled = remainingTotalUnits === 0;

    let nextSubtotal: Prisma.Decimal;
    let nextDeliveryFee: Prisma.Decimal;
    let nextTotal: Prisma.Decimal;

    if (allItemsCancelled) {
      nextSubtotal = new Prisma.Decimal(0);
      nextDeliveryFee = new Prisma.Decimal(0);
      nextTotal = new Prisma.Decimal(0);
    } else {
      nextSubtotal = remainingSubtotal;

      const hasCheckoutSnapshots =
        existing.appliedDeliveryFee !== null &&
        existing.appliedDeliveryFee !== undefined &&
        existing.appliedFreeDeliveryThreshold !== null &&
        existing.appliedFreeDeliveryThreshold !== undefined;

      if (hasCheckoutSnapshots) {
        if (remainingSubtotal.eq(0)) {
          nextDeliveryFee = new Prisma.Decimal(0);
        } else {
          const threshold = new Prisma.Decimal(
            existing.appliedFreeDeliveryThreshold!,
          );
          const snapshotFee = new Prisma.Decimal(existing.appliedDeliveryFee!);
          nextDeliveryFee = remainingSubtotal.gte(threshold)
            ? new Prisma.Decimal(0)
            : snapshotFee;
        }
      } else {
        // Historical orders with null snapshots preserve existing deliveryFee for partial cancellations
        nextDeliveryFee = new Prisma.Decimal(existing.deliveryFee);
      }

      nextTotal = nextSubtotal.add(nextDeliveryFee);
    }

    const orderUpdateData: Prisma.OrderUncheckedUpdateManyInput = allItemsCancelled
      ? {
          subtotal: nextSubtotal,
          deliveryFee: nextDeliveryFee,
          total: nextTotal,
          status: OrderStatus.CANCELLED,
          isStockRestored: true,
          cancelledAt: new Date(),
          cancelledByUserId: params.actorUserId,
          cancellationReason: normalizedReason,
        }
      : {
          subtotal: nextSubtotal,
          deliveryFee: nextDeliveryFee,
          total: nextTotal,
        };

    const orderUpdateResult = await tx.order.updateMany({
      where: {
        id: existing.id,
        ...(params.enforceOwnerUserId !== undefined
          ? { userId: params.enforceOwnerUserId }
          : {}),
        status: {
          in: [
            OrderStatus.PENDING,
            OrderStatus.CONFIRMED,
            OrderStatus.PROCESSING,
          ],
        },
        isStockRestored: false,
      },
      data: orderUpdateData,
    });

    if (orderUpdateResult.count !== 1) {
      throw new ConflictException(
        'Order cancellation conflicted with a concurrent status update. Inventory was not restored.',
      );
    }

    await tx.orderItemCancellationHistory.create({
      data: {
        orderId: existing.id,
        orderItemId: targetItem.id,
        productId: targetItem.productId,
        productNameSnapshot: targetItem.productName,
        unitPrice: new Prisma.Decimal(targetItem.price),
        cancelledQuantity: requestedQuantity,
        reason: normalizedReason,
        changedByUserId: params.actorUserId,
      },
    });

    if (allItemsCancelled) {
      await tx.orderStatusHistory.create({
        data: {
          orderId: existing.id,
          previousStatus: existing.status,
          newStatus: OrderStatus.CANCELLED,
          changedByUserId: params.actorUserId,
          reason: normalizedReason,
        },
      });
    }

    return params.loadOrder(tx);
  });
}
