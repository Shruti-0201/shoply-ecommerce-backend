import 'dotenv/config';
import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

// 1. Initialize Prisma with PostgreSQL driver adapter pattern
const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

// 2. Define sample categories
const categoriesData = [
  'Electronics',
  'Fashion',
  'Home & Kitchen',
  'Beauty',
  'Fragrances',
  'Sports & Fitness',
  'Accessories',
  'Groceries',
];

interface ProductSeedItem {
  name: string;
  categoryName: string;
  description: string;
  price: Prisma.Decimal | number | string;
  originalPrice: Prisma.Decimal | number | string | null;
  stock: number;
  imageUrl: string | null;
}

// 3. Define sample products (27 realistic products across 8 categories with local image paths)
const productsData: ProductSeedItem[] = [
  // --- Electronics ---
  {
    name: 'Wireless Headphones',
    categoryName: 'Electronics',
    description: 'High-fidelity over-ear wireless headphones with active noise cancellation and 30-hour battery life.',
    price: 1999.00,
    originalPrice: 2499.00,
    stock: 45,
    imageUrl: '/products/electronics/wireless-headphones.jpg',
  },
  {
    name: 'Wireless Mouse',
    categoryName: 'Electronics',
    description: 'Ergonomic 2.4GHz optical wireless mouse with silent clicks and adjustable DPI settings.',
    price: 799.00,
    originalPrice: 1299.00,
    stock: 80,
    imageUrl: '/products/electronics/wireless-mouse.jpg',
  },
  {
    name: 'Mechanical Keyboard',
    categoryName: 'Electronics',
    description: 'RGB backlit mechanical keyboard with tactile blue switches and detachable USB-C braided cable.',
    price: 2499.00,
    originalPrice: 3499.00,
    stock: 35,
    imageUrl: '/products/electronics/mechanical-keyboard.jpg',
  },
  {
    name: 'Smart Watch',
    categoryName: 'Electronics',
    description: 'Fitness tracking smartwatch featuring AMOLED display, heart-rate monitoring, and SpO2 tracking.',
    price: 2999.00,
    originalPrice: 4999.00,
    stock: 60,
    imageUrl: '/products/electronics/smart-watch.jpg',
  },
  {
    name: 'Bluetooth Speaker',
    categoryName: 'Electronics',
    description: 'Portable IPX7 waterproof Bluetooth speaker delivering 360-degree stereo sound with deep bass.',
    price: 1499.00,
    originalPrice: 1999.00,
    stock: 50,
    imageUrl: '/products/electronics/bluetooth-speaker.jpg',
  },

  // --- Fashion ---
  {
    name: "Men's Casual T-Shirt",
    categoryName: 'Fashion',
    description: '100% premium combed cotton regular-fit crew neck t-shirt for everyday comfort.',
    price: 499.00,
    originalPrice: 899.00,
    stock: 120,
    imageUrl: '/products/fashion/mens-casual-tshirt.webp',
  },
  {
    name: "Women's Handbag",
    categoryName: 'Fashion',
    description: 'Structured vegan leather handbag with dual handles, detachable shoulder strap, and gold-tone accents.',
    price: 1599.00,
    originalPrice: 2499.00,
    stock: 40,
    imageUrl: '/products/fashion/womens-handbag.webp',
  },
  {
    name: 'Denim Jeans',
    categoryName: 'Fashion',
    description: 'Slim-tapered stretch denim jeans with classic 5-pocket styling and durable stitching.',
    price: 1299.00,
    originalPrice: 1899.00,
    stock: 75,
    imageUrl: '/products/fashion/denim-jeans.jpg',
  },
  {
    name: 'Running Shoes',
    categoryName: 'Fashion',
    description: 'Lightweight cushioned athletic running sneakers with breathable air-mesh upper and shock-absorbing sole.',
    price: 1899.00,
    originalPrice: 2999.00,
    stock: 65,
    imageUrl: '/products/fashion/running-shoes.jpg',
  },

  // --- Home & Kitchen ---
  {
    name: 'Electric Kettle',
    categoryName: 'Home & Kitchen',
    description: '1.8-liter fast-boiling food-grade stainless steel cordless kettle with automatic shut-off protection.',
    price: 899.00,
    originalPrice: 1499.00,
    stock: 70,
    imageUrl: '/products/home-kitchen/electric-kettle.jpg',
  },
  {
    name: 'Coffee Maker',
    categoryName: 'Home & Kitchen',
    description: 'Compact 4-cup drip coffee machine with reusable permanent filter and anti-drip valve.',
    price: 2199.00,
    originalPrice: 2999.00,
    stock: 30,
    imageUrl: '/products/home-kitchen/coffee-maker.jpg',
  },
  {
    name: 'Storage Containers',
    categoryName: 'Home & Kitchen',
    description: 'Set of 6 airtight BPA-free modular kitchen food storage containers with silicone seal locking lids.',
    price: 699.00,
    originalPrice: 999.00,
    stock: 90,
    imageUrl: '/products/home-kitchen/storage-containers.jpg',
  },
  {
    name: 'Table Lamp',
    categoryName: 'Home & Kitchen',
    description: 'Modern touch-sensitive bedside table lamp featuring 3 brightness levels and warm ambient LED lighting.',
    price: 1099.00,
    originalPrice: 1599.00,
    stock: 40,
    imageUrl: '/products/home-kitchen/table-lamp.webp',
  },

  // --- Beauty ---
  {
    name: 'Face Moisturizer',
    categoryName: 'Beauty',
    description: 'Ultra-hydrating daily oil-free gel moisturizer enriched with hyaluronic acid and niacinamide.',
    price: 399.00,
    originalPrice: 599.00,
    stock: 110,
    imageUrl: '/products/beauty/face-moisturizer.jpg',
  },
  {
    name: 'Mascara',
    categoryName: 'Beauty',
    description: 'Smudge-proof waterproof volumizing mascara designed for dramatic clump-free eyelash definition.',
    price: 299.00,
    originalPrice: 449.00,
    stock: 85,
    imageUrl: '/products/beauty/mascara.webp',
  },
  {
    name: 'Lipstick',
    categoryName: 'Beauty',
    description: 'Long-wear matte liquid lipstick providing intense color payoff without drying your lips.',
    price: 349.00,
    originalPrice: 499.00,
    stock: 95,
    imageUrl: '/products/beauty/lipstick.webp',
  },
  {
    name: 'Sunscreen',
    categoryName: 'Beauty',
    description: 'Broad-spectrum SPF 50+ PA++++ ultralight matte finish sunscreen that leaves zero white cast.',
    price: 499.00,
    originalPrice: null,
    stock: 100,
    imageUrl: '/products/beauty/sunscreen.jpg',
  },

  // --- Fragrances ---
  {
    name: "Men's Perfume",
    categoryName: 'Fragrances',
    description: 'Long-lasting woody aromatic Eau de Parfum with notes of Italian bergamot, cedarwood, and amber.',
    price: 1299.00,
    originalPrice: 1999.00,
    stock: 50,
    imageUrl: '/products/fragrances/mens-perfume.webp',
  },
  {
    name: "Women's Eau de Parfum",
    categoryName: 'Fragrances',
    description: 'Elegant romantic floral fragrance featuring delicate notes of blooming jasmine, rose, and warm vanilla.',
    price: 1499.00,
    originalPrice: 2299.00,
    stock: 45,
    imageUrl: '/products/fragrances/womens-eau-de-parfum.webp',
  },

  // --- Sports & Fitness ---
  {
    name: 'Yoga Mat',
    categoryName: 'Sports & Fitness',
    description: '6mm dual-layer anti-tear non-slip eco TPE yoga and workout mat including a convenient carry strap.',
    price: 799.00,
    originalPrice: 1299.00,
    stock: 60,
    imageUrl: '/products/sports-fitness/yoga-mat.jpg',
  },
  {
    name: 'Dumbbells',
    categoryName: 'Sports & Fitness',
    description: 'Set of two 5kg hexagonal anti-roll neoprene coated dumbbells for home strength and fitness workouts.',
    price: 1199.00,
    originalPrice: 1699.00,
    stock: 40,
    imageUrl: '/products/sports-fitness/dumbbells.jpg',
  },
  {
    name: 'Water Bottle',
    categoryName: 'Sports & Fitness',
    description: '1000ml double-wall vacuum insulated stainless steel sports bottle keeping beverages cold for 24h.',
    price: 599.00,
    originalPrice: 799.00,
    stock: 95,
    imageUrl: '/products/sports-fitness/water-bottle.jpg',
  },

  // --- Accessories ---
  {
    name: 'Sunglasses',
    categoryName: 'Accessories',
    description: 'Classic unisex polarized aviator sunglasses with UV400 protective anti-glare scratch-resistant lenses.',
    price: 899.00,
    originalPrice: 1499.00,
    stock: 70,
    imageUrl: '/products/accessories/sunglasses.webp',
  },
  {
    name: 'Wallet',
    categoryName: 'Accessories',
    description: 'Handcrafted top-grain genuine leather bi-fold wallet equipped with RFID blocking protection and coin pouch.',
    price: 649.00,
    originalPrice: 999.00,
    stock: 80,
    imageUrl: '/products/accessories/wallet.jpg',
  },
  {
    name: 'Wrist Watch',
    categoryName: 'Accessories',
    description: 'Minimalist analog quartz wristwatch featuring a black dial and sleek stainless steel mesh band.',
    price: 1799.00,
    originalPrice: 2699.00,
    stock: 35,
    imageUrl: '/products/accessories/wrist-watch.webp',
  },

  // --- Groceries ---
  {
    name: 'Organic Green Tea',
    categoryName: 'Groceries',
    description: 'Pure whole leaf loose green tea harvested from high-elevation estates, rich in natural antioxidants (250g).',
    price: 349.00,
    originalPrice: 499.00,
    stock: 150,
    imageUrl: '/products/groceries/organic-green-tea.jpg',
  },
  {
    name: 'Raw Honey',
    categoryName: 'Groceries',
    description: '100% pure unfiltered raw forest honey packed with naturally occurring pollen and enzymes (500g).',
    price: 450.00,
    originalPrice: 450.00,
    stock: 80,
    imageUrl: '/products/groceries/raw-honey.webp',
  },
];

