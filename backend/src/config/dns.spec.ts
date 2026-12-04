import { DEFAULT_DNS_SERVERS, parseDnsServers } from './dns';

describe('parseDnsServers', () => {
  it('defaults to 1.1.1.1 when unset or empty (previous hard-coded behaviour)', () => {
    expect(DEFAULT_DNS_SERVERS).toEqual(['1.1.1.1']);
    expect(parseDnsServers(undefined)).toEqual(['1.1.1.1']);
    expect(parseDnsServers('  ')).toEqual(['1.1.1.1']);
  });

  it('"system" keeps the operating system resolver', () => {
    expect(parseDnsServers('system')).toBeNull();
    expect(parseDnsServers(' SYSTEM ')).toBeNull();
  });

  it('accepts a comma-separated list', () => {
    expect(parseDnsServers('8.8.8.8, 2001:4860:4860::8888')).toEqual(['8.8.8.8', '2001:4860:4860::8888']);
  });
});
