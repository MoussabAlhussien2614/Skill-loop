import type { Language } from '../mail/mail-templates.js';

/** Accept-Language -> 'ar' | 'en'. Arabic is the default (ERD). */
export function resolveLanguage(header?: string): Language {
    const first = header?.split(',')[0]?.trim().toLowerCase() ?? '';
    return first.startsWith('en') ? 'en' : 'ar';
}