import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

async function main() {
  const products = await prisma.product.findMany({
    include: { category: true },
    orderBy: { id: 'asc' },
  });

  console.log(`Total products: ${products.length}`);
  console.log(JSON.stringify(
    products.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category?.name,
      categoryId: p.categoryId,
      imageUrl: p.imageUrl,
    })),
    null,
    2
  ));
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
