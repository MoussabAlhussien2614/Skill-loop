/**
 * Dispute emails (SRS 13.2): "Dispute opened" to the provider and the admins,
 * "Dispute resolved" to both sides. User text is escaped by renderNotice.
 */
import type { BookingMailInfo } from './booking-mail-templates.js';
import {
  greet,
  renderNotice,
  type Language,
  type MailContent,
} from './mail-templates.js';

export type DisputeReasonCode =
  | 'PROVIDER_NO_SHOW'
  | 'NOT_DELIVERED'
  | 'POOR_QUALITY'
  | 'NOT_AS_DESCRIBED'
  | 'OTHER';

const REASONS: Record<DisputeReasonCode, { ar: string; en: string }> = {
  PROVIDER_NO_SHOW: {
    ar: 'مقدّم الخدمة لم يحضر',
    en: 'The provider did not show up',
  },
  NOT_DELIVERED: { ar: 'لم يتم التسليم', en: 'Not delivered' },
  POOR_QUALITY: { ar: 'جودة ضعيفة', en: 'Poor quality' },
  NOT_AS_DESCRIBED: { ar: 'ليست كما وُصفت', en: 'Not as described' },
  OTHER: { ar: 'سبب آخر', en: 'Other' },
};

const button = (lang: Language) =>
  lang === 'ar' ? 'افتح النزاع' : 'Open the dispute';

/** To the provider (DISP-04): a dispute was opened, the points are frozen, answer once. */
export function disputeOpenedContent(
  lang: Language,
  name: string,
  booking: BookingMailInfo,
  receiverName: string,
  reason: DisputeReasonCode,
  url: string,
): MailContent {
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? `نزاع على الحجز: ${booking.serviceTitle}`
        : `Dispute opened: ${booking.serviceTitle}`,
    greeting: greet(lang, name),
    lines:
      lang === 'ar'
        ? [
            `فتح ${receiverName} نزاعاً على الحجز «${booking.serviceTitle}».`,
            `السبب: ${REASONS[reason].ar}`,
            'النقاط مجمّدة حتى يقرر المشرف. يمكنك الرد مرة واحدة بروايتك وصور (حتى 5).',
          ]
        : [
            `${receiverName} opened a dispute on the booking "${booking.serviceTitle}".`,
            `Reason: ${REASONS[reason].en}`,
            'The points are frozen until an admin decides. You can respond once with your side and up to 5 images.',
          ],
    button: button(lang),
    url,
  });
}

/** To each admin: a new dispute in the queue (ADM-04). */
export function disputeQueuedContent(
  lang: Language,
  name: string,
  booking: BookingMailInfo,
  receiverName: string,
  providerName: string,
  reason: DisputeReasonCode,
  url: string,
): MailContent {
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? `نزاع جديد: ${booking.serviceTitle}`
        : `New dispute: ${booking.serviceTitle}`,
    greeting: greet(lang, name),
    lines:
      lang === 'ar'
        ? [
            `نزاع جديد بين ${receiverName} (المستفيد) و${providerName} (مقدّم الخدمة) على «${booking.serviceTitle}» (${booking.pricePoints} نقطة).`,
            `السبب: ${REASONS[reason].ar}`,
          ]
        : [
            `New dispute between ${receiverName} (receiver) and ${providerName} (provider) on "${booking.serviceTitle}" (${booking.pricePoints} points).`,
            `Reason: ${REASONS[reason].en}`,
          ],
    button: button(lang),
    url,
  });
}

/** To each side (DISP-08): the decision, the points this reader gets, and the admin's note. */
export function disputeResolvedContent(
  lang: Language,
  name: string,
  booking: BookingMailInfo,
  role: 'RECEIVER' | 'PROVIDER',
  points: number,
  adminNote: string,
  url: string,
): MailContent {
  const pointsLine =
    role === 'RECEIVER'
      ? lang === 'ar'
        ? points > 0
          ? `أعدنا إليك ${points} نقطة من أصل ${booking.pricePoints}.`
          : 'لم تُرجع إليك أي نقاط.'
        : points > 0
          ? `${points} of ${booking.pricePoints} points were returned to you.`
          : 'No points were returned to you.'
      : lang === 'ar'
        ? points > 0
          ? `أضفنا ${points} نقطة إلى رصيدك.`
          : 'لم تحصل على نقاط من هذا الحجز.'
        : points > 0
          ? `We added ${points} points to your balance.`
          : 'You receive no points for this booking.';
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? `قرار النزاع: ${booking.serviceTitle}`
        : `Dispute decided: ${booking.serviceTitle}`,
    greeting: greet(lang, name),
    lines:
      lang === 'ar'
        ? [
            `قرر المشرف النزاع على «${booking.serviceTitle}».`,
            pointsLine,
            `ملاحظة المشرف: ${adminNote}`,
          ]
        : [
            `An admin decided the dispute on "${booking.serviceTitle}".`,
            pointsLine,
            `Admin note: ${adminNote}`,
          ],
    button: button(lang),
    url,
  });
}
