import dotenv from 'dotenv';
import bcrypt from 'bcrypt';
import { PrismaClient, Role } from '@prisma/client';

// Load environment variables from .env
dotenv.config();

const prisma = new PrismaClient();

export async function seedAdmin(): Promise<void> {
  const adminName = process.env.ADMIN_NAME?.trim();
  const rawAdminEmail = process.env.ADMIN_EMAIL?.trim();
  const adminPassword = process.env.ADMIN_PASSWORD;

  // 1. Validate that all required environment variables are present
  if (!adminName) {
    console.error('Error: ADMIN_NAME environment variable is required.');
    process.exit(1);
  }

  if (!rawAdminEmail) {
    console.error('Error: ADMIN_EMAIL environment variable is required.');
    process.exit(1);
  }

  if (!adminPassword) {
    console.error('Error: ADMIN_PASSWORD environment variable is required.');
    process.exit(1);
  }

  // Basic password strength validation
  if (adminPassword.length < 8) {
    console.error('Error: ADMIN_PASSWORD must be at least 8 characters long.');
    process.exit(1);
  }

  // 2. Normalize the admin email address
  const normalizedEmail = rawAdminEmail.toLowerCase();

  // Simple email format validation
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(normalizedEmail)) {
    console.error(`Error: "${rawAdminEmail}" is not a valid email address.`);
    process.exit(1);
  }

  try {
    // 3. Check if an account with this email already exists
    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      // Rule A: If already an ADMIN, report and do not duplicate or overwrite
      if (existingUser.role === Role.ADMIN) {
        console.log(
          `Administrator account with email "${normalizedEmail}" already exists (ID: ${existingUser.id}). No changes made.`,
        );
        return;
      }

      // Rule B: If belongs to a CUSTOMER, refuse to promote or overwrite
      if (existingUser.role === Role.CUSTOMER) {
        console.error(
          `Security Error: Cannot create administrator account. The email "${normalizedEmail}" already belongs to an existing CUSTOMER account (ID: ${existingUser.id}).`,
        );
        console.error(
          'Account separation rule violated: Administrator accounts must use a dedicated, separate email address. Existing customer accounts cannot be promoted.',
        );
        process.exit(1);
      }
    }

    // 4. Hash the password with bcrypt (10 salt rounds)
    const saltRounds = 10;
    const hashedPassword = await bcrypt.hash(adminPassword, saltRounds);

    // 5. Explicitly create the separate user with role ADMIN
    const adminUser = await prisma.user.create({
      data: {
        name: adminName,
        email: normalizedEmail,
        password: hashedPassword,
        role: Role.ADMIN,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
      },
    });

    console.log('✓ Administrator account successfully created:');
    console.log(`   ID: ${adminUser.id}`);
    console.log(`   Name: ${adminUser.name}`);
    console.log(`   Email: ${adminUser.email}`);
    console.log(`   Role: ${adminUser.role}`);
    console.log(`   Created At: ${adminUser.createdAt.toISOString()}`);
  } catch (error) {
    console.error('Failed to bootstrap administrator account:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

// Execute when run directly as a script
if (process.argv[1]?.includes('seed-admin')) {
  seedAdmin().catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
}
