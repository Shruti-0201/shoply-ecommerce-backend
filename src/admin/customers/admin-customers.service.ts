import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  deriveOrderItemQuantities,
  mapOrderItemCancellationHistoryEntries,
  ORDER_ITEM_CANCELLATION_HISTORY_INCLUDE,
  OrderItemCancellationHistoryEntry,
} from '../../orders/order-cancellation.helper.js';
import {
  AdminCustomerHasOrdersFilter,
  AdminCustomerSortBy,
  AdminCustomerSortOrder,
  QueryAdminCustomersDto,
} from './dto/query-admin-customers.dto.js';

export const SAFE_ADMIN_CUSTOMER_SELECT = {
  id: true,
  name: true,
  email: true,
  createdAt: true,
} as const;

export const SAFE_ADMIN_CUSTOMER_DETAIL_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
} as const;

export interface AdminCustomerOrderItemDetail {
  id: number;
  productId: number;
  productName: string;
  thumbnail: string | null;
  price: number;
  quantity: number;
  cancelledQuantity: number;
  activeQuantity: number;
}

export interface AdminCustomerShippingRecipient {
  name: string;
  phone: string;
  email: string;
  address: string;
  apartment: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface AdminCustomerOrderStatusHistoryItem {
  id: number;
  previousStatus: OrderStatus;
  newStatus: OrderStatus;
  reason: string | null;
  changedAt: Date;
  actor: {
    id: number;
    name: string;
    email: string;
    role: Role;
  } | null;
}

export interface AdminCustomerOrderDetail {
  id: number;
  orderNumber: string;
  createdAt: Date;
  updatedAt: Date;
  status: OrderStatus;
  paymentMethod: string;
  paymentStatus: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  cancellationReason: string | null;
  cancelledAt: Date | null;
  isStockRestored: boolean;
  shippingRecipient: AdminCustomerShippingRecipient;
  items: AdminCustomerOrderItemDetail[];
  statusHistory: AdminCustomerOrderStatusHistoryItem[];
  itemCancellationHistory: OrderItemCancellationHistoryEntry[];
}

export interface AdminCustomerDetailResponse {
  id: number;
  name: string;
  email: string;
  role: Role;
  createdAt: Date;
  orderCount: number;
  cancelledOrderCount: number;
  totalSpent: number;
  orders: AdminCustomerOrderDetail[];
}

export interface AdminCustomerListItem {
  id: number;
  name: string;
  email: string;
  createdAt: Date;
  orderCount: number;
  totalSpent: number;
  cancelledOrderCount: number;
  isTestCleanupEligible: boolean;
}

export interface AdminCustomersListResponse {
  customers: AdminCustomerListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface DeleteTestCustomerResult {
  success: boolean;
  message: string;
  deletedCustomerId: number;
  deletedEmail: string;
  deletedOrdersCount: number;
}

@Injectable()
export class AdminCustomersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * GET /admin/customers
   * Retrieve paginated customer accounts (Role.CUSTOMER only) with search,
   * order-activity filtering, sorting, per-customer order/spend metrics,
   * and server-computed test-cleanup eligibility.
   * Never exposes password hashes or ADMIN accounts.
   */
  async findAll(
    query: QueryAdminCustomersDto,
  ): Promise<AdminCustomersListResponse> {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit =
      query.limit && query.limit > 0 ? Math.min(query.limit, 100) : 10;
    const skip = (page - 1) * limit;

    const hasOrders = query.hasOrders || AdminCustomerHasOrdersFilter.ALL;
    const sortBy = query.sortBy || AdminCustomerSortBy.CREATED_AT;
    const sortOrder = query.sortOrder || AdminCustomerSortOrder.DESC;

    // Strictly enforce Role.CUSTOMER so ADMIN accounts never appear in customer listings
    const where: Prisma.UserWhereInput = {
      role: Role.CUSTOMER,
    };

    if (query.search && query.search.trim()) {
      const term = query.search.trim();
      where.OR = [
        {
          name: {
            contains: term,
            mode: 'insensitive',
          },
        },
        {
          email: {
            contains: term,
            mode: 'insensitive',
          },
        },
      ];
    }

    const canPaginateDirectly =
      hasOrders === AdminCustomerHasOrdersFilter.ALL &&
      (sortBy === AdminCustomerSortBy.CREATED_AT ||
        sortBy === AdminCustomerSortBy.NAME);

    if (canPaginateDirectly) {
      const [total, users] = await Promise.all([
        this.prisma.user.count({ where }),
        this.prisma.user.findMany({
          where,
          skip,
          take: limit,
          orderBy: [{ [sortBy]: sortOrder }, { id: 'desc' }],
          select: SAFE_ADMIN_CUSTOMER_SELECT,
        }),
      ]);

      const customers = await this.enrichCustomersWithOrderStats(users);

      return {
        customers,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      };
    }

    // When filtering by order activity or sorting by aggregated metrics,
    // fetch matching CUSTOMER accounts with safe select and run constant-count groupBy queries.
    const users = await this.prisma.user.findMany({
      where,
      select: SAFE_ADMIN_CUSTOMER_SELECT,
    });

    const enriched = await this.enrichCustomersWithOrderStats(users);

    const filtered = enriched.filter((customer) => {
      if (hasOrders === AdminCustomerHasOrdersFilter.WITH_ORDERS) {
        return customer.orderCount > 0;
      }
      if (hasOrders === AdminCustomerHasOrdersFilter.NO_ORDERS) {
        return customer.orderCount === 0;
      }
      return true;
    });

    filtered.sort((a, b) => this.compareCustomers(a, b, sortBy, sortOrder));

    const total = filtered.length;
    const customers = filtered.slice(skip, skip + limit);

    return {
      customers,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  /**
   * GET /admin/customers/:id
   * Retrieve complete read-only customer profile, order stats, and order history
   * strictly for Role.CUSTOMER accounts. Returns 404 for nonexistent IDs or ADMIN accounts.
   * Associates orders strictly by Order.userId and keeps account owner separate from shipping recipient.
   */
  async findOne(id: number): Promise<AdminCustomerDetailResponse> {
    const customer = await this.prisma.user.findFirst({
      where: {
        id,
        role: Role.CUSTOMER,
      },
      select: SAFE_ADMIN_CUSTOMER_DETAIL_SELECT,
    });

    if (!customer) {
      throw new NotFoundException(`Customer with ID ${id} not found`);
    }

    const orders = await this.prisma.order.findMany({
      where: {
        userId: id,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        orderNumber: true,
        createdAt: true,
        updatedAt: true,
        status: true,
        paymentMethod: true,
        paymentStatus: true,
        subtotal: true,
        deliveryFee: true,
        total: true,
        cancellationReason: true,
        cancelledAt: true,
        isStockRestored: true,
        customerName: true,
        customerPhone: true,
        customerEmail: true,
        shippingAddress: true,
        apartment: true,
        city: true,
        state: true,
        pincode: true,
          items: {
            orderBy: { id: 'asc' },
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
          statusHistory: {
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              previousStatus: true,
              newStatus: true,
              reason: true,
              createdAt: true,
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
          itemCancellationHistory: ORDER_ITEM_CANCELLATION_HISTORY_INCLUDE,
      },
    });

    const orderCount = orders.length;
    const cancelledOrderCount = orders.filter(
      (order) => order.status === OrderStatus.CANCELLED,
    ).length;

    const totalSpentRaw = orders
      .filter((order) => order.status !== OrderStatus.CANCELLED)
      .reduce((sum, order) => sum + Number(order.total), 0);
    const totalSpent = Number(totalSpentRaw.toFixed(2));

    return {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      role: customer.role,
      createdAt: customer.createdAt,
      orderCount,
      cancelledOrderCount,
      totalSpent,
      orders: orders.map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        status: order.status,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        subtotal: Number(order.subtotal),
        deliveryFee: Number(order.deliveryFee),
        total: Number(order.total),
        cancellationReason: order.cancellationReason,
        cancelledAt: order.cancelledAt,
        isStockRestored: order.isStockRestored,
        shippingRecipient: {
          name: order.customerName,
          phone: order.customerPhone,
          email: order.customerEmail,
          address: order.shippingAddress,
          apartment: order.apartment,
          city: order.city,
          state: order.state,
          postalCode: order.pincode,
          country: 'India',
        },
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
          };
        }),
        statusHistory: order.statusHistory.map((entry) => ({
          id: entry.id,
          previousStatus: entry.previousStatus,
          newStatus: entry.newStatus,
          reason: entry.reason,
          changedAt: entry.createdAt,
          actor: entry.changedByUser
            ? {
                id: entry.changedByUser.id,
                name: entry.changedByUser.name,
                email: entry.changedByUser.email,
                role: entry.changedByUser.role,
              }
            : null,
        })),
        itemCancellationHistory: mapOrderItemCancellationHistoryEntries(
          (
            order as typeof order & {
              itemCancellationHistory?: Parameters<
                typeof mapOrderItemCancellationHistoryEntries
              >[0];
            }
          ).itemCancellationHistory,
        ),
      })),
    };
  }

  /**
   * GET /admin/customers/:id/orders/:orderId/history
   * Retrieve chronological status history for an order owned by the specified customer.
   * Verifies customer existence (Role.CUSTOMER) and Order.userId ownership.
   */
  async getCustomerOrderHistory(
    customerId: number,
    orderId: number,
  ): Promise<AdminCustomerOrderStatusHistoryItem[]> {
    const customer = await this.prisma.user.findFirst({
      where: {
        id: customerId,
        role: Role.CUSTOMER,
      },
      select: { id: true },
    });

    if (!customer) {
      throw new NotFoundException(`Customer with ID ${customerId} not found`);
    }

    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        userId: customerId,
      },
      select: { id: true },
    });

    if (!order) {
      throw new NotFoundException(
        `Order with ID ${orderId} not found for customer #${customerId}`,
      );
    }

    const history = await this.prisma.orderStatusHistory.findMany({
      where: { orderId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        previousStatus: true,
        newStatus: true,
        reason: true,
        createdAt: true,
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
      previousStatus: entry.previousStatus,
      newStatus: entry.newStatus,
      reason: entry.reason,
      changedAt: entry.createdAt,
      actor: entry.changedByUser
        ? {
            id: entry.changedByUser.id,
            name: entry.changedByUser.name,
            email: entry.changedByUser.email,
            role: entry.changedByUser.role,
          }
        : null,
    }));
  }

  /**
   * DELETE /admin/customers/:id
   * Permanently delete an eligible test customer account and its cancelled order history.
   * Enforces strict server-side eligibility checks inside a Prisma transaction.
   * Never deletes ADMIN accounts, real domains, active orders, unrestored stock orders, or reviewers.
   * Never modifies product inventory.
   */
  async removeTestCustomer(id: number): Promise<DeleteTestCustomerResult> {
    return this.prisma.$transaction(async (tx) => {
      // 1. Re-fetch user inside transaction
      const user = await tx.user.findUnique({
        where: { id },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      });

      if (!user) {
        throw new NotFoundException(`Customer with ID ${id} not found`);
      }

      // 2. Enforce Role.CUSTOMER (never delete ADMIN accounts)
      if (user.role !== Role.CUSTOMER) {
        throw new BadRequestException(
          `Cannot delete user #${id} because account role is "${user.role}". Only CUSTOMER accounts can be deleted via test customer cleanup.`,
        );
      }

      // 3. Enforce @example.com domain (case-insensitive)
      if (!user.email.toLowerCase().endsWith('@example.com')) {
        throw new BadRequestException(
          `Cannot delete customer "${user.email}". Only test customer accounts ending with @example.com are eligible for permanent cleanup.`,
        );
      }

      // 4. Re-fetch all associated orders inside transaction
      const orders = await tx.order.findMany({
        where: { userId: id },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          isStockRestored: true,
        },
      });

      for (const order of orders) {
        if (order.status !== OrderStatus.CANCELLED) {
          throw new ConflictException(
            `Cannot delete customer "${user.email}" because order ${order.orderNumber} has status "${order.status}". All associated orders must be CANCELLED.`,
          );
        }
        if (!order.isStockRestored) {
          throw new ConflictException(
            `Cannot delete customer "${user.email}" because order ${order.orderNumber} does not have inventory restored (isStockRestored = false).`,
          );
        }
      }

      // 5. Ensure no associated reviews exist
      const reviewCount = await tx.review.count({
        where: { userId: id },
      });
      if (reviewCount > 0) {
        throw new ConflictException(
          `Cannot delete customer "${user.email}" because ${reviewCount} product review(s) exist for this account.`,
        );
      }

      // 6. Ensure no foreign-key references outside deletion scope exist
      const [cancelledByOrderCount, historyActorCount] = await Promise.all([
        tx.order.count({
          where: { cancelledByUserId: id },
        }),
        tx.orderStatusHistory.count({
          where: { changedByUserId: id },
        }),
      ]);

      if (cancelledByOrderCount > 0) {
        throw new ConflictException(
          `Cannot delete customer "${user.email}" because the account is referenced as cancelling actor on ${cancelledByOrderCount} order(s).`,
        );
      }

      if (historyActorCount > 0) {
        throw new ConflictException(
          `Cannot delete customer "${user.email}" because the account is referenced in ${historyActorCount} order status history record(s).`,
        );
      }

      // 7. Execute explicit ordered deletion inside the transaction
      // Order: OrderStatusHistory -> OrderItem -> Order -> User
      const orderIds = orders.map((o) => o.id);
      let deletedOrdersCount = 0;

      if (orderIds.length > 0) {
        await tx.orderStatusHistory.deleteMany({
          where: { orderId: { in: orderIds } },
        });

        await tx.orderItem.deleteMany({
          where: { orderId: { in: orderIds } },
        });

        const deletedOrders = await tx.order.deleteMany({
          where: {
            id: { in: orderIds },
            userId: id,
            status: OrderStatus.CANCELLED,
            isStockRestored: true,
          },
        });

        if (deletedOrders.count !== orderIds.length) {
          throw new ConflictException(
            'Order records changed concurrently during cleanup. Transaction aborted and rolled back.',
          );
        }

        deletedOrdersCount = deletedOrders.count;
      }

      const deletedUser = await tx.user.deleteMany({
        where: {
          id,
          role: Role.CUSTOMER,
        },
      });

      if (deletedUser.count !== 1) {
        throw new ConflictException(
          'Customer account could not be deleted due to a concurrent update. Transaction rolled back.',
        );
      }

      return {
        success: true,
        message: `Test customer "${user.email}" (ID #${user.id}) and ${deletedOrdersCount} cancelled order(s) permanently deleted.`,
        deletedCustomerId: user.id,
        deletedEmail: user.email,
        deletedOrdersCount,
      };
    });
  }

  /**
   * Batch-aggregate orderCount, cancelledOrderCount, totalSpent, and
   * server-side test cleanup eligibility without N+1 queries.
   */
  private async enrichCustomersWithOrderStats(
    users: Array<{
      id: number;
      name: string;
      email: string;
      createdAt: Date;
    }>,
  ): Promise<AdminCustomerListItem[]> {
    if (users.length === 0) {
      return [];
    }

    const userIds = users.map((u) => u.id);

    const [
      orderCounts,
      spendAggregates,
      cancelledOrderCounts,
      ineligibleOrderCounts,
      reviewCounts,
      cancelledByCounts,
      historyActorCounts,
    ] = await Promise.all([
      this.prisma.order.groupBy({
        by: ['userId'],
        where: {
          userId: { in: userIds },
        },
        _count: {
          id: true,
        },
      }),
      this.prisma.order.groupBy({
        by: ['userId'],
        where: {
          userId: { in: userIds },
          status: {
            not: OrderStatus.CANCELLED,
          },
        },
        _sum: {
          total: true,
        },
      }),
      this.prisma.order.groupBy({
        by: ['userId'],
        where: {
          userId: { in: userIds },
          status: OrderStatus.CANCELLED,
        },
        _count: {
          id: true,
        },
      }),
      this.prisma.order.groupBy({
        by: ['userId'],
        where: {
          userId: { in: userIds },
          OR: [
            { status: { not: OrderStatus.CANCELLED } },
            { isStockRestored: false },
          ],
        },
        _count: {
          id: true,
        },
      }),
      this.prisma.review.groupBy({
        by: ['userId'],
        where: {
          userId: { in: userIds },
        },
        _count: {
          id: true,
        },
      }),
      this.prisma.order.groupBy({
        by: ['cancelledByUserId'],
        where: {
          cancelledByUserId: { in: userIds },
        },
        _count: {
          id: true,
        },
      }),
      this.prisma.orderStatusHistory.groupBy({
        by: ['changedByUserId'],
        where: {
          changedByUserId: { in: userIds },
        },
        _count: {
          id: true,
        },
      }),
    ]);

    const countMap = new Map<number, number>();
    for (const row of orderCounts) {
      countMap.set(row.userId, row._count.id);
    }

    const spendMap = new Map<number, number>();
    for (const row of spendAggregates) {
      const sumValue = row._sum.total ? Number(row._sum.total) : 0;
      spendMap.set(row.userId, Number(sumValue.toFixed(2)));
    }

    const cancelledCountMap = new Map<number, number>();
    for (const row of cancelledOrderCounts) {
      cancelledCountMap.set(row.userId, row._count.id);
    }

    const ineligibleOrderMap = new Map<number, number>();
    for (const row of ineligibleOrderCounts) {
      ineligibleOrderMap.set(row.userId, row._count.id);
    }

    const reviewCountMap = new Map<number, number>();
    for (const row of reviewCounts) {
      reviewCountMap.set(row.userId, row._count.id);
    }

    const cancelledByMap = new Map<number, number>();
    for (const row of cancelledByCounts) {
      if (row.cancelledByUserId !== null) {
        cancelledByMap.set(row.cancelledByUserId, row._count.id);
      }
    }

    const historyActorMap = new Map<number, number>();
    for (const row of historyActorCounts) {
      if (row.changedByUserId !== null) {
        historyActorMap.set(row.changedByUserId, row._count.id);
      }
    }

    return users.map((user) => {
      const isExampleDomain = user.email.toLowerCase().endsWith('@example.com');
      const hasIneligibleOrders = (ineligibleOrderMap.get(user.id) ?? 0) > 0;
      const hasReviews = (reviewCountMap.get(user.id) ?? 0) > 0;
      const hasExternalCancelledBy = (cancelledByMap.get(user.id) ?? 0) > 0;
      const hasExternalHistory = (historyActorMap.get(user.id) ?? 0) > 0;

      const isTestCleanupEligible =
        isExampleDomain &&
        !hasIneligibleOrders &&
        !hasReviews &&
        !hasExternalCancelledBy &&
        !hasExternalHistory;

      return {
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.createdAt,
        orderCount: countMap.get(user.id) ?? 0,
        totalSpent: spendMap.get(user.id) ?? 0,
        cancelledOrderCount: cancelledCountMap.get(user.id) ?? 0,
        isTestCleanupEligible,
      };
    });
  }

  private compareCustomers(
    a: AdminCustomerListItem,
    b: AdminCustomerListItem,
    sortBy: AdminCustomerSortBy,
    sortOrder: AdminCustomerSortOrder,
  ): number {
    const dir = sortOrder === AdminCustomerSortOrder.ASC ? 1 : -1;
    let cmp = 0;

    switch (sortBy) {
      case AdminCustomerSortBy.ORDER_COUNT:
        cmp = a.orderCount - b.orderCount;
        break;
      case AdminCustomerSortBy.TOTAL_SPENT:
        cmp = a.totalSpent - b.totalSpent;
        break;
      case AdminCustomerSortBy.NAME:
        cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        break;
      case AdminCustomerSortBy.CREATED_AT:
      default:
        cmp =
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        break;
    }

    if (cmp !== 0) {
      return cmp * dir;
    }

    // Deterministic tie-breaker: newest / highest ID first
    return b.id - a.id;
  }
}
