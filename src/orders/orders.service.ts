import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { StoreSettingsService } from '../store-settings/store-settings.service.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { UpdateOrderCustomerNameDto } from './dto/update-order-customer-name.dto.js';
import { CancelOrderDto } from './dto/cancel-order.dto.js';
import { CancelOrderItemDto } from './dto/cancel-order-item.dto.js';
import {
  cancelOrderInTransaction,
  cancelOrderItemInTransaction,
  deriveOrderItemQuantities,
  mapOrderItemCancellationHistoryEntries,
  ORDER_ITEM_CANCELLATION_HISTORY_INCLUDE,
} from './order-cancellation.helper.js';
import {
  mapOrderNameEditHistoryEntries,
  ORDER_NAME_EDIT_HISTORY_INCLUDE,
  updateOrderCustomerNameInTransaction,
} from './order-customer-name.helper.js';

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeSettingsService: StoreSettingsService,
  ) {}

  /**
   * Create a new order with atomic inventory deduction and server-side pricing.
   */
  async create(userId: number, dto: CreateOrderDto) {
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Order must contain at least one item');
    }

    // Safely normalize items by aggregating duplicate product IDs
    const itemQuantityMap = new Map<number, number>();
    for (const item of dto.items) {
      if (item.quantity <= 0) {
        throw new BadRequestException(
          `Invalid quantity ${item.quantity} for product ID ${item.productId}. Quantity must be at least 1.`,
        );
      }
      const existingQty = itemQuantityMap.get(item.productId) || 0;
      itemQuantityMap.set(item.productId, existingQty + item.quantity);
    }

    const uniqueProductIds = Array.from(itemQuantityMap.keys());

    return this.prisma.$transaction(async (tx) => {
      // 0. Load singleton StoreSettings inside transaction & enforce enabled payment method
      const settings = await this.storeSettingsService.getOrCreateSettings(tx);
      if (!settings.enabledPaymentMethods.includes(dto.paymentMethod)) {
        throw new BadRequestException(
          `Payment method "${dto.paymentMethod}" is currently disabled. Enabled payment methods: ${settings.enabledPaymentMethods.join(', ')}`,
        );
      }

      // 1. Fetch current product information from the database
      const products = await tx.product.findMany({
        where: {
          id: {
            in: uniqueProductIds,
          },
        },
      });

      // 2. Reject nonexistent product IDs
      if (products.length !== uniqueProductIds.length) {
        const foundIds = new Set(products.map((p) => p.id));
        const missingIds = uniqueProductIds.filter((id) => !foundIds.has(id));
        throw new BadRequestException(
          `Product with ID ${missingIds.join(', ')} not found`,
        );
      }

      // Map products for fast lookup
      const productMap = new Map(products.map((p) => [p.id, p]));

      // 3. Validate stock availability before making changes
      for (const productId of uniqueProductIds) {
        const product = productMap.get(productId)!;
        const requestedQty = itemQuantityMap.get(productId)!;

        if (product.stock < requestedQty) {
          throw new BadRequestException(
            `Insufficient stock for product "${product.name}". Available: ${product.stock}, requested: ${requestedQty}`,
          );
        }
      }

      // 4. Calculate pricing snapshot with Prisma Decimal precision
      let subtotal = new Prisma.Decimal(0);
      const orderItemDataList: Array<{
        productId: number;
        productName: string;
        thumbnail: string | null;
        price: Prisma.Decimal;
        quantity: number;
      }> = [];

      for (const productId of uniqueProductIds) {
        const product = productMap.get(productId)!;
        const quantity = itemQuantityMap.get(productId)!;
        const unitPrice = new Prisma.Decimal(product.price);
        const itemTotal = unitPrice.mul(quantity);
        subtotal = subtotal.add(itemTotal);

        orderItemDataList.push({
          productId: product.id,
          productName: product.name,
          thumbnail: product.imageUrl ?? null,
          price: unitPrice,
          quantity,
        });
      }

      // 5. Apply backend-authoritative StoreSettings delivery & total rules:
      // Subtotal >= freeDeliveryThreshold => Free Delivery (₹0)
      // Subtotal < freeDeliveryThreshold => configured deliveryFee
      const { deliveryFee, total } =
        this.storeSettingsService.calculateCheckoutPricing(
          subtotal,
          dto.paymentMethod,
          settings,
        );

      // 6. Concurrency-safe atomic stock deduction
      // Using conditional update (stock >= requestedQuantity) to prevent overselling
      for (const productId of uniqueProductIds) {
        const product = productMap.get(productId)!;
        const quantity = itemQuantityMap.get(productId)!;

        const updateResult = await tx.product.updateMany({
          where: {
            id: productId,
            stock: {
              gte: quantity,
            },
          },
          data: {
            stock: {
              decrement: quantity,
            },
          },
        });

        if (updateResult.count !== 1) {
          throw new BadRequestException(
            `Insufficient stock for product "${product.name}". The item may have just been purchased by another customer.`,
          );
        }
      }

      // 7. Generate unique human-readable order number (e.g. SHP-20261119-ABCD1234)
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const randomSuffix = randomBytes(4).toString('hex').toUpperCase();
      const orderNumber = `SHP-${dateStr}-${randomSuffix}`;

      // 8. Create the Order and its OrderItems in database
      const order = await tx.order.create({
        data: {
          orderNumber,
          userId,
          customerName: dto.customerName.trim(),
          customerPhone: dto.customerPhone.trim(),
          customerEmail: dto.customerEmail.trim(),
          shippingAddress: dto.shippingAddress.trim(),
          apartment: dto.apartment?.trim() || null,
          city: dto.city.trim(),
          state: dto.state.trim(),
          pincode: dto.pincode.trim(),
          status: OrderStatus.PENDING,
          paymentMethod: dto.paymentMethod,
          paymentStatus: PaymentStatus.PENDING,
          subtotal,
          deliveryFee,
          appliedDeliveryFee: new Prisma.Decimal(settings.deliveryFee),
          appliedFreeDeliveryThreshold: new Prisma.Decimal(
            settings.freeDeliveryThreshold,
          ),
          total,
          items: {
            create: orderItemDataList,
          },
        },
        include: {
          items: true,
        },
      });

      // 9. Record initial PENDING status history entry in the same transaction.
      // OrderStatusHistory.previousStatus is non-nullable (OrderStatus) in schema.prisma,
      // so OrderStatus.PENDING is recorded without altering the schema or adding a migration.
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          previousStatus: OrderStatus.PENDING,
          newStatus: OrderStatus.PENDING,
          changedByUserId: userId,
          reason: 'Order placed',
        },
      });

      return {
        ...order,
        items: Array.isArray(order.items)
          ? order.items.map((item) => ({
              ...item,
              ...deriveOrderItemQuantities(item),
            }))
          : [],
        itemCancellationHistory: [],
      };
    });
  }

  private formatCustomerOrderResponse<
    T extends {
      items?: Array<{ quantity: number; cancelledQuantity?: number | null }>;
      customerNameHistory?: Parameters<typeof mapOrderNameEditHistoryEntries>[0];
      itemCancellationHistory?: Parameters<
        typeof mapOrderItemCancellationHistoryEntries
      >[0];
    },
  >(order: T) {
    const {
      customerNameHistory,
      itemCancellationHistory,
      items,
      ...rest
    } = order;
    return {
      ...rest,
      items: (items ?? []).map((item) => ({
        ...item,
        ...deriveOrderItemQuantities(item),
      })),
      nameEditHistory: mapOrderNameEditHistoryEntries(customerNameHistory),
      itemCancellationHistory: mapOrderItemCancellationHistoryEntries(
        itemCancellationHistory,
      ),
    };
  }

  /**
   * Retrieve all orders belonging to the currently authenticated customer.
   * Newest orders first.
   */
  async findMyOrders(userId: number) {
    const orders = await this.prisma.order.findMany({
      where: {
        userId,
      },
      include: {
        items: {
          orderBy: { id: 'asc' },
        },
        customerNameHistory: ORDER_NAME_EDIT_HISTORY_INCLUDE,
        itemCancellationHistory: ORDER_ITEM_CANCELLATION_HISTORY_INCLUDE,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    return orders.map((order) => this.formatCustomerOrderResponse(order));
  }

  /**
   * Retrieve a single order by ID belonging to the authenticated customer.
   * Returns 404 if the order does not exist OR belongs to another customer.
   */
  async findOne(
    id: number,
    userId: number,
    txClient?: Prisma.TransactionClient,
  ) {
    const client = txClient || this.prisma;
    const order = await client.order.findUnique({
      where: {
        id,
      },
      include: {
        items: {
          orderBy: { id: 'asc' },
        },
        customerNameHistory: ORDER_NAME_EDIT_HISTORY_INCLUDE,
        itemCancellationHistory: ORDER_ITEM_CANCELLATION_HISTORY_INCLUDE,
      },
    });

    if (!order || order.userId !== userId) {
      throw new NotFoundException(`Order with ID ${id} not found`);
    }

    return this.formatCustomerOrderResponse(order);
  }

  /**
   * PATCH /orders/:id/customer-name
   * Allow an authenticated customer to correct the recipient customerName on their own
   * PENDING or CONFIRMED order with concurrency safeguards and audit logging.
   */
  async updateCustomerName(
    id: number,
    userId: number,
    dto: UpdateOrderCustomerNameDto,
  ) {
    return updateOrderCustomerNameInTransaction(this.prisma, {
      orderId: id,
      customerName: dto.customerName,
      actorUserId: userId,
      enforceOwnerUserId: userId,
      loadUpdatedOrder: (tx) => this.findOne(id, userId, tx),
    });
  }

  /**
   * PATCH /orders/:id/cancel
   * Allow an authenticated customer to cancel their own PENDING, CONFIRMED, or PROCESSING
   * order with transactional stock restoration and audit history.
   */
  async cancelOrder(id: number, userId: number, dto: CancelOrderDto) {
    return cancelOrderInTransaction(this.prisma, {
      orderId: id,
      reason: dto.reason,
      actorUserId: userId,
      enforceOwnerUserId: userId,
      allowAlreadyCancelledNoOp: false,
      loadOrder: (tx) => this.findOne(id, userId, tx),
    });
  }

  /**
   * PATCH /orders/:id/items/:itemId/cancel
   * Allow an authenticated customer to cancel part or all of an item's quantity
   * on their own PENDING, CONFIRMED, or PROCESSING order.
   */
  async cancelOrderItem(
    orderId: number,
    orderItemId: number,
    userId: number,
    dto: CancelOrderItemDto,
  ) {
    return cancelOrderItemInTransaction(this.prisma, {
      orderId,
      orderItemId,
      quantity: dto.quantity,
      reason: dto.reason,
      actorUserId: userId,
      enforceOwnerUserId: userId,
      loadOrder: (tx) => this.findOne(orderId, userId, tx),
    });
  }
}
