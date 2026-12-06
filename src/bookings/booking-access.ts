import type { FindOptionsWhere } from 'typeorm';
import type { Booking } from './booking.entity.js';

export function bookingForParticipant(
  id: string,
  userId: string,
): FindOptionsWhere<Booking>[] {
  return [{ id, receiverId: userId }, { id, providerId: userId }];
}
