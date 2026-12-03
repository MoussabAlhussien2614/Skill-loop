import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { User } from './user.entity.js';

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) { }

  /** passwordHash is hidden by default; it is selected here only so toMe() can compute hasPassword. */
  findForMe(id: string): Promise<User | null> {
    return this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.id = :id', { id })
      .getOne();
  }

  /**
   * +1 completed booking for the provider (SRS 5.5), in the caller's
   * transaction. Called by bookings on completion (confirm or auto-complete).
   */
  async incrementCompletedBookings(manager: EntityManager, userId: string): Promise<void> {
    await manager.increment(User, { id: userId }, 'completedBookingsCount', 1);
  }

  /**
   * The member's rating from their visible reviews (SRS 11, REV-05, REV-06), in
   * the caller's transaction. Called by reviews, which computes the values.
   */
  async updateRating(manager: EntityManager, userId: string, ratingAvg: number, ratingCount: number): Promise<void> {
    await manager.update(User, { id: userId }, { ratingAvg, ratingCount });
  }

  /**
   * Suspends or unsuspends a member (ADM-05), in the caller's transaction.
   * Called by the admin members module, which checks the rules and logs it.
   */
  async setSuspension(
    manager: EntityManager,
    userId: string,
    state: Pick<User, 'status' | 'suspendedReason' | 'suspendedAt'>,
  ): Promise<void> {
    await manager.update(User, { id: userId }, state);
  }

  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
  }
}