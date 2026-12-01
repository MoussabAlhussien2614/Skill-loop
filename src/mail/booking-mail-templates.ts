/**
 * Booking emails (SRS 13.2). Each has a button to the booking page (NOTIF-02).
 * Names, titles and notes are user text: renderNotice escapes every line.
 */
import { MailDates, UTC_DATES } from './mail-dates.js';
import {
  greet,
  renderNotice,
  type Language,
  type MailContent,
} from './mail-templates.js';

/** What every booking email shows about the booking. */
export interface BookingMailInfo {
  serviceTitle: string;
  pricePoints: number;
}

const button = (lang: Language) =>
  lang === 'ar' ? 'افتح الحجز' : 'Open booking';

/** To the provider: a new request, to answer within the expiry window (BOOK-04). */
export function bookingRequestedContent(
  lang: Language,
  name: string,
  booking: BookingMailInfo,
  receiverName: string,
  answerWithinHours: number,
  url: string,
): MailContent {
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? `طلب حجز جديد: ${booking.serviceTitle}`
        : `New booking request: ${booking.serviceTitle}`,
    greeting: greet(lang, name),
    lines:
      lang === 'ar'
        ? [
            `${receiverName} حجز خدمتك «${booking.serviceTitle}» مقابل ${booking.pricePoints} نقطة.`,
            `اقبل الطلب أو اعتذر عنه خلال ${answerWithinHours} ساعة، وإلا يُلغى تلقائياً.`,
          ]
        : [
            `${receiverName} booked your service "${booking.serviceTitle}" for ${booking.pricePoints} points.`,
            `Accept or decline within ${answerWithinHours} hours, or it is cancelled automatically.`,
          ],
    button: button(lang),
    url,
  });
}

/** To the receiver: accepted, contact on WhatsApp now (BOOK-09). Deliverables show the due date. */
export function bookingAcceptedContent(
  lang: Language,
  name: string,
  booking: BookingMailInfo,
  providerName: string,
  dueAt: Date | null,
  url: string,
  dates: MailDates = UTC_DATES,
): MailContent {
  const lines =
    lang === 'ar'
      ? [
          `${providerName} قبل حجزك «${booking.serviceTitle}».`,
          'يمكنك الآن التواصل معه عبر WhatsApp من صفحة الحجز.',
        ]
      : [
          `${providerName} accepted your booking "${booking.serviceTitle}".`,
          'You can now contact them on WhatsApp from the booking page.',
        ];
  if (dueAt) {
    lines.push(
      lang === 'ar'
        ? `ستستلم العمل بحلول ${dates.dateTime(dueAt)}.`
        : `You will receive it by ${dates.dateTime(dueAt)}.`,
    );
  }
  return renderNotice(lang, {
    subject: lang === 'ar' ? 'تم قبول حجزك' : 'Your booking was accepted',
    greeting: greet(lang, name),
    lines,
    button: button(lang),
    url,
  });
}

/** To the receiver: declined, the points are back (9.3 #3). */
export function bookingDeclinedContent(
  lang: Language,
  name: string,
  booking: BookingMailInfo,
  providerName: string,
  reason: string | null,
  url: string,
): MailContent {
  const lines =
    lang === 'ar'
      ? [
          `اعتذر ${providerName} عن حجزك «${booking.serviceTitle}».`,
          `أعدنا ${booking.pricePoints} نقطة إلى رصيدك المتاح.`,
        ]
      : [
          `${providerName} declined your booking "${booking.serviceTitle}".`,
          `${booking.pricePoints} points are back in your available balance.`,
        ];
  if (reason)
    lines.push(lang === 'ar' ? `السبب: ${reason}` : `Reason: ${reason}`);
  return renderNotice(lang, {
    subject:
      lang === 'ar' ? 'تم الاعتذار عن حجزك' : 'Your booking was declined',
    greeting: greet(lang, name),
    lines,
    button: button(lang),
    url,
  });
}

/**
 * Cancelled (9.3 #4-#7). `by`: the other side's name, or null when the system
 * cancelled it after 48 hours without an answer. `refunded`: the reader is the
 * receiver and got the points back.
 */
export function bookingCancelledContent(
  lang: Language,
  name: string,
  booking: BookingMailInfo,
  by: string | null,
  refunded: boolean,
  reason: string | null,
  url: string,
): MailContent {
  const lines: string[] = [];
  if (by === null) {
    lines.push(
      lang === 'ar'
        ? `أُلغي حجزك «${booking.serviceTitle}» تلقائياً لأن مقدّم الخدمة لم يرد في الوقت المحدد.`
        : `Your booking "${booking.serviceTitle}" was cancelled automatically because the provider did not answer in time.`,
    );
  } else {
    lines.push(
      lang === 'ar'
        ? `ألغى ${by} الحجز «${booking.serviceTitle}».`
        : `${by} cancelled the booking "${booking.serviceTitle}".`,
    );
    if (reason)
      lines.push(lang === 'ar' ? `السبب: ${reason}` : `Reason: ${reason}`);
  }
  if (refunded) {
    lines.push(
      lang === 'ar'
        ? `أعدنا ${booking.pricePoints} نقطة إلى رصيدك المتاح.`
        : `${booking.pricePoints} points are back in your available balance.`,
    );
  }
  return renderNotice(lang, {
    subject: lang === 'ar' ? 'تم إلغاء الحجز' : 'Booking cancelled',
    greeting: greet(lang, name),
    lines,
    button: button(lang),
    url,
  });
}

