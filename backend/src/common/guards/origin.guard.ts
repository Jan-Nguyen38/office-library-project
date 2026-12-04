import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// CSRF defence on top of SameSite=Lax: state-changing requests must come from our own frontend.
// Browsers always send Origin on these; the Next.js server sets it when it calls the backend.
@Injectable()
export class OriginGuard implements CanActivate {
  private readonly allowed: string;

  constructor(config: ConfigService) {
    this.allowed = new URL(config.getOrThrow<string>('FRONTEND_URL')).origin;
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (!UNSAFE.has(req.method)) return true;
    if (req.get('origin') !== this.allowed) throw new ForbiddenException('Request origin not allowed');
    return true;
  }
}
