import bcrypt from 'bcrypt';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  PrismaClient,
  Role,
} from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { assertLiveQaDatabase } from '../test/qa-db-guard.js';

export async function seedQaFixtures(): Promise<void> {
  const { activeDatabase } = await assertLiveQaDatabase();
  if (activeDatabase !== 'shoply_qa') {
    throw new Error(`Refusing QA fixtures outside shoply_qa (got ${activeDatabase})`);
  }

  const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL!,
  });
  const prisma = new PrismaClient({ adapter });

  const adminName = process.env.QA_ADMIN_NAME?.trim() || 'Shoply QA Administrator';
  const adminEmail = (process.env.QA_ADMIN_EMAIL || 'qa.admin@shoply.test')
    .trim()
    .toLowerCase();
  const adminPassword = process.env.QA_ADMIN_PASSWORD || '';

  const cust1Name = process.env.QA_CUSTOMER_NAME?.trim() || 'Shoply QA Customer';
  const cust1Email = (process.env.QA_CUSTOMER_EMAIL || 'qa.customer@shoply.test')
    .trim()
    .toLowerCase();
  const cust1Password = process.env.QA_CUSTOMER_PASSWORD || '';

  const cust2Name =
    process.env.QA_CUSTOMER2_NAME?.trim() || 'Shoply QA Customer Two';
  const cust2Email = (
    process.env.QA_CUSTOMER2_EMAIL || 'qa.customer2@shoply.test'
  )
    .trim()
    .toLowerCase();
  const cust2Password = process.env.QA_CUSTOMER2_PASSWORD || '';

  if (
    adminPassword.length < 8 ||
    cust1Password.length < 8 ||
    cust2Password.length < 8
  ) {
    throw new Error(
      'QA passwords in .env.test must be present and at least 8 characters long.',
    );
  }

  try {
    const [adminHash, cust1Hash, cust2Hash] = await Promise.all([
      bcrypt.hash(adminPassword, 10),
      bcrypt.hash(cust1Password, 10),
      bcrypt.hash(cust2Password, 10),
    ]);

    // 1. Upsert isolated QA users
    const qaAdmin = await prisma.user.upsert({
      where: { email: adminEmail },
      update: { name: adminName, password: adminHash, role: Role.ADMIN },
      create: {
        name: adminName,
        email: adminEmail,
        password: adminHash,
        role: Role.ADMIN,
      },
    });

    const qaCustomer1 = await prisma.user.upsert({
      where: { email: cust1Email },
      update: { name: cust1Name, password: cust1Hash, role: Role.CUSTOMER },
      create: {
        name: cust1Name,
        email: cust1Email,
        password: cust1Hash,
        role: Role.CUSTOMER,
      },
    });

    const qaCustomer2 = await prisma.user.upsert({
      where: { email: cust2Email },
      update: { name: cust2Name, password: cust2Hash, role: Role.CUSTOMER },
      create: {
        name: cust2Name,
        email: cust2Email,
        password: cust2Hash,
        role: Role.CUSTOMER,
      },
    });

    // 2. Upsert StoreSettings singleton cleanly for QA
    await prisma.storeSettings.upsert({
      where: { id: 1 },
      update: {
        storeName: 'Shoply QA Store',
        supportEmail: 'qa-support@shoply.test',
        supportPhone: '+91 9876543210',
        storeAddress: 'QA Test Hub, Bengaluru',
        deliveryFee: 99,
        freeDeliveryThreshold: 1000,
        enabledPaymentMethods: [
          PaymentMethod.COD,
          PaymentMethod.UPI,
          PaymentMethod.CARD,
        ],
      },
      create: {
        id: 1,
        storeName: 'Shoply QA Store',
        supportEmail: 'qa-support@shoply.test',
        supportPhone: '+91 9876543210',
        storeAddress: 'QA Test Hub, Bengaluru',
        deliveryFee: 99,
        freeDeliveryThreshold: 1000,
        enabledPaymentMethods: [
          PaymentMethod.COD,
          PaymentMethod.UPI,
          PaymentMethod.CARD,
        ],
      },
    });

    // 3. Upsert Categories
    const categoriesSpec = [
      { name: 'Electronics', description: 'QA electronics catalog' },
      { name: 'Home & Kitchen', description: 'QA home and kitchen catalog' },
      { name: 'Fashion', description: 'QA fashion catalog' },
      { name: 'Groceries', description: 'QA groceries catalog' },
      { name: 'QA Empty Category', description: 'Safe disposable category for QA' },
    ];

    const categoryIds = new Map<string, number>();
    for (const spec of categoriesSpec) {
      const cat = await prisma.category.upsert({
        where: { name: spec.name },
        update: { description: spec.description },
        create: spec,
      });
      categoryIds.set(spec.name, cat.id);
    }

    // 4. Upsert Deterministic QA Products
    const productsSpec = [
      {
        name: 'Wireless Headphones',
        categoryName: 'Electronics',
        description:
          'Noise-cancelling wireless headphones for QA checkout and review testing.',
        price: 1999,
        originalPrice: 2499,
        stock: 45,
        imageUrl: '/products/electronics/wireless-headphones.jpg',
      },
      {
        name: 'Wireless Mouse',
        categoryName: 'Electronics',
        description: 'Ergonomic 2.4GHz wireless mouse for QA storefront testing.',
        price: 799,
        originalPrice: 1299,
        stock: 80,
        imageUrl: '/products/electronics/wireless-mouse.jpg',
      },
      {
        name: 'Smart Watch',
        categoryName: 'Electronics',
        description: 'AMOLED fitness smartwatch for QA filter & sorting checks.',
        price: 2999,
        originalPrice: 4999,
        stock: 12,
        imageUrl: '/products/electronics/smart-watch.jpg',
      },
      {
        name: 'QA Limited Stock Item',
        categoryName: 'Electronics',
        description: 'Low stock item capped at 3 units for cart limit verification.',
        price: 499,
        originalPrice: 699,
        stock: 3,
        imageUrl: '/products/electronics/bluetooth-speaker.jpg',
      },
      {
        name: 'QA Out Of Stock Item',
        categoryName: 'Home & Kitchen',
        description: 'Out-of-stock item used to verify disabled cart buttons.',
        price: 899,
        originalPrice: 1099,
        stock: 0,
        imageUrl: '/products/home-kitchen/coffee-maker.jpg',
      },
      {
        name: 'Organic Olive Oil',
        categoryName: 'Groceries',
        description: 'QA grocery bottle testing image normalization fallback.',
        price: 649,
        originalPrice: 799,
        stock: 20,
        imageUrl: 'oil.jpg',
      },
      {
        name: 'QA Disposable Product',
        categoryName: 'Fashion',
        description: 'Disposable QA item safe for admin edit and deletion verification.',
        price: 599,
        originalPrice: 799,
        stock: 15,
        imageUrl: '/products/fashion/mens-casual-tshirt.webp',
      },
    ];

    const productsMap = new Map<string, { id: number; price: Prisma.Decimal; imageUrl: string | null }>();
    for (const item of productsSpec) {
      const categoryId = categoryIds.get(item.categoryName)!;
      const existing = await prisma.product.findFirst({
        where: { name: item.name },
      });

      const data = {
        name: item.name,
        description: item.description,
        price: new Prisma.Decimal(item.price),
        originalPrice: new Prisma.Decimal(item.originalPrice),
        stock: item.stock,
        categoryId,
        imageUrl: item.imageUrl,
      };

      const saved = existing
        ? await prisma.product.update({ where: { id: existing.id }, data })
        : await prisma.product.create({ data });

      productsMap.set(item.name, saved);
    }

    // 5. Reset & re-create deterministic QA Orders (strictly QA-ORD-* numbers)
    await prisma.order.deleteMany({
      where: { orderNumber: { in: ['QA-ORD-1001', 'QA-ORD-1002'] } },
    });

    const headphones = productsMap.get('Wireless Headphones')!;
    const mouse = productsMap.get('Wireless Mouse')!;

    await prisma.order.create({
      data: {
        orderNumber: 'QA-ORD-1001',
        userId: qaCustomer1.id,
        subtotal: new Prisma.Decimal(1999),
        deliveryFee: new Prisma.Decimal(0),
        appliedDeliveryFee: new Prisma.Decimal(99),
        appliedFreeDeliveryThreshold: new Prisma.Decimal(1000),
        total: new Prisma.Decimal(1999),
        status: OrderStatus.DELIVERED,
        paymentMethod: PaymentMethod.CARD,
        paymentStatus: PaymentStatus.PAID,
        customerName: qaCustomer1.name,
        customerPhone: '9876543210',
        customerEmail: qaCustomer1.email,
        shippingAddress: '101 QA Residency, MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560001',
        items: {
          create: [
            {
              productId: headphones.id,
              productName: 'Wireless Headphones',
              thumbnail: headphones.imageUrl,
              price: headphones.price,
              quantity: 1,
            },
          ],
        },
        statusHistory: {
          create: [
            {
              previousStatus: OrderStatus.PENDING,
              newStatus: OrderStatus.DELIVERED,
              changedByUserId: qaAdmin.id,
              reason: 'QA baseline delivered order',
            },
          ],
        },
      },
    });

    await prisma.order.create({
      data: {
        orderNumber: 'QA-ORD-1002',
        userId: qaCustomer2.id,
        subtotal: new Prisma.Decimal(799),
        deliveryFee: new Prisma.Decimal(99),
        appliedDeliveryFee: new Prisma.Decimal(99),
        appliedFreeDeliveryThreshold: new Prisma.Decimal(1000),
        total: new Prisma.Decimal(898),
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.COD,
        paymentStatus: PaymentStatus.PENDING,
        customerName: qaCustomer2.name,
        customerPhone: '9876543211',
        customerEmail: qaCustomer2.email,
        shippingAddress: '202 QA Avenue',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411001',
        items: {
          create: [
            {
              productId: mouse.id,
              productName: 'Wireless Mouse',
              thumbnail: mouse.imageUrl,
              price: mouse.price,
              quantity: 1,
            },
          ],
        },
      },
    });

    // 6. Upsert deterministic QA review (from qaCustomer2 on Wireless Mouse + Headphones)
    await prisma.review.upsert({
      where: {
        userId_productId: {
          userId: qaCustomer2.id,
          productId: mouse.id,
        },
      },
      update: {
        rating: 5,
        comment: 'Smooth QA wireless mouse — isolated fixture review.',
      },
      create: {
        userId: qaCustomer2.id,
        productId: mouse.id,
        rating: 5,
        comment: 'Smooth QA wireless mouse — isolated fixture review.',
      },
    });

    await prisma.review.upsert({
      where: {
        userId_productId: {
          userId: qaCustomer1.id,
          productId: headphones.id,
        },
      },
      update: {
        rating: 5,
        comment: 'Clear audio quality for QA storefront rating check.',
      },
      create: {
        userId: qaCustomer1.id,
        productId: headphones.id,
        rating: 5,
        comment: 'Clear audio quality for QA storefront rating check.',
      },
    });

    console.log(
      `[QA FIXTURES] Seeded isolated QA dataset into "${activeDatabase}":`,
      {
        adminId: qaAdmin.id,
        customerIds: [qaCustomer1.id, qaCustomer2.id],
        categories: categoriesSpec.length,
        products: productsSpec.length,
        orders: 2,
        reviews: 2,
      },
    );
  } finally {
    await prisma.$disconnect();
  }
}

seedQaFixtures().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[QA FIXTURES FAILED] ${message}`);
  process.exit(1);
});
