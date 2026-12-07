import { ROLES_KEY, Roles } from './roles.decorator';

describe('@Roles', () => {
  it('stores the role list under "roles" (read by RolesGuard)', () => {
    class Target {
      handler() {}
    }
    const descriptor = Object.getOwnPropertyDescriptor(Target.prototype, 'handler');
    if (!descriptor) throw new Error('no handler');
    Roles('admin')(Target.prototype, 'handler', descriptor);
    expect(ROLES_KEY).toBe('roles');
    expect(Reflect.getMetadata(ROLES_KEY, descriptor.value)).toEqual(['admin']);
  });
});
