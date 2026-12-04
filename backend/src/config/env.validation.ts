import { plainToInstance } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUrl, Matches, MinLength, validateSync } from 'class-validator';

// Required at boot: the app refuses to start when any of these is missing or malformed.
class EnvironmentVariables {
  @IsString() @IsNotEmpty() MONGODB_URI: string;
  @IsString() @IsNotEmpty() GOOGLE_CLIENT_ID: string;
  @IsString() @IsNotEmpty() GOOGLE_CLIENT_SECRET: string;
  @IsUrl({ require_tld: false, require_protocol: true }) GOOGLE_CALLBACK_URL: string;
  @IsString() @MinLength(32) JWT_SECRET: string;
  @IsString() @MinLength(32) COOKIE_SECRET: string;
  @IsUrl({ require_tld: false, require_protocol: true }) FRONTEND_URL: string;
  @IsString() @IsNotEmpty() ALLOWED_EMAIL_DOMAINS: string;
  @IsString() @IsNotEmpty() ADMIN_EMAILS: string;

  // Optional: upload template from scan (OCR). Left out, the feature is hidden and the app still boots.
  @IsOptional() @IsIn(['azure', '']) OCR_ENGINE?: string;
  @IsOptional() @IsUrl({ require_tld: false, require_protocol: true }) AZURE_DI_ENDPOINT?: string;
  @IsOptional() @IsString() AZURE_DI_KEY?: string;
  @IsOptional() @Matches(/^[1-9]\d*$/, { message: 'AZURE_DI_PAGES_PER_REQUEST must be a whole number >= 1' })
  AZURE_DI_PAGES_PER_REQUEST?: string;
  // A share, not a percentage: "70" would otherwise be silently replaced by the default
  @IsOptional() @Matches(/^(0(\.\d+)?|1(\.0+)?)$/, { message: 'OCR_LOW_CONFIDENCE must be between 0 and 1, e.g. 0.7' })
  OCR_LOW_CONFIDENCE?: string;

  // Optional runtime settings (read in main.ts / configure-app.ts)
  @IsOptional() @Matches(/^\d{1,5}$/, { message: 'PORT must be a port number' }) PORT?: string;
  // Express "trust proxy" value: true/false, a hop count, "loopback", or a list of addresses
  @IsOptional() @IsString() TRUST_PROXY?: string;
  // Resolver for mongodb+srv:// lookups: empty = 1.1.1.1, "system" = OS resolver, or "a, b" (see config/dns.ts)
  @IsOptional()
  @Matches(/^\s*(system|[0-9a-fA-F.:]+(\s*,\s*[0-9a-fA-F.:]+)*)?\s*$/i, {
    message: 'DNS_SERVERS must be "system" or a comma-separated list of IP addresses',
  })
  DNS_SERVERS?: string;
}

export function validateEnv(config: Record<string, unknown>) {
  const env = plainToInstance(EnvironmentVariables, config);
  const errors = validateSync(env, { skipMissingProperties: false });
  if (errors.length) {
    // Only names and rules: values may be secrets
    const detail = errors.map((e) => `${e.property} (${Object.keys(e.constraints ?? {}).join(', ')})`).join('; ');
    throw new Error(`Invalid environment configuration: ${detail}`);
  }
  return config;
}

// "a.com, B.com" -> ['a.com', 'b.com']
export const parseList = (value?: string) =>
  (value ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
