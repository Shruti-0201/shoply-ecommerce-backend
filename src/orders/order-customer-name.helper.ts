import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

export const EDITABLE_CUSTOMER_NAME_STATUSES: readonly OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.CONFIRMED,
];

export const SAFE_NAME_HISTORY_ACTOR_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
} as const;

export const ORDER_NAME_EDIT_HISTORY_INCLUDE = {
  orderBy: {
    createdAt: 'asc' as const,
  },
  include: {
    changedByUser: {
      select: SAFE_NAME_HISTORY_ACTOR_SELECT,
    },
  },
};

export interface NameEditHistoryActor {
  id: number;
  name: string;
  email: string;
  role: Role;
}

export interface OrderNameEditHistoryItem {
  id: number;
  orderId: number;
  previousName: string;
  newName: string;
  createdAt: Date;
  changedByUser: NameEditHistoryActor | null;
}

interface RawNameEditHistoryRecord {
  id: number;
  orderId: number;
  previousName: string;
  newName: string;
  createdAt: Date;
  changedByUser: NameEditHistoryActor | null;
}

export function mapOrderNameEditHistoryEntries(
  entries: RawNameEditHistoryRecord[] | undefined | null,
): OrderNameEditHistoryItem[] {
  if (!entries || entries.length === 0) {
    return [];
  }

  return entries.map((entry) => ({
    id: entry.id,
    orderId: entry.orderId,
    previousName: entry.previousName,
    newName: entry.newName,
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

export function normalizeAndValidateCustomerName(rawName: unknown): string {
  if (typeof rawName !== 'string') {
    throw new BadRequestException('Customer name must be a string');
  }

  const normalized = rawName.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    throw new BadRequestException('Customer name cannot be empty');
  }
  if (normalized.length < 2) {
    throw new BadRequestException(
      'Customer name must be at least 2 characters long',
    );
  }
  if (normalized.length > 100) {
    throw new BadRequestException(
      'Customer name cannot exceed 100 characters',
    );
  }

  return normalized;
}

export interface UpdateOrderCustomerNameParams<TResult> {
  orderId: number;
  customerName: string;
  actorUserId: number;
  enforceOwnerUserId?: number;
  loadUpdatedOrder: (tx: Prisma.TransactionClient) => Promise<TResult>;
}

/**
 * Shared concurrency-safe transactional customer name update with audit logging.
 * Used by both customer self-service (ownership enforced) and admin endpoints.
 */
export async function updateOrderCustomerNameInTransaction<TResult>(
  prisma: PrismaService,
  params: UpdateOrderCustomerNameParams<TResult>,
): Promise<TResult> {
  const nextName = normalizeAndValidateCustomerName(params.customerName);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        userId: true,
        status: true,
        customerName: true,
      },
    });

    if (
      !existing ||
      (params.enforceOwnerUserId !== undefined &&
        existing.userId !== params.enforceOwnerUserId)
    ) {
      throw new NotFoundException(`Order with ID ${params.orderId} not found`);
    }

    if (!EDITABLE_CUSTOMER_NAME_STATUSES.includes(existing.status)) {
      throw new BadRequestException(
        `Order customer name can only be edited when status is PENDING or CONFIRMED. Current status: "${existing.status}".`,
      );
    }

    if (nextName === existing.customerName) {
      throw new BadRequestException(
        'New customer name must be different from the current customer name.',
      );
    }

    const updateResult = await tx.order.updateMany({
      where: {
        id: existing.id,
        ...(params.enforceOwnerUserId !== undefined
          ? { userId: params.enforceOwnerUserId }
          : {}),
        status: {
          in: [...EDITABLE_CUSTOMER_NAME_STATUSES],
        },
        customerName: existing.customerName,
      },
      data: {
        customerName: nextName,
      },
    });

    if (updateResult.count !== 1) {
      const latest = await tx.order.findUnique({
        where: { id: existing.id },
        select: {
          status: true,
          customerName: true,
        },
      });

      if (!latest) {
        throw new NotFoundException(`Order with ID ${params.orderId} not found`);
      }

      if (!EDITABLE_CUSTOMER_NAME_STATUSES.includes(latest.status)) {
        throw new BadRequestException(
          `Order customer name cannot be edited because order status concurrently changed to "${latest.status}".`,
        );
      }

      throw new ConflictException(
        'Order customer name was modified concurrently by another request. Please refresh and try again.',
      );
    }

    await tx.orderCustomerNameHistory.create({
      data: {
        orderId: existing.id,
        previousName: existing.customerName,
        newName: nextName,
        changedByUserId: params.actorUserId,
      },
    });

    return params.loadUpdatedOrder(tx);
  });
}
