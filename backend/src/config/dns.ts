import { setServers } from 'node:dns/promises';

// Resolver for dns.promises.resolve*, which the MongoDB driver uses for mongodb+srv:// (SRV/TXT lookups).
// Some ISP resolvers fail those lookups, hence a public resolver by default. Ordinary hostname lookups
// (getaddrinfo: HTTP calls, Google, Azure) are not affected.
export const DEFAULT_DNS_SERVERS = ['1.1.1.1'];

// DNS_SERVERS: unset or empty -> default; "system" -> the OS resolver; "a, b" -> those servers
export function parseDnsServers(value: string | undefined): string[] | null {
  const raw = (value ?? '').trim();
  if (!raw) return DEFAULT_DNS_SERVERS;
  if (raw.toLowerCase() === 'system') return null;
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

// Called from main.ts before the app (and its MongoDB connection) is created
export function applyDnsServers(value: string | undefined): void {
  const servers = parseDnsServers(value);
  if (servers) setServers(servers);
}
