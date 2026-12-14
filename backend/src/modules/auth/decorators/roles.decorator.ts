import { SetMetadata } from '@nestjs/common';
import type { Role } from '../../users/schemas/user.schema';

// Read by RolesGuard: the route or controller needs one of these roles
export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
