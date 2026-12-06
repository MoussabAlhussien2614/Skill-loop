import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AppException } from '../common/app.exception.js';
import type { Language } from '../mail/mail-templates.js';
import { MailService } from '../mail/mail.service.js';
import { User } from '../users/user.entity.js';
import { toMe } from '../users/me.mapper.js';
import { UsersService } from '../users/users.service.js';
import { WelcomeService } from '../wallet/welcome.service.js';
import type { ChangePasswordInput, LoginInput, RegisterInput } from './auth.schemas.js';
import { AuthTokens, AuthTokensService } from './auth-tokens.service.js';
import { EmailTokenService } from './email-token.service.js';
import { PasswordService } from './password.service.js';
import { RefreshTokenService } from './refresh-token.service.js';
import { LoginAttemptsService } from './login-attempts.service.js';
import { ForgotPasswordLimiter } from './forgot-password.limiter.js';
import { RateLimiter } from '../common/rate-limiter.js';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env.validation.js';
import { isUniqueViolation } from '../common/db-errors.js';
import { DEFAULT_ROLE } from './permissions.js';

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly passwords: PasswordService,
    private readonly emailTokens: EmailTokenService,
    private readonly welcome: WelcomeService,
    private readonly authTokens: AuthTokensService,
    private readonly mail: MailService,
    private readonly usersService: UsersService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly attempts: LoginAttemptsService,
    private readonly recoveryLimiter: ForgotPasswordLimiter,
    private readonly limiter: RateLimiter,
    private readonly config: ConfigService<Env, true>,
  ) { }

  /** One clear line at startup while the temporary demo setting is on, like the payment warning. */
  onModuleInit(): void {
    if (this.shouldAutoVerifyEmail()) {
      new Logger('AuthService').warn(
        'Email verification is OFF: temporary demo setting (AUTO_VERIFY_EMAIL=true). Set it to false once real SMTP works.',
      );
    }
  }

  /** AUTH-01, AUTH-02: create the account, send the verification email, log the member in. */
  async register(input: RegisterInput, ip: string, language: Language, userAgent: string | null) {
    this.limiter.hit(
      'register',
      ip,
      this.config.get('REGISTER_LIMIT_PER_HOUR', { infer: true }),
      60 * 60 * 1000
    );
    await this.assertAvailable(input.email, input.phone);
    const passwordHash = await this.passwords.hash(input.password);
    const autoVerify = this.shouldAutoVerifyEmail();
    const { userId, verifyToken } = await this.createAccount(input, passwordHash, language, autoVerify);

    const user = await this.usersService.findForMe(userId);
    if (!user) throw new Error('User vanished right after registration');

    if (!autoVerify && verifyToken) {
      void this.mail.sendVerifyEmail(user, verifyToken); // do not await: a mail outage must not fail signup
    }
    const tokens = await this.authTokens.issue(userId, userAgent);
    return { user: toMe(user), tokens, needsPhone: user.phone === null };
  }

  /** AUTH-04: verify the email and, when eligible, give the welcome points. One transaction. */
  async verifyEmail(token: string) {
    const { userId, welcomePointsGranted } = await this.dataSource.transaction(async (manager) => {
      const id = await this.emailTokens.consume(manager, token, 'VERIFY_EMAIL');
      await manager.update(User, { id, emailVerifiedAt: IsNull() }, { emailVerifiedAt: new Date() });
      return { userId: id, welcomePointsGranted: await this.welcome.grantIfEligible(manager, id) };
    });

    const user = await this.usersService.findForMe(userId);
    if (!user) throw new AppException(401, 'INVALID_TOKEN', 'Invalid or expired token');
    return { user: toMe(user), welcomePointsGranted };
  }

  /** AUTH-03 */
  async resendVerification(user: User): Promise<void> {
    if (user.emailVerifiedAt) throw new AppException(409, 'ALREADY_EXISTS', 'Email is already verified');
    await this.emailTokens.assertResendAllowed(user.id);
    const token = await this.dataSource.transaction((manager) =>
      this.emailTokens.issue(manager, user.id, 'VERIFY_EMAIL'),
    );
    void this.mail.sendVerifyEmail(user, token);
  }

  /**
   * Temporary demo setting: only AUTO_VERIFY_EMAIL decides (false when missing), production
   * included, because the demo server runs with NODE_ENV=production and has no SMTP yet.
   */
  private shouldAutoVerifyEmail(): boolean {
    return this.config.get('AUTO_VERIFY_EMAIL', { infer: true }) === true;
  }

  private async createAccount(
    input: RegisterInput,
    passwordHash: string,
    language: Language,
    autoVerify: boolean,
  ) {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const inserted = await manager.insert(User, {
          fullName: input.fullName,
          email: input.email,
          phone: input.phone,
          passwordHash,
          role: DEFAULT_ROLE,
          language,
          emailVerifiedAt: autoVerify ? new Date() : null,
        });
        const userId = inserted.identifiers[0].id as string;

        if (autoVerify) {
          await this.welcome.grantIfEligible(manager, userId);
          return { userId, verifyToken: null };
        }

        return { userId, verifyToken: await this.emailTokens.issue(manager, userId, 'VERIFY_EMAIL') };
      });
    } catch (error) {
      // Two signups raced past the check above: report the right conflict instead of a generic one.
      if (isUniqueViolation(error)) await this.assertAvailable(input.email, input.phone);
      throw error;
    }
  }

  private async assertAvailable(email: string, phone: string): Promise<void> {
    const found = await this.users.find({
      where: [{ email }, { phone }],
      select: { id: true, email: true, phone: true },
    });
    if (found.some((user) => user.email === email)) {
      throw new AppException(409, 'EMAIL_TAKEN', 'This email is already registered');
    }
    if (found.some((user) => user.phone === phone)) {
      throw new AppException(409, 'PHONE_TAKEN', 'This phone number is already registered');
    }
  }

  /** AUTH-05, AUTH-08, AUTH-15, AUTH-R3, AUTH-R4 */
  async login(input: LoginInput, ip: string, userAgent: string | null) {
    this.attempts.assertAllowed(input.email, ip);

    const user = await this.usersService.findByEmailWithPassword(input.email);
    const valid = await this.passwords.verify(input.password, user?.passwordHash ?? null);
    if (!user || !valid) {
      this.attempts.recordFailure(input.email, ip);
      throw new AppException(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    }
    this.attempts.reset(input.email, ip);

    // Only after the password is right, so a wrong password can't reveal a suspended account.
    if (user.status === 'SUSPENDED') {
      throw new AppException(403, 'ACCOUNT_SUSPENDED', 'This account is suspended');
    }

    if (user.passwordHash && this.passwords.needsRehash(user.passwordHash)) {
      await this.users.update({ id: user.id }, { passwordHash: await this.passwords.hash(input.password) });
    }
    await this.users.update({ id: user.id }, { lastLoginAt: new Date() });

    const tokens = await this.authTokens.issue(user.id, userAgent);
    return { user: toMe(user), tokens, needsPhone: user.phone === null };
  }

  /** AUTH-09: rotation. A suspended member is refused and all their sessions end (AUTH-15). */
  async refresh(rawToken: string, userAgent: string | null): Promise<AuthTokens> {
    const { userId, refreshToken } = await this.refreshTokens.rotate(rawToken, userAgent);

    const user = await this.users.findOneBy({ id: userId });
    if (!user) throw new AppException(401, 'INVALID_TOKEN', 'Invalid or expired token');
    if (user.status === 'SUSPENDED') {
      await this.refreshTokens.revokeAllForUser(userId);
      throw new AppException(403, 'ACCOUNT_SUSPENDED', 'This account is suspended');
    }
    return { ...(await this.authTokens.issueAccess(userId)), refreshToken };
  }

  /** AUTH-10 */
  async logout(userId: string, rawToken: string): Promise<void> {
    await this.refreshTokens.revoke(rawToken, userId);
  }

  /** AUTH-11, AUTH-14: always succeeds from the caller's point of view. */
  async forgotPassword(email: string, ip: string): Promise<void> {
    this.recoveryLimiter.hit(email, ip);

    const user = await this.users.findOneBy({ email });
    if (!user) return; // same answer as when it exists

    const token = await this.dataSource.transaction((manager) =>
      this.emailTokens.issue(manager, user.id, 'RESET_PASSWORD'),
    );
    void this.mail.sendPasswordReset(user, token);
  }

  /** AUTH-12: new password, and every session ends. One transaction. */
  async resetPassword(token: string, password: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const userId = await this.emailTokens.consume(manager, token, 'RESET_PASSWORD');
      const passwordHash = await this.passwords.hash(password); // only after the token proved valid
      await manager.update(User, { id: userId }, { passwordHash });
      await this.refreshTokens.revokeAllForUser(userId, manager);
    });
  }

  /**
   * AUTH-13: signs out every other device. Send the caller's own refresh token as
   * `currentRefreshToken` to keep this device signed in; without it every device,
   * this one included, must sign in again.
   * Other devices' access tokens still work until they expire (15 minutes).
   */
  async changePassword(user: User, input: ChangePasswordInput, ip: string): Promise<void> {
    this.attempts.assertAllowed(user.email, ip);

    const withHash = await this.usersService.findForMe(user.id);
    const valid = await this.passwords.verify(input.currentPassword, withHash?.passwordHash ?? null);
    if (!valid) {
      this.attempts.recordFailure(user.email, ip);
      throw new AppException(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
    }
    this.attempts.reset(user.email, ip);

    const passwordHash = await this.passwords.hash(input.newPassword); // slow: outside the transaction
    await this.dataSource.transaction(async (manager) => {
      await manager.update(User, { id: user.id }, { passwordHash });
      await this.refreshTokens.revokeAllForUser(user.id, manager, input.currentRefreshToken);
    });
  }
}
