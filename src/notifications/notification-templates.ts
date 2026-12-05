import type { Language } from '../mail/mail-templates.js';
import type {
  NotificationData,
  NotificationTarget,
  NotificationType,
} from './notification-types.js';

export function renderNotification(
  type: NotificationType,
  data: NotificationData,
  language: Language,
) {
  const ar = language === 'ar';
  const member = data.otherPartyName ?? (ar ? 'أحد الأعضاء' : 'A member');
  const service = data.serviceTitle ?? (ar ? 'الخدمة' : 'the service');
  const category =
    (ar ? data.categoryNameAr : data.categoryNameEn) ??
    (ar ? 'التصنيف' : 'the category');
  const points = (value?: number) =>
    value === undefined ? '' : ar ? ` (${value} نقطة)` : ` (${value} points)`;
  const result = (
    title: string,
    body: string,
    kind: NotificationTarget['kind'],
    id?: string,
  ) => ({ title, body, target: { kind, id: id ?? null } });
  const booking = (title: string, body: string) =>
    result(title, body, 'BOOKING', data.bookingId);
  const dispute = (title: string, body: string) =>
    result(title, body, 'DISPUTE', data.disputeId);
  const badge = (title: string, body: string) =>
    result(title, body, 'VERIFICATION', data.requestId);

  switch (type) {
    case 'BOOKING_REQUESTED':
      return booking(
        ar ? 'طلب حجز جديد' : 'New booking request',
        ar
          ? `${member} طلب حجز «${service}».`
          : `${member} requested a booking for “${service}”.`,
      );
    case 'BOOKING_ACCEPTED':
      return booking(
        ar ? 'تم قبول الحجز' : 'Booking accepted',
        ar
          ? `${member} قبل حجز «${service}».`
          : `${member} accepted the booking for “${service}”.`,
      );
    case 'BOOKING_DECLINED':
      return booking(
        ar ? 'تم رفض الحجز' : 'Booking declined',
        ar
          ? `رُفض حجز «${service}» وأُعيدت نقاطه${points(data.refundedPoints)}.`
          : `The booking for “${service}” was declined and refunded${points(data.refundedPoints)}.`,
      );
    case 'BOOKING_CANCELLED': {
      const cancelled =
        data.reason === 'SUSPENSION'
          ? ar
            ? 'أُلغي الحجز بسبب تعليق حساب أحد الطرفين.'
            : 'The booking was cancelled after a member was suspended.'
          : ar
            ? `أُلغي حجز «${service}».`
            : `The booking for “${service}” was cancelled.`;
      const refund =
        data.refundedPoints === undefined
          ? ''
          : ar
            ? ` أُعيدت نقاط الحجز${points(data.refundedPoints)}.`
            : ` Your points were refunded${points(data.refundedPoints)}.`;
      return booking(
        ar ? 'تم إلغاء الحجز' : 'Booking cancelled',
        cancelled + refund,
      );
    }
    case 'BOOKING_DELIVERED':
      return booking(
        ar ? 'تم تسليم الخدمة' : 'Service delivered',
        ar
          ? `تم تسليم «${service}». افتح الحجز لمراجعة التسليم.`
          : `“${service}” was delivered. Open your booking to review it.`,
      );
    case 'BOOKING_CHANGES_REQUESTED':
      return booking(
        ar ? 'طلب تعديلات' : 'Changes requested',
        ar
          ? `${member} طلب تعديلات على «${service}».`
          : `${member} requested changes to “${service}”.`,
      );
    case 'BOOKING_COMPLETED':
      return booking(
        ar ? 'اكتمل الحجز' : 'Booking completed',
        data.role === 'RECEIVER'
          ? ar
            ? `اكتمل حجز «${service}». يمكنك تقييم تجربتك الآن.`
            : `“${service}” is complete. You can now leave a review.`
          : ar
            ? `اكتمل حجز «${service}»${points(data.points)}.`
            : `“${service}” is complete${points(data.points)}.`,
      );
    case 'BOOKING_EXPIRED':
      return booking(
        ar ? 'انتهت مهلة الحجز' : 'Booking expired',
        ar
          ? `انتهت مهلة الرد وأُعيدت نقاط الحجز${points(data.refundedPoints)}.`
          : `The response window ended and your points were refunded${points(data.refundedPoints)}.`,
      );
    case 'SESSION_REMINDER':
      return booking(
        ar ? 'تذكير بالجلسة' : 'Session reminder',
        ar
          ? `اقترب موعد جلسة «${service}».`
          : `Your “${service}” session is coming up.`,
      );
    case 'DISPUTE_OPENED':
      return dispute(
        ar ? 'تم فتح نزاع' : 'Dispute opened',
        ar
          ? 'فتح طالب الخدمة نزاعًا. افتحه للاطلاع والرد.'
          : 'The receiver opened a dispute. Open it to view and respond.',
      );
    case 'DISPUTE_QUEUED':
      return dispute(
        ar ? 'نزاع بانتظار المراجعة' : 'Dispute awaiting review',
        ar
          ? 'تم فتح نزاع جديد للمراجعة.'
          : 'A new dispute is available for review.',
      );
    case 'DISPUTE_RESOLVED':
      return dispute(
        ar ? 'تم حل النزاع' : 'Dispute resolved',
        ar
          ? `صدر قرار النزاع${points(data.points)}. افتحه للاطلاع على التفاصيل.`
          : `A decision was made${points(data.points)}. Open the dispute for details.`,
      );
    case 'POINTS_PURCHASED':
      return result(
        ar ? 'تمت إضافة النقاط' : 'Points added',
        ar
          ? `نجحت عملية الشراء وأضيفت النقاط لمحفظتك${points(data.points)}.`
          : `Your purchase added points to your wallet${points(data.points)}.`,
        'WALLET',
      );
    case 'PAYMENT_FAILED':
      return result(
        ar ? 'لم تكتمل عملية الدفع' : 'Payment failed',
        ar
          ? 'افتح عملية الدفع للاطلاع على حالتها.'
          : 'Open the payment to see its status.',
        'PAYMENT',
        data.paymentId,
      );
    case 'FIRST_SERVICE_POINTS':
      return result(
        ar ? 'مكافأة أول خدمة' : 'First service bonus',
        ar
          ? `أضيفت مكافأة أول خدمة إلى محفظتك${points(data.points)}.`
          : `Your first service bonus was added to your wallet${points(data.points)}.`,
        'SERVICES',
        data.serviceId,
      );
    case 'BADGE_APPROVED':
      return badge(
        ar ? 'تم قبول طلب التوثيق' : 'Badge request approved',
        ar
          ? `حصلت على شارة التوثيق${points(data.bonusPoints)}.`
          : `You earned a verified badge${points(data.bonusPoints)}.`,
      );
    case 'BADGE_REJECTED':
      return badge(
        ar ? 'تم رفض طلب التوثيق' : 'Badge request declined',
        ar
          ? 'افتح طلب التوثيق للاطلاع على القرار.'
          : 'Open your badge request to see the decision.',
      );
    case 'BADGE_REMOVED':
      return badge(
        ar ? 'أُزيلت شارة التوثيق' : 'Verified badge removed',
        ar
          ? 'افتح صفحة التوثيق للاطلاع على الحالة.'
          : 'Open verification to see your status.',
      );
    case 'SUGGESTION_ACCEPTED':
      return result(
        ar ? 'تم قبول اقتراح التصنيف' : 'Category suggestion accepted',
        data.decision === 'MERGED'
          ? ar
            ? `دُمج اقتراحك مع «${category}».`
            : `Your suggestion was merged into “${category}”.`
          : ar
            ? `تم اعتماد «${category}».`
            : `“${category}” was approved.`,
        'PROFILE',
      );
  }
}
