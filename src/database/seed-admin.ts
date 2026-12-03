import { PasswordHasher } from '@nestjs/authentication';
import { User } from '../users/user.entity.js';
import dataSource from './data-source.js';

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (!email || !password || password.length < 12) {
  throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) first');
}

await dataSource.initialize();
try {
  const users = dataSource.getRepository(User);
  const passwordHash = await new PasswordHasher().hash(password);
  const existing = await users.findOneBy({ email });

  if (existing) {
    await users.update(
      { id: existing.id },
      { role: 'ADMIN', passwordHash, emailVerifiedAt: existing.emailVerifiedAt ?? new Date() },
    );
  } else {
    await users.insert({ fullName: 'Administrator', email, passwordHash, role: 'ADMIN', emailVerifiedAt: new Date() });
  }
  console.log(`Admin ready: ${email}`);
} finally {
  await dataSource.destroy();
}