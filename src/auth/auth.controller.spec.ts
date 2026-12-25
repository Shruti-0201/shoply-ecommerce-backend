import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

describe('AuthController', () => {
  let controller: AuthController;
  let service: {
    register: ReturnType<typeof vi.fn>;
    login: ReturnType<typeof vi.fn>;
    getProfile: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    service = {
      register: vi.fn(),
      login: vi.fn(),
      getProfile: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: service }],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('register should delegate to authService.register', async () => {
    const dto = {
      name: 'Test User',
      email: 'test.user@example.com',
      password: 'StrongPassword123',
    };
    service.register.mockResolvedValue({
      accessToken: 'jwt_token',
      user: { id: 1, name: 'Test User', email: 'test.user@example.com' },
    });

    const result = await controller.register(dto);
    expect(service.register).toHaveBeenCalledWith(dto);
    expect(result.accessToken).toBe('jwt_token');
  });

  it('login should delegate to authService.login', async () => {
    const dto = {
      email: 'test.user@example.com',
      password: 'StrongPassword123',
    };
    service.login.mockResolvedValue({
      accessToken: 'jwt_token',
      user: { id: 1, name: 'Test User', email: 'test.user@example.com' },
    });

    const result = await controller.login(dto);
    expect(service.login).toHaveBeenCalledWith(dto);
    expect(result.accessToken).toBe('jwt_token');
  });

  it('getProfile should delegate to authService.getProfile', async () => {
    service.getProfile.mockResolvedValue({
      id: 1,
      name: 'Test User',
      email: 'test.user@example.com',
    });

    const result = await controller.getProfile(1);
    expect(service.getProfile).toHaveBeenCalledWith(1);
    expect(result.id).toBe(1);
  });
});
