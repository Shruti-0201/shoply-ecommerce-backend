import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { updateOrderCustomerNameInTransaction } from './order-customer-name.helper.js';

describe('updateOrderCustomerNameInTransaction Unit Tests', () => {
  let mockTx: {
    order: {
      findUnique: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    orderCustomerNameHistory: {
      create: ReturnType<typeof vi.fn>;
    };
  };
  let mockPrisma: PrismaService;

  beforeEach(() => {
    mockTx = {
      order: {
        findUnique: vi.fn(),
        updateMany: vi.fn(),
      },
      orderCustomerNameHistory: {
        create: vi.fn(),
      },
    };

    mockPrisma = {
      $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as PrismaService;
  });

  it('allows updating PENDING or CONFIRMED orders and logs OrderCustomerNameHistory', async () => {
    mockTx.order.findUnique.mockResolvedValueOnce({
      id: 10,
      userId: 5,
      status: OrderStatus.PENDING,
      customerName: 'Old Name',
    });
    mockTx.order.updateMany.mockResolvedValueOnce({ count: 1 });
    mockTx.orderCustomerNameHistory.create.mockResolvedValueOnce({ id: 1 });

    const expectedOrder = { id: 10, customerName: 'New Name' };
    const result = await updateOrderCustomerNameInTransaction(mockPrisma, {
      orderId: 10,
      customerName: '  New   Name ',
      actorUserId: 5,
      enforceOwnerUserId: 5,
      loadUpdatedOrder: async () => expectedOrder,
    });

    expect(result).toEqual(expectedOrder);
    expect(mockTx.order.updateMany).toHaveBeenCalledWith({
      where: {
        id: 10,
        userId: 5,
        status: { in: [OrderStatus.PENDING, OrderStatus.CONFIRMED] },
        customerName: 'Old Name',
      },
      data: { customerName: 'New Name' },
    });
    expect(mockTx.orderCustomerNameHistory.create).toHaveBeenCalledWith({
      data: {
        orderId: 10,
        previousName: 'Old Name',
        newName: 'New Name',
        changedByUserId: 5,
      },
    });
  });

  it('returns 404 when customer tries to update another customer order', async () => {
    mockTx.order.findUnique.mockResolvedValueOnce({
      id: 10,
      userId: 99,
      status: OrderStatus.PENDING,
      customerName: 'Owner Name',
    });

    await expect(
      updateOrderCustomerNameInTransaction(mockPrisma, {
        orderId: 10,
        customerName: 'Hacker Name',
        actorUserId: 5,
        enforceOwnerUserId: 5,
        loadUpdatedOrder: async () => null,
      }),
    ).rejects.toThrow(NotFoundException);
    expect(mockTx.order.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    OrderStatus.PROCESSING,
    OrderStatus.SHIPPED,
    OrderStatus.DELIVERED,
    OrderStatus.CANCELLED,
  ])('rejects editing when order status is %s', async (status) => {
    mockTx.order.findUnique.mockResolvedValueOnce({
      id: 10,
      userId: 5,
      status,
      customerName: 'Existing Name',
    });

    await expect(
      updateOrderCustomerNameInTransaction(mockPrisma, {
        orderId: 10,
        customerName: 'Updated Name',
        actorUserId: 81,
        loadUpdatedOrder: async () => null,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(mockTx.order.updateMany).not.toHaveBeenCalled();
  });

  it('rejects same-name updates after whitespace normalization', async () => {
    mockTx.order.findUnique.mockResolvedValueOnce({
      id: 10,
      userId: 5,
      status: OrderStatus.CONFIRMED,
      customerName: 'Alice Smith',
    });

    await expect(
      updateOrderCustomerNameInTransaction(mockPrisma, {
        orderId: 10,
        customerName: '  Alice   Smith  ',
        actorUserId: 5,
        enforceOwnerUserId: 5,
        loadUpdatedOrder: async () => null,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects concurrent status move to PROCESSING when updateMany returns 0 rows', async () => {
    mockTx.order.findUnique
      .mockResolvedValueOnce({
        id: 10,
        userId: 5,
        status: OrderStatus.CONFIRMED,
        customerName: 'Alice Smith',
      })
      .mockResolvedValueOnce({
        status: OrderStatus.PROCESSING,
        customerName: 'Alice Smith',
      });
    mockTx.order.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      updateOrderCustomerNameInTransaction(mockPrisma, {
        orderId: 10,
        customerName: 'Alice Updated',
        actorUserId: 5,
        enforceOwnerUserId: 5,
        loadUpdatedOrder: async () => null,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(mockTx.orderCustomerNameHistory.create).not.toHaveBeenCalled();
  });

  it('throws ConflictException (409) when another actor edited customerName concurrently', async () => {
    mockTx.order.findUnique
      .mockResolvedValueOnce({
        id: 10,
        userId: 5,
        status: OrderStatus.PENDING,
        customerName: 'Alice Smith',
      })
      .mockResolvedValueOnce({
        status: OrderStatus.PENDING,
        customerName: 'Concurrent Other Name',
      });
    mockTx.order.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      updateOrderCustomerNameInTransaction(mockPrisma, {
        orderId: 10,
        customerName: 'Alice Updated',
        actorUserId: 81,
        loadUpdatedOrder: async () => null,
      }),
    ).rejects.toThrow(ConflictException);
    expect(mockTx.orderCustomerNameHistory.create).not.toHaveBeenCalled();
  });
});
