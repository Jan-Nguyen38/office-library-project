import { SetMetadata } from '@nestjs/common';

// Skips JwtAuthGuard for this route or controller
export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
