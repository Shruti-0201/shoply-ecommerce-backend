import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

const FRONTEND_PUBLIC_DIR = 'D:/cafe/Projects/E commerce/ecommerce-platform/public';
const PRODUCTS_DIR = path.join(FRONTEND_PUBLIC_DIR, 'products');

interface ImageAssignment {
  id: number;
  name: string;
  categoryDir: string;
  filename: string;
  url: string;
}

const assignments: ImageAssignment[] = [
  // --- Electronics ---
  {
    id: 2,
    name: 'Wireless Headphones',
    categoryDir: 'electronics',
    filename: 'wireless-headphones.jpg',
    url: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 4,
    name: 'Wireless Mouse',
    categoryDir: 'electronics',
    filename: 'wireless-mouse.jpg',
    url: 'https://images.unsplash.com/photo-1615663245857-ac93bb7c39e7?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 5,
    name: 'Mechanical Keyboard',
    categoryDir: 'electronics',
    filename: 'mechanical-keyboard.jpg',
    url: 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 6,
    name: 'Smart Watch',
    categoryDir: 'electronics',
    filename: 'smart-watch.jpg',
    url: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 7,
    name: 'Bluetooth Speaker',
    categoryDir: 'electronics',
    filename: 'bluetooth-speaker.jpg',
    url: 'https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?auto=format&fit=crop&w=600&h=600&q=80',
  },

  // --- Fashion ---
  {
    id: 8,
    name: "Men's Casual T-Shirt",
    categoryDir: 'fashion',
    filename: 'mens-casual-tshirt.webp',
    url: 'https://cdn.dummyjson.com/product-images/mens-shirts/gigabyte-aorus-men-tshirt/thumbnail.webp',
  },
  {
    id: 9,
    name: "Women's Handbag",
    categoryDir: 'fashion',
    filename: 'womens-handbag.webp',
    url: 'https://cdn.dummyjson.com/product-images/womens-bags/women-handbag-black/thumbnail.webp',
  },
  {
    id: 10,
    name: 'Denim Jeans',
    categoryDir: 'fashion',
    filename: 'denim-jeans.jpg',
    url: 'https://images.unsplash.com/photo-1541099649105-f69ad21f3246?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 11,
    name: 'Running Shoes',
    categoryDir: 'fashion',
    filename: 'running-shoes.jpg',
    url: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=600&h=600&q=80',
  },

  // --- Home & Kitchen ---
  {
    id: 12,
    name: 'Electric Kettle',
    categoryDir: 'home-kitchen',
    filename: 'electric-kettle.jpg',
    url: 'https://images.unsplash.com/photo-1610649332976-24884b3a5c28?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 13,
    name: 'Coffee Maker',
    categoryDir: 'home-kitchen',
    filename: 'coffee-maker.jpg',
    url: 'https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 14,
    name: 'Storage Containers',
    categoryDir: 'home-kitchen',
    filename: 'storage-containers.jpg',
    url: 'https://images.unsplash.com/photo-1628191081698-44f573462a03?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 15,
    name: 'Table Lamp',
    categoryDir: 'home-kitchen',
    filename: 'table-lamp.webp',
    url: 'https://cdn.dummyjson.com/product-images/home-decoration/table-lamp/thumbnail.webp',
  },

  // --- Beauty ---
  {
    id: 16,
    name: 'Face Moisturizer',
    categoryDir: 'beauty',
    filename: 'face-moisturizer.jpg',
    url: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 17,
    name: 'Mascara',
    categoryDir: 'beauty',
    filename: 'mascara.webp',
    url: 'https://cdn.dummyjson.com/product-images/beauty/essence-mascara-lash-princess/thumbnail.webp',
  },
  {
    id: 18,
    name: 'Lipstick',
    categoryDir: 'beauty',
    filename: 'lipstick.webp',
    url: 'https://cdn.dummyjson.com/product-images/beauty/red-lipstick/thumbnail.webp',
  },
  {
    id: 19,
    name: 'Sunscreen',
    categoryDir: 'beauty',
    filename: 'sunscreen.jpg',
    url: 'https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?auto=format&fit=crop&w=600&h=600&q=80',
  },

  // --- Fragrances ---
  {
    id: 20,
    name: "Men's Perfume",
    categoryDir: 'fragrances',
    filename: 'mens-perfume.webp',
    url: 'https://cdn.dummyjson.com/product-images/fragrances/calvin-klein-ck-one/thumbnail.webp',
  },
  {
    id: 21,
    name: "Women's Eau de Parfum",
    categoryDir: 'fragrances',
    filename: 'womens-eau-de-parfum.webp',
    url: 'https://cdn.dummyjson.com/product-images/fragrances/chanel-coco-noir-eau-de/thumbnail.webp',
  },

  // --- Sports & Fitness ---
  {
    id: 22,
    name: 'Yoga Mat',
    categoryDir: 'sports-fitness',
    filename: 'yoga-mat.jpg',
    url: 'https://images.unsplash.com/photo-1601925260368-ae2f83cf8b7f?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 23,
    name: 'Dumbbells',
    categoryDir: 'sports-fitness',
    filename: 'dumbbells.jpg',
    url: 'https://images.unsplash.com/photo-1584735935682-2f2b69dff9d2?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 24,
    name: 'Water Bottle',
    categoryDir: 'sports-fitness',
    filename: 'water-bottle.jpg',
    url: 'https://images.unsplash.com/photo-1517559421643-54bc2e32021c?auto=format&fit=crop&w=600&h=600&q=80',
  },

  // --- Accessories ---
  {
    id: 25,
    name: 'Sunglasses',
    categoryDir: 'accessories',
    filename: 'sunglasses.webp',
    url: 'https://cdn.dummyjson.com/product-images/sunglasses/classic-sun-glasses/thumbnail.webp',
  },
  {
    id: 26,
    name: 'Wallet',
    categoryDir: 'accessories',
    filename: 'wallet.jpg',
    url: 'https://images.unsplash.com/photo-1620109176813-e91290f6c795?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 27,
    name: 'Wrist Watch',
    categoryDir: 'accessories',
    filename: 'wrist-watch.webp',
    url: 'https://cdn.dummyjson.com/product-images/mens-watches/brown-leather-belt-watch/thumbnail.webp',
  },

  // --- Groceries ---
  {
    id: 28,
    name: 'Organic Green Tea',
    categoryDir: 'groceries',
    filename: 'organic-green-tea.jpg',
    url: 'https://images.unsplash.com/photo-1760074057746-388f7e66c61e?auto=format&fit=crop&w=600&h=600&q=80',
  },
  {
    id: 29,
    name: 'Raw Honey',
    categoryDir: 'groceries',
    filename: 'raw-honey.webp',
    url: 'https://cdn.dummyjson.com/product-images/groceries/honey-jar/thumbnail.webp',
  },
];