/**
 * The other side of a PENDING booking cancelled because a member was
 * suspended (SRS 9.5, FLOWS 18). The receiver also hears about the refund.
 */
export function bookingCancelledBySuspensionContent(
  lang: Language,
  name: string,
  booking: BookingMailInfo,
  refunded: boolean,
  url: string,
): MailContent {
  const lines = [
    lang === 'ar'
      ? `أُلغي الحجز «${booking.serviceTitle}» لأن حساب الطرف الآخر أُوقف.`
      : `The booking "${booking.serviceTitle}" was cancelled because the other member's account was suspended.`,
  ];
  if (refunded) {
    lines.push(
      lang === 'ar'
        ? `أعدنا ${booking.pricePoints} نقطة إلى رصيدك المتاح.`
        : `${booking.pricePoints} points are back in your available balance.`,
    );
  }
  return renderNotice(lang, {
    subject: lang === 'ar' ? 'تم إلغاء الحجز' : 'Booking cancelled',
    greeting: greet(lang, name),
    lines,
    button: button(lang),
    url,
  });
}

/** To both sides, before the agreed date (9.9). */
export function sessionReminderContent(
  lang: Language,
  name: string,
  booking: BookingMailInfo,
  otherName: string,
  scheduledAt: Date,
  url: string,
  dates: MailDates = UTC_DATES,
): MailContent {
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? `تذكير: جلسة «${booking.serviceTitle}»`
        : `Reminder: "${booking.serviceTitle}" session`,
    greeting: greet(lang, name),
    lines:
      lang === 'ar'
        ? [
            `جلستك «${booking.serviceTitle}» مع ${otherName} موعدها ${dates.dateTime(scheduledAt)}.`,
            'يمكنك التواصل عبر WhatsApp من صفحة الحجز.',
          ]
        : [
            `Your "${booking.serviceTitle}" session with ${otherName} is on ${dates.dateTime(scheduledAt)}.`,
            'You can contact each other on WhatsApp from the booking page.',
          ],
    button: button(lang),
    url,
  });
}

/** To the receiver: delivered, confirm or report a problem before the auto-complete time (BOOK-12). */
export function bookingDeliveredContent(
  lang: Language,
  name: string,
  booking: BookingMailInfo,
  providerName: string,
  autoCompleteAt: Date,
  url: string,
  dates: MailDates = UTC_DATES,
): MailContent {
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? `تم التسليم: ${booking.serviceTitle}`
        : `Delivered: ${booking.serviceTitle}`,
    greeting: greet(lang, name),
    lines:
      lang === 'ar'
        ? [
            `أشار ${providerName} إلى أن «${booking.serviceTitle}» تم تسليمه.`,
            `أكّد الاستلام أو أبلغ عن مشكلة قبل ${dates.dateTime(autoCompleteAt)}، وإلا يكتمل الحجز تلقائياً وتُحوّل النقاط.`,
          ]
        : [
            `${providerName} marked "${booking.serviceTitle}" as delivered.`,
            `Confirm or report a problem before ${dates.dateTime(autoCompleteAt)}. After that the booking completes automatically and the points are paid.`,
          ],
    button: button(lang),
    url,
  });
}

/** To the provider: the receiver asked for changes (BOOK-13). */
export function bookingChangesRequestedContent(
  lang: Language,
  name: string,
  booking: BookingMailInfo,
  receiverName: string,
  note: string,
  dueAt: Date,
  url: string,
  dates: MailDates = UTC_DATES,
): MailContent {
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? `طلب تعديلات: ${booking.serviceTitle}`
        : `Changes requested: ${booking.serviceTitle}`,
    greeting: greet(lang, name),
    lines:
      lang === 'ar'
        ? [
            `طلب ${receiverName} تعديلات على «${booking.serviceTitle}»:`,
            note,
            `سلّم النسخة الجديدة بحلول ${dates.dateTime(dueAt)}.`,
          ]
        : [
            `${receiverName} asked for changes on "${booking.serviceTitle}":`,
            note,
            `Deliver the new version by ${dates.dateTime(dueAt)}.`,
          ],
    button: button(lang),
    url,
  });
}

/** To both sides: completed, points moved, leave a review (9.3 #9, #10). */
export function bookingCompletedContent(
  lang: Language,
  name: string,
  booking: BookingMailInfo,
  role: 'RECEIVER' | 'PROVIDER',
  url: string,
): MailContent {
  const pointsLine =
    role === 'PROVIDER'
      ? lang === 'ar'
        ? `أضفنا ${booking.pricePoints} نقطة إلى رصيدك المتاح.`
        : `We added ${booking.pricePoints} points to your available balance.`
      : lang === 'ar'
        ? `حوّلنا ${booking.pricePoints} نقطة إلى مقدّم الخدمة.`
        : `${booking.pricePoints} points were paid to the provider.`;
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? `اكتمل الحجز: ${booking.serviceTitle}`
        : `Booking completed: ${booking.serviceTitle}`,
    greeting: greet(lang, name),
    lines:
      lang === 'ar'
        ? [
            `اكتمل الحجز «${booking.serviceTitle}».`,
            pointsLine,
            'شاركنا تقييمك للطرف الآخر.',
          ]
        : [
            `The booking "${booking.serviceTitle}" is completed.`,
            pointsLine,
            'Please leave a review of the other side.',
          ],
    button: button(lang),
    url,
  });
}
