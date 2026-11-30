import { Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';

@Injectable()
export class PasswordService {
  constructor(private readonly hasher: PasswordHasher) { }

  hash(password: string): Promise<string> {
    return this.hasher.hash(password);
  }

  verify(password: string, hash: string | null): Promise<boolean> {
    return this.hasher.verify(password, hash ?? undefined); // no hash: the hasher checks a dummy one
  }

  needsRehash(hash: string): boolean {
    return this.hasher.needsRehash(hash);
  }
}