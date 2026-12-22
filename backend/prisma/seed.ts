import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { PrismaClient } from '../src/generated/prisma/client.js';

dotenv.config({ path: resolve(import.meta.dirname, '../.env') });
dotenv.config({ path: resolve(import.meta.dirname, '../../.env') });

const databaseUrl = process.env['DATABASE_URL'];
if (!databaseUrl || databaseUrl.trim().length === 0) {
  throw new Error('DATABASE_URL is required to run the seed script.');
}

const adminEmail = 'admin@krikbuzz.live';
const adminPassword = process.env['SEED_ADMIN_PASSWORD']?.trim() || 'Admin@12345';
const demoMatchId = 'demo';

const adapter = new PrismaPg({ connectionString: databaseUrl });
const prisma = new PrismaClient({ adapter });

async function main(): Promise<void> {
  const passwordHash = await bcrypt.hash(adminPassword, 12);

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: { role: 'ADMIN' },
    create: {
      email: adminEmail,
      passwordHash,
      name: 'Krikbuzz Admin',
      role: 'ADMIN',
    },
    select: { id: true, email: true, role: true },
  });

  const demoMatch = await prisma.match.upsert({
    where: { id: demoMatchId },
    update: {},
    create: {
      id: demoMatchId,
      title: 'India vs Australia — Live Demo',
      teamA: 'IND',
      teamB: 'AUS',
      status: 'LIVE',
      currentInnings: 1,
      currentOver: 0,
    },
    select: { id: true, title: true, status: true },
  });

  console.log('Seeded admin user:', admin);
  console.log('Seeded demo match:', demoMatch);
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