async function main() {
  console.log('🖼️ Starting Product Image Downloader & Database Updater...\n');

  // Verify database products
  const currentProducts = await prisma.product.findMany();
  console.log(`Found ${currentProducts.length} total products in database.`);

  let downloadedCount = 0;
  let updatedCount = 0;

  for (const item of assignments) {
    const targetDir = path.join(PRODUCTS_DIR, item.categoryDir);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    const filePath = path.join(targetDir, item.filename);
    const localPublicPath = `/products/${item.categoryDir}/${item.filename}`;

    // 1. Download image if not already present or empty
    if (!fs.existsSync(filePath) || fs.statSync(filePath).size === 0) {
      console.log(`  ⬇ Downloading: ${item.name} (${item.filename})...`);
      const res = await fetch(item.url);
      if (!res.ok) {
        throw new Error(`Failed to fetch ${item.url}: HTTP ${res.status}`);
      }
      const buffer = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(filePath, buffer);
      downloadedCount++;
    } else {
      console.log(`  ✓ File exists: ${filePath}`);
    }

    const fileSize = fs.statSync(filePath).size;
    if (fileSize < 1000) {
      throw new Error(`Downloaded image is abnormally small (${fileSize} bytes): ${filePath}`);
    }

    // 2. Update PostgreSQL record
    const updated = await prisma.product.update({
      where: { id: item.id },
      data: {
        imageUrl: localPublicPath,
      },
    });

    updatedCount++;
    console.log(`  ↻ Updated Product [ID ${updated.id}] "${updated.name}" -> imageUrl: "${updated.imageUrl}" (${fileSize} bytes)`);
  }

  // 3. Final verification
  console.log('\n======================================');
  console.log('✅ Image Processing Complete!');
  console.log(`• Downloaded files: ${downloadedCount}`);
  console.log(`• Updated product records: ${updatedCount}`);

  const missingImageCount = await prisma.product.count({
    where: {
      OR: [{ imageUrl: null }, { imageUrl: '' }],
    },
  });
  console.log(`• Products still missing image: ${missingImageCount}`);
  console.log('======================================\n');
}

main()
  .catch((e) => {
    console.error('❌ Failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
