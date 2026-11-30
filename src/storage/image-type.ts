/**
 * The image formats uploads accept (NFR-04: JPG / PNG / WEBP), recognised by
 * their first bytes. The client's Content-Type and file name are never trusted.
 */
export interface ImageType {
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  extension: 'jpg' | 'png' | 'webp';
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The image type of `bytes`, or null when it is not a JPEG, PNG or WEBP. */
export function detectImageType(bytes: Buffer): ImageType | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return { contentType: 'image/jpeg', extension: 'jpg' };
  }
  if (bytes.length >= 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b)) {
    return { contentType: 'image/png', extension: 'png' };
  }
  // "RIFF" <size> "WEBP"
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { contentType: 'image/webp', extension: 'webp' };
  }
  return null;
}

/** The content type a stored key's extension stands for (the extension came from detectImageType). */
export const CONTENT_TYPE_BY_EXTENSION: Record<
  ImageType['extension'],
  ImageType['contentType']
> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};
