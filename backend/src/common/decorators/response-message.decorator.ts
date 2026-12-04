import { SetMetadata } from '@nestjs/common';

// The `message` TransformInterceptor puts in a success response (default '')
export const RESPONSE_MESSAGE = 'response_message';
export const ResponseMessage = (message: string) => SetMetadata(RESPONSE_MESSAGE, message);
