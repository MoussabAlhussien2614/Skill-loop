import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectImageType } from './image-type.js';
import { LocalStorageService } from './local-storage.service.js';

/** Smallest valid-looking headers for each accepted format. */
const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46,
]);
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d,
]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0, 0, 0]),
  Buffer.from('WEBPVP8 '),
]);

const KEY_SECRET = 'k'.repeat(32);

describe('detectImageType (NFR-04)', () => {
  it('recognises JPEG, PNG and WEBP from their bytes', () => {
    expect(detectImageType(JPEG)).toEqual({
      contentType: 'image/jpeg',
      extension: 'jpg',
    });
    expect(detectImageType(PNG)).toEqual({
      contentType: 'image/png',
      extension: 'png',
    });
    expect(detectImageType(WEBP)).toEqual({
      contentType: 'image/webp',
      extension: 'webp',
    });
  });

  it('refuses anything else, whatever its name claims', () => {
    expect(detectImageType(Buffer.from('GIF89a......'))).toBeNull();
    expect(
      detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">')),
    ).toBeNull();
    expect(detectImageType(Buffer.from('%PDF-1.7'))).toBeNull();
    expect(detectImageType(Buffer.alloc(0))).toBeNull();
  });
});

describe('LocalStorageService', () => {
  let root: string;
  let storage: LocalStorageService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'skill-loop-storage-'));
    storage = new LocalStorageService({
      root,
      signingKey: KEY_SECRET,
      apiUrl: 'http://api.test/',
    });
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  const linkParts = (url: string) => {
    const parsed = new URL(url);
    const key = parsed.pathname.replace('/api/v1/files/', '');
    return {
      key,
      expires: parsed.searchParams.get('expires')!,
      signature: parsed.searchParams.get('signature')!,
    };
  };

  it('saves under a random name in the folder, never the client name, and deletes', async () => {
    const key = await storage.save('disputes', {
      buffer: PNG,
      contentType: 'image/png',
    });

    expect(key).toMatch(/^disputes\/[0-9a-f-]{36}\.png$/);
    expect(await readFile(storage.pathOf(key)!)).toEqual(PNG);
    expect(storage.contentTypeOf(key)).toBe('image/png');

    await storage.delete([
      key,
      'disputes/00000000-0000-4000-8000-000000000000.png',
    ]); // a missing key is ignored
    expect(existsSync(storage.pathOf(key)!)).toBe(false);
  });

  it('refuses folders and content types it does not know', async () => {
    await expect(
      storage.save('../escape', { buffer: PNG, contentType: 'image/png' }),
    ).rejects.toThrow('folder');
    await expect(
      storage.save('disputes', { buffer: PNG, contentType: 'image/svg+xml' }),
    ).rejects.toThrow('content type');
  });

  it('signs a link that works for 15 minutes by default', async () => {
    const key = await storage.save('disputes', {
      buffer: JPEG,
      contentType: 'image/jpeg',
    });
    const {
      key: linkKey,
      expires,
      signature,
    } = linkParts(storage.signedUrl(key));

    expect(linkKey).toBe(key);
    expect(storage.checkLink(key, expires, signature)).toBe('ok');
    const ttl = Number(expires) - Date.now() / 1000;
    expect(ttl).toBeGreaterThan(15 * 60 - 5);
    expect(ttl).toBeLessThanOrEqual(15 * 60);
    expect(
      storage.checkLink(
        key,
        expires,
        signature,
        new Date(Number(expires) * 1000 + 1),
      ),
    ).toBe('expired');
  });

  it('refuses a tampered signature, key or expiry (constant-time compare)', async () => {
    const key = await storage.save('disputes', {
      buffer: JPEG,
      contentType: 'image/jpeg',
    });
    const other = await storage.save('disputes', {
      buffer: JPEG,
      contentType: 'image/jpeg',
    });
    const { expires, signature } = linkParts(storage.signedUrl(key));
    const flipped = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);

    expect(storage.checkLink(key, expires, flipped)).toBe('invalid');
    expect(storage.checkLink(key, expires, signature.slice(1))).toBe('invalid'); // other length
    expect(storage.checkLink(other, expires, signature)).toBe('invalid'); // signature is per key
    expect(
      storage.checkLink(key, String(Number(expires) + 3600), signature),
    ).toBe('invalid'); // longer life
    expect(storage.checkLink(key, undefined, signature)).toBe('invalid');
    expect(storage.checkLink(key, expires, undefined)).toBe('invalid');
    expect(storage.checkLink(key, '1e12', signature)).toBe('invalid');
  });

  it('never resolves a key outside the root (path traversal)', () => {
    for (const key of [
      '../package.json',
      'disputes/../../package.json',
      '/etc/passwd',
      'disputes\\..\\..\\package.json',
      'disputes/00000000-0000-4000-8000-000000000000.png/../../x',
      'disputes/not-a-uuid.png',
      'disputes/00000000-0000-4000-8000-000000000000.svg',
    ]) {
      expect(storage.pathOf(key)).toBeNull();
      expect(storage.checkLink(key, '9999999999', 'x')).toBe('invalid');
    }
    expect(() => storage.signedUrl('../package.json')).toThrow(
      'Invalid storage key',
    );
  });

  it('needs a signing key of at least 32 characters', () => {
    expect(
      () =>
        new LocalStorageService({
          root,
          signingKey: 'short',
          apiUrl: 'http://api.test',
        }),
    ).toThrow('32');
  });
});

describe('public folders', () => {
  const service = new LocalStorageService({ root: '/tmp/files', signingKey: 'k'.repeat(32), apiUrl: 'http://api.test/' });
  const avatar = 'avatars/3f6c2a9e-8b1d-4c7a-9e2f-1a2b3c4d5e6f.webp';
  const evidence = 'disputes/3f6c2a9e-8b1d-4c7a-9e2f-1a2b3c4d5e6f.png';

  it('knows which keys are public', () => {
    expect(service.isPublic(avatar)).toBe(true);
    expect(service.isPublic(evidence)).toBe(false);
    expect(service.isPublic('avatars/../secret.png')).toBe(false);
  });

  it('gives a link without a signature for a public key only', () => {
    expect(service.publicUrl(avatar)).toBe(`http://api.test/api/v1/files/${avatar}`);
    expect(() => service.publicUrl(evidence)).toThrow();
  });

  it('reads the key back from a link, whatever its host', () => {
    expect(service.keyFromPublicUrl(`https://old.example.com/api/v1/files/${avatar}`)).toBe(avatar);
    expect(service.keyFromPublicUrl(`https://x.test/api/v1/files/${evidence}`)).toBeNull();
    expect(service.keyFromPublicUrl('https://x.test/anything')).toBeNull();
  });
});