/**
 * "Your category suggestion was approved / merged" (SRS 13.2, CAT-05), to the
 * members whose services moved. User text is escaped by renderNotice.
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
}

export function suggestionDecidedContent(
  lang: Language,
  name: string,
  info: SuggestionDecision,
  url: string,
): MailContent {
  const category = lang === 'ar' ? info.categoryNameAr : info.categoryNameEn;
  const lines =
    info.decision === 'APPROVED'
      ? lang === 'ar'
        ? [
            `وافقنا على اقتراحك "${info.suggestionName}"، وأصبح تصنيفاً جديداً: ${category}.`,
            'نقلنا خدماتك إليه، وأسعارها كما هي.',
          ]
        : [
            `We approved your suggestion "${info.suggestionName}". It is now a new category: ${category}.`,
            'We moved your services into it; their prices stay the same.',
          ]
      : lang === 'ar'
        ? [
            `أضفنا اقتراحك "${info.suggestionName}" إلى التصنيف الموجود: ${category}.`,
            'نقلنا خدماتك إليه، وأسعارها كما هي.',
          ]
        : [
            `We added your suggestion "${info.suggestionName}" to an existing category: ${category}.`,
            'We moved your services into it; their prices stay the same.',
          ];
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? 'تم اعتماد اقتراح التصنيف'
        : 'Your category suggestion was accepted',
    greeting: greet(lang, name),
    lines,
    button: lang === 'ar' ? 'خدماتي' : 'My services',
    url,
  });
}
