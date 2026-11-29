import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, QueryFailedError, Repository } from 'typeorm';
import { AppException } from '../common/app.exception.js';
import type { Language } from '../mail/mail-templates.js';
import { MailService } from '../mail/mail.service.js';
import { User } from '../users/user.entity.js';
import { toMe } from '../users/me.mapper.js';
import { UsersService } from '../users/users.service.js';
import { WelcomeService } from '../wallet/welcome.service.js';
import type { RegisterInput } from './auth.schemas.js';
import { AuthTokensService } from './auth-tokens.service.js';
import { EmailTokenService } from './email-token.service.js';
import { PasswordService } from './password.service.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly passwords: PasswordService,
    private readonly emailTokens: EmailTokenService,
    private readonly welcome: WelcomeService,
    private readonly authTokens: AuthTokensService,
    private readonly mail: MailService,
    private readonly usersService: UsersService,
  ) {}

  /** AUTH-01, AUTH-02: create the account, send the verification email, log the member in. */
  async register(input: RegisterInput, language: Language, userAgent: string | null) {
    await this.assertAvailable(input.email, input.phone);
    const passwordHash = await this.passwords.hash(input.password);
    const { userId, verifyToken } = await this.createAccount(input, passwordHash, language);

    const user = await this.usersService.findForMe(userId);
    if (!user) throw new Error('User vanished right after registration');

    void this.mail.sendVerifyEmail(user, verifyToken); // do not await: a mail outage must not fail signup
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

  private async createAccount(input: RegisterInput, passwordHash: string, language: Language) {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const inserted = await manager.insert(User, {
          fullName: input.fullName,
          email: input.email,
          phone: input.phone,
          passwordHash,
          language,
        });
        const userId = inserted.identifiers[0].id as string;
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
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof QueryFailedError && (error.driverError as { code?: string } | undefined)?.code === '23505';
}