async function main() {
  console.log('🌱 Starting database seeding for Shoply...');

  // 1. Seed categories idempotently using upsert on the unique name field
  const categoryMap = new Map<string, number>();
  console.log(`\n📁 Seeding ${categoriesData.length} categories...`);

  for (const catName of categoriesData) {
    const category = await prisma.category.upsert({
      where: { name: catName },
      update: {},
      create: { name: catName },
    });
    categoryMap.set(catName, category.id);
    console.log(`  ✓ Category ready: "${catName}" (ID: ${category.id})`);
  }

  // 2. Seed products idempotently (update if exists by name, create otherwise)
  console.log(`\n📦 Seeding ${productsData.length} products...`);
  let createdCount = 0;
  let updatedCount = 0;

  for (const p of productsData) {
    const categoryId = categoryMap.get(p.categoryName);
    if (!categoryId) {
      throw new Error(`Category "${p.categoryName}" was not found in categoryMap!`);
    }

    const existingProduct = await prisma.product.findFirst({
      where: { name: p.name },
    });

    const productPayload = {
      name: p.name,
      description: p.description,
      price: new Prisma.Decimal(p.price),
      originalPrice: p.originalPrice !== null ? new Prisma.Decimal(p.originalPrice) : null,
      stock: p.stock,
      categoryId: categoryId,
      imageUrl: p.imageUrl,
    };

    if (existingProduct) {
      await prisma.product.update({
        where: { id: existingProduct.id },
        data: productPayload,
      });
      updatedCount++;
      console.log(`  ↻ Updated product: "${p.name}" (ID: ${existingProduct.id}, Category: ${p.categoryName})`);
    } else {
      const created = await prisma.product.create({
        data: productPayload,
      });
      createdCount++;
      console.log(`  + Created product: "${p.name}" (ID: ${created.id}, Category: ${p.categoryName})`);
    }
  }

  // 3. Final summary
  const totalCategories = await prisma.category.count();
  const totalProducts = await prisma.product.count();

  console.log('\n======================================');
  console.log('✅ Seeding completed successfully!');
  console.log(`• Products created: ${createdCount}`);
  console.log(`• Products updated: ${updatedCount}`);
  console.log(`• Total categories in DB: ${totalCategories}`);
  console.log(`• Total products in DB: ${totalProducts}`);
  console.log('======================================\n');
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
