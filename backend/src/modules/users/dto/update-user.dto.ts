import { IsIn, IsOptional } from 'class-validator';
import { ROLES, USER_STATUSES } from '../schemas/user.schema';
import type { Role, UserStatus } from '../schemas/user.schema';

export class UpdateUserDto {
  @IsOptional() @IsIn(ROLES) role?: Role;
  @IsOptional() @IsIn(USER_STATUSES) status?: UserStatus;
}
