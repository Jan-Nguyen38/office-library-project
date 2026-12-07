// Prints an access token for an existing admin, for the Playwright E2E tests (e2e/global-setup.ts). Dev only.
//   npx ts-node --transpile-only scripts/e2e-session.ts
// READ-ONLY on MongoDB: it looks the admin up by email and writes nothing. The email is E2E_ADMIN_EMAIL, or the
// first entry of ADMIN_EMAILS. The token is signed exactly like AuthService.signAccess (sub only, HS256,
// JWT_SECRET) and lives ACCESS_TTL_SEC, so it is only good for one test run.
import { existsSync } from 'fs';
import { JwtService } from '@nestjs/jwt';
import mongoose from 'mongoose';
import { applyDnsServers } from '../src/config/dns';
import { ACCESS_TTL_SEC, JWT_ALGORITHM } from '../src/modules/auth/auth.constants';

interface AdminDoc {
  _id: mongoose.Types.ObjectId;
  role: string;
  status: string;
}

async function main() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const { MONGODB_URI, JWT_SECRET } = process.env;
  const email = (process.env.E2E_ADMIN_EMAIL || (process.env.ADMIN_EMAILS ?? '').split(',')[0]).trim().toLowerCase();
  if (!MONGODB_URI || !JWT_SECRET) throw new Error('MONGODB_URI / JWT_SECRET are not set in backend/.env');
  if (!email) throw new Error('Set E2E_ADMIN_EMAIL (or ADMIN_EMAILS) to an admin who has signed in once');

  applyDnsServers(process.env.DNS_SERVERS); // same resolver as main.ts, for mongodb+srv://
  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 15_000 });
  try {
    const user = await mongoose.connection.collection<AdminDoc>('users').findOne({ email }, { projection: { role: 1, status: 1 } });
    if (!user) throw new Error('No user with that email: sign in once with Google first');
    if (user.role !== 'admin' || user.status !== 'active') throw new Error('That user is not an active admin');
    const jwt = new JwtService({ secret: JWT_SECRET, signOptions: { algorithm: JWT_ALGORITHM, expiresIn: ACCESS_TTL_SEC } });
    process.stdout.write(jwt.sign({ sub: String(user._id) }));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
