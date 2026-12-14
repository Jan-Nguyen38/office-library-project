import { BadRequestException, Injectable, Optional, PipeTransform } from '@nestjs/common';
import { isValidObjectId } from 'mongoose';

// Rejects a route param that is not a MongoDB ObjectId with 400 before it reaches a service.
// Usage: @Param('id', new ParseObjectIdPipe('Invalid user ID'))
@Injectable()
export class ParseObjectIdPipe implements PipeTransform<string, string> {
  private readonly message: string;

  constructor(@Optional() message?: string) {
    this.message = message ?? 'Invalid ID';
  }

  transform(value: string): string {
    if (!isValidObjectId(value)) throw new BadRequestException(this.message);
    return value;
  }
}
