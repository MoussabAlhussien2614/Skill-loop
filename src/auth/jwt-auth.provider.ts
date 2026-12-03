import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  JwtBearerProvider,
  type JwtClaims,
} from '@nestjs/authentication';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/user.entity.js';

// Tell @nestjs/authentication our user type; refresh tokens are ours (refreshToken: false).
declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: User;
    refreshTokens: false;
  }
}

/** Runs on every request: loads the current user, so a suspension takes effect at once (AUTH-15). */
@Injectable()
export class JwtAuth extends JwtBearerProvider<User> {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this, { order: 1 });
  }

  async validate({ sub }: JwtClaims): Promise<User | null> {
    if (!sub) return null;
    const user = await this.users.findOneBy({ id: sub });
    return user?.status === 'ACTIVE' ? user : null;
  }
}
