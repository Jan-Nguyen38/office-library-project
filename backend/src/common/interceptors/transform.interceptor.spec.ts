import { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { firstValueFrom, of } from 'rxjs';
import { TransformInterceptor } from './transform.interceptor';
import { RESPONSE_MESSAGE } from '../decorators/response-message.decorator';

// Success responses are wrapped as { statusCode, message, data }: part of the API contract
describe('TransformInterceptor', () => {
  const ctx = (statusCode: number, handler: () => void) =>
    ({
      switchToHttp: () => ({ getResponse: () => ({ statusCode }) }),
      getHandler: () => handler,
    }) as unknown as ExecutionContext;
  const returning = (data: unknown): CallHandler => ({ handle: () => of(data) });

  it('wraps the handler result with the status code and an empty message', async () => {
    const interceptor = new TransformInterceptor(new Reflector());
    const out = await firstValueFrom(interceptor.intercept(ctx(200, () => undefined), returning({ id: 1 })));
    expect(out).toEqual({ statusCode: 200, message: '', data: { id: 1 } });
  });

  it('uses the @ResponseMessage metadata of the handler', async () => {
    const handler = () => undefined;
    Reflect.defineMetadata(RESPONSE_MESSAGE, 'Created', handler);
    const interceptor = new TransformInterceptor(new Reflector());
    const out = await firstValueFrom(interceptor.intercept(ctx(201, handler), returning([1, 2])));
    expect(out).toEqual({ statusCode: 201, message: 'Created', data: [1, 2] });
  });

  it('wraps undefined and null results too', async () => {
    const interceptor = new TransformInterceptor(new Reflector());
    expect(await firstValueFrom(interceptor.intercept(ctx(204, () => undefined), returning(undefined)))).toEqual({
      statusCode: 204,
      message: '',
      data: undefined,
    });
    expect(await firstValueFrom(interceptor.intercept(ctx(200, () => undefined), returning(null)))).toEqual({
      statusCode: 200,
      message: '',
      data: null,
    });
  });
});
