import { Injectable } from '@nestjs/common';
import { OrderStatus, PaymentStatus, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  DashboardSummaryResponse,
  RecentOrderResponse,
  TopProductResponse,
} from './dto/dashboard-analytics.dto.js';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Aggregate high-level store metrics:
   * - totalProducts: Total products in the database
   * - totalOrders: Total orders in the database
   * - totalCustomers: Total users with role CUSTOMER
   * - totalRevenue: Sum of order totals for orders with paymentStatus === PAID and status !== CANCELLED
   */
  async getDashboardSummary(): Promise<DashboardSummaryResponse> {
    const [totalProducts, totalOrders, totalCustomers, revenueAggregate] =
      await Promise.all([
        this.prisma.product.count(),
        this.prisma.order.count(),
        this.prisma.user.count({
          where: { role: Role.CUSTOMER },
        }),
        this.prisma.order.aggregate({
          _sum: { total: true },
          where: {
            paymentStatus: PaymentStatus.PAID,
            status: { not: OrderStatus.CANCELLED },
          },
        }),
      ]);

    const totalRevenue = revenueAggregate._sum.total
      ? Number(revenueAggregate._sum.total)
      : 0;

    return {
      totalProducts,
      totalOrders,
      totalCustomers,
      totalRevenue,
    };
  }

  /**
   * Retrieve the latest customer orders sorted by creation date descending.
   * Strips all internal authentication tokens, passwords, and sensitive credentials.
   */
  async getRecentOrders(limit: number = 5): Promise<RecentOrderResponse[]> {
    const orders = await this.prisma.order.findMany({
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        orderNumber: true,
        total: true,
        status: true,
        paymentMethod: true,
        paymentStatus: true,
        customerName: true,
        customerEmail: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    return orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      customerName:
        order.customerName || order.user?.name || 'Unknown Customer',
      customerEmail: order.customerEmail || order.user?.email || '',
      total: Number(order.total),
      status: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      createdAt: order.createdAt,
    }));
  }

  /**
   * Retrieve the top-performing products ranked by active units sold from actual order items.
   * Excludes cancelled orders (status === CANCELLED) and cancelled item quantities
   * (quantity - cancelledQuantity) from units sold and sales value.
   * Preserves historical price snapshots recorded on OrderItem at the time of purchase.
   * Does not include unpurchased, fully cancelled, or synthetic products.
   */
  async getTopProducts(limit: number = 5): Promise<TopProductResponse[]> {
    const grouped = await this.prisma.orderItem.groupBy({
      by: ['productId'],
      _sum: {
        quantity: true,
        cancelledQuantity: true,
      },
      where: {
        order: {
          status: {
            not: OrderStatus.CANCELLED,
          },
        },
      },
    });

    const topSold = grouped
      .map((entry) => {
        const orderedUnits = entry._sum.quantity || 0;
        const cancelledUnits =
          (entry._sum as { cancelledQuantity?: number | null })
            .cancelledQuantity || 0;
        const activeUnits = Math.max(0, orderedUnits - cancelledUnits);
        return {
          productId: entry.productId,
          activeUnits,
        };
      })
      .filter((entry) => entry.activeUnits > 0)
      .sort((a, b) => b.activeUnits - a.activeUnits)
      .slice(0, limit);

    if (topSold.length === 0) {
      return [];
    }

    const productIds = topSold.map((item) => item.productId);

    // Fetch live product details for catalog metadata
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      select: {
        id: true,
        name: true,
        imageUrl: true,
        price: true,
      },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    // Query order items for these top products from non-cancelled orders
    // to aggregate historical sales values using active quantities and purchase price snapshots
    const orderItems = await this.prisma.orderItem.findMany({
      where: {
        productId: { in: productIds },
        order: {
          status: {
            not: OrderStatus.CANCELLED,
          },
        },
      },
      select: {
        productId: true,
        productName: true,
        price: true,
        quantity: true,
        cancelledQuantity: true,
        thumbnail: true,
      },
    });

    const salesValueMap = new Map<number, number>();
    const fallbackNameMap = new Map<number, string>();
    const fallbackThumbnailMap = new Map<number, string | null>();

    for (const item of orderItems) {
      const cancelledQty =
        (item as { cancelledQuantity?: number | null }).cancelledQuantity ?? 0;
      const activeQty = Math.max(0, item.quantity - cancelledQty);
      if (activeQty <= 0) {
        continue;
      }

      const currentSales = salesValueMap.get(item.productId) || 0;
      // Preserve historical price snapshot recorded on the OrderItem at the time of purchase
      const itemTotal = Number(item.price) * activeQty;
      salesValueMap.set(item.productId, currentSales + itemTotal);

      if (!fallbackNameMap.has(item.productId) && item.productName) {
        fallbackNameMap.set(item.productId, item.productName);
      }
      if (!fallbackThumbnailMap.has(item.productId) && item.thumbnail) {
        fallbackThumbnailMap.set(item.productId, item.thumbnail);
      }
    }

    return topSold.map((entry) => {
      const product = productMap.get(entry.productId);
      const unitsSold = entry.activeUnits;
      const totalSales = Number(
        (salesValueMap.get(entry.productId) || 0).toFixed(2),
      );

      return {
        productId: entry.productId,
        name:
          product?.name ||
          fallbackNameMap.get(entry.productId) ||
          `Product #${entry.productId}`,
        imageUrl:
          product?.imageUrl ||
          fallbackThumbnailMap.get(entry.productId) ||
          null,
        currentPrice: product ? Number(product.price) : null,
        totalUnitsSold: unitsSold,
        totalSalesValue: totalSales,
      };
    });
  }
}
