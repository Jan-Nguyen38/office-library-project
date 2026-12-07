import { IS_PUBLIC_KEY, Public } from './public.decorator';
import { RESPONSE_MESSAGE, ResponseMessage } from './response-message.decorator';

// Read back what a method decorator stored on the handler
const handlerMetadata = (key: string, decorate: MethodDecorator): unknown => {
  class Target {
    handler() {}
  }
  const descriptor = Object.getOwnPropertyDescriptor(Target.prototype, 'handler');
  if (!descriptor) throw new Error('no handler');
  decorate(Target.prototype, 'handler', descriptor);
  return Reflect.getMetadata(key, descriptor.value);
};

// JwtAuthGuard and TransformInterceptor read these keys; their names and values must stay stable
describe('common decorators', () => {
  it('@Public sets isPublic = true', () => {
    expect(IS_PUBLIC_KEY).toBe('isPublic');
    expect(handlerMetadata(IS_PUBLIC_KEY, Public())).toBe(true);
  });

  it('@ResponseMessage stores the message', () => {
    expect(RESPONSE_MESSAGE).toBe('response_message');
    expect(handlerMetadata(RESPONSE_MESSAGE, ResponseMessage('Done'))).toBe('Done');
  });
});
