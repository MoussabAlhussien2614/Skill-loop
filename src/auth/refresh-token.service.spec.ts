import type { DataSource, EntityManager, Repository } from 'typeorm';
import { RefreshToken } from './refresh-token.entity.js';
import { RefreshTokenService } from './refresh-token.service.js';
import { hashToken } from './token.util.js';

describe('RefreshTokenService rotation', () => {
  const raw = 'test-refresh-token';
  const current = {
    id: 'current',
    userId: 'member',
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    replacedById: null,
  };
  const lock = { mode: 'pessimistic_write' };

  function setup() {
    const repository = {
      findOne: vi.fn(),
      update: vi.fn().mockResolvedValue({ affected: 1 }),
      insert: vi.fn().mockResolvedValue({ identifiers: [{ id: 'replacement' }] }),
    };
    const outsideRepository = { findOneBy: vi.fn() };
    const manager = { getRepository: vi.fn().mockReturnValue(repository) };
    const commit = vi.fn();
    const dataSource = {
      transaction: async <T>(run: (tx: EntityManager) => Promise<T>) => {
        const result = await run(manager as unknown as EntityManager);
        commit();
        return result;
      },
    };
    const service = new RefreshTokenService(
      outsideRepository as unknown as Repository<RefreshToken>,
      dataSource as unknown as DataSource,
    );
    return { repository, outsideRepository, manager, commit, service };
  }

  it('locks the authoritative row and saves the replacement and revocation together', async () => {
    const { repository, outsideRepository, manager, commit, service } = setup();
    repository.findOne.mockResolvedValueOnce(current);

    await expect(service.rotate(raw, null)).resolves.toMatchObject({ userId: current.userId });

    expect(manager.getRepository).toHaveBeenCalledWith(RefreshToken);
    expect(repository.findOne).toHaveBeenCalledWith({ where: { tokenHash: hashToken(raw) }, lock });
    expect(outsideRepository.findOneBy).not.toHaveBeenCalled();
    expect(repository.update).toHaveBeenCalledWith({ id: current.id }, {
      revokedAt: expect.any(Date),
      replacedById: 'replacement',
    });
    expect(commit).toHaveBeenCalledOnce();
  });

  it('commits revocation of the active replacement before rejecting a spent token', async () => {
    const { repository, commit, service } = setup();
    repository.findOne
      .mockResolvedValueOnce({ ...current, revokedAt: new Date(), replacedById: 'replacement' })
      .mockResolvedValueOnce({ ...current, id: 'replacement' });

    await expect(service.rotate(raw, null)).rejects.toMatchObject({ status: 401 });

    expect(repository.findOne).toHaveBeenLastCalledWith({ where: { id: 'replacement' }, lock });
    expect(repository.update).toHaveBeenCalledWith(
      { id: 'replacement' },
      { revokedAt: expect.any(Date) },
    );
    expect(repository.insert).not.toHaveBeenCalled();
    expect(commit).toHaveBeenCalledOnce();
  });
});
