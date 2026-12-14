import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ParseObjectIdPipe } from './parse-object-id.pipe';

describe('ParseObjectIdPipe', () => {
  const id = new Types.ObjectId().toString();

  it('passes a valid ObjectId through unchanged', () => {
    expect(new ParseObjectIdPipe().transform(id)).toBe(id);
  });

  it("rejects with 400 'Invalid ID' by default", () => {
    expect(() => new ParseObjectIdPipe().transform('nope')).toThrow(new BadRequestException('Invalid ID'));
  });

  it('uses the message given to the constructor', () => {
    expect(() => new ParseObjectIdPipe('Invalid user ID').transform('nope')).toThrow(
      new BadRequestException('Invalid user ID'),
    );
  });
});
