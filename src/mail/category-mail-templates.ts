/**
 * "Your category suggestion was approved / merged" (SRS 13.2, CAT-05), to the
 * members who suggested it: their services and / or their profile category
 * moved. User text is escaped by renderNotice.
 */
import {
  greet,
  renderNotice,
  type Language,
  type MailContent,
} from './mail-templates.js';

export interface SuggestionDecision {
  decision: 'APPROVED' | 'MERGED';
  /** The name as the members typed it under "Other". */
  suggestionName: string;
  categoryNameAr: string;
  categoryNameEn: string;
  /** What moved for this member: their services, their profile category, or both. */
  moved: 'SERVICES' | 'PROFILE' | 'BOTH';
}

const MOVED_LINE: Record<
  SuggestionDecision['moved'],
  Record<Language, string>
> = {
  SERVICES: {
    ar: 'نقلنا خدماتك إليه، وأسعارها كما هي.',
    en: 'We moved your services into it; their prices stay the same.',
  },
  PROFILE: {
    ar: 'يظهر الآن في ملفك الشخصي بدلاً من "أخرى".',
    en: 'Your profile now shows it instead of "Other".',
  },
  BOTH: {
    ar: 'نقلنا خدماتك إليه وأسعارها كما هي، ويظهر الآن في ملفك الشخصي بدلاً من "أخرى".',
    en: 'We moved your services into it (their prices stay the same), and your profile now shows it instead of "Other".',
  },
};

export function suggestionDecidedContent(
  lang: Language,
  name: string,
  info: SuggestionDecision,
  url: string,
): MailContent {
  const category = lang === 'ar' ? info.categoryNameAr : info.categoryNameEn;
  const first =
    info.decision === 'APPROVED'
      ? lang === 'ar'
        ? `وافقنا على اقتراحك "${info.suggestionName}"، وأصبح تصنيفاً جديداً: ${category}.`
        : `We approved your suggestion "${info.suggestionName}". It is now a new category: ${category}.`
      : lang === 'ar'
        ? `أضفنا اقتراحك "${info.suggestionName}" إلى التصنيف الموجود: ${category}.`
        : `We added your suggestion "${info.suggestionName}" to an existing category: ${category}.`;
  const lines = [first, MOVED_LINE[info.moved][lang]];
  const profileOnly = info.moved === 'PROFILE';
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? 'تم اعتماد اقتراح التصنيف'
        : 'Your category suggestion was accepted',
    greeting: greet(lang, name),
    lines,
    button: profileOnly
      ? lang === 'ar'
        ? 'ملفي الشخصي'
        : 'My profile'
      : lang === 'ar'
        ? 'خدماتي'
        : 'My services',
    url,
  });
}
