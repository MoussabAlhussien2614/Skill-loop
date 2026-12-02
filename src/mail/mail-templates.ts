import { MailDates, UTC_DATES } from './mail-dates.js';

export type Language = 'ar' | 'en';

export interface MailContent {
  subject: string;
  html: string;
  text: string;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** User-controlled text (like the name) must never reach the HTML unescaped. */
export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);

interface Copy {
  subject: string;
  greeting: (name: string) => string;
  body: string;
  button: string;
  ignore: string;
}

const COPY = {
  verify: {
    ar: {
      subject: 'فعّل بريدك الإلكتروني',
      greeting: (name) => `أهلاً ${name}`,
      body: 'اضغط على الزر لتفعيل حسابك. الرابط صالح لمدة 24 ساعة.',
      button: 'تفعيل البريد',
      ignore: 'إذا لم تنشئ حساباً في مهارة بمهارة، تجاهل هذه الرسالة.',
    },
    en: {
      subject: 'Verify your email',
      greeting: (name) => `Hi ${name}`,
      body: 'Press the button to activate your account. The link is valid for 24 hours.',
      button: 'Verify email',
      ignore:
        "If you didn't create an account on Mahara bi Mahara, ignore this email.",
    },
  },
  reset: {
    ar: {
      subject: 'إعادة تعيين كلمة المرور',
      greeting: (name) => `أهلاً ${name}`,
      body: 'اضغط على الزر لاختيار كلمة مرور جديدة. الرابط صالح لمدة 60 دقيقة.',
      button: 'تعيين كلمة مرور جديدة',
      ignore: 'إذا لم تطلب ذلك، تجاهل هذه الرسالة وستبقى كلمة مرورك كما هي.',
    },
    en: {
      subject: 'Reset your password',
      greeting: (name) => `Hi ${name}`,
      body: 'Press the button to choose a new password. The link is valid for 60 minutes.',
      button: 'Set a new password',
      ignore:
        "If you didn't ask for this, ignore this email and your password stays the same.",
    },
  },
} satisfies Record<string, Record<Language, Copy>>;

function render(
  lang: Language,
  copy: Copy,
  name: string,
  url: string,
): MailContent {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const greeting = copy.greeting(name);
  return {
    subject: copy.subject,
    text: `${greeting}\n\n${copy.body}\n${url}\n\n${copy.ignore}`,
    html: `<div dir="${dir}" style="font-family:Arial,sans-serif;max-width:480px;margin:auto">
  <h2>${escapeHtml(greeting)}</h2>
  <p>${copy.body}</p>
  <p><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 24px;background:#0f766e;color:#fff;border-radius:8px;text-decoration:none">${copy.button}</a></p>
  <p style="color:#666;font-size:13px">${copy.ignore}</p>
</div>`,
  };
}

export const verifyEmailContent = (
  lang: Language,
  name: string,
  url: string,
): MailContent => render(lang, COPY.verify[lang], name, url);

export const resetPasswordContent = (
  lang: Language,
  name: string,
  url: string,
): MailContent => render(lang, COPY.reset[lang], name, url);

// ---------------------------------------------------------------------------
// Notices: points, verified badge and payments (SRS 13.2, v1.3).
// Their text includes values (points, an admin's reason), so every line is
// escaped for the HTML part.

export interface Notice {
  subject: string;
  greeting: string;
  lines: string[];
  button: string;
  url: string;
}

export function renderNotice(lang: Language, notice: Notice): MailContent {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const paragraphs = notice.lines
    .map((line) => `  <p>${escapeHtml(line)}</p>`)
    .join('\n');
  return {
    subject: notice.subject,
    text: `${notice.greeting}\n\n${notice.lines.join('\n')}\n\n${notice.url}`,
    html: `<div dir="${dir}" style="font-family:Arial,sans-serif;max-width:480px;margin:auto">
  <h2>${escapeHtml(notice.greeting)}</h2>
${paragraphs}
  <p><a href="${escapeHtml(notice.url)}" style="display:inline-block;padding:12px 24px;background:#0f766e;color:#fff;border-radius:8px;text-decoration:none">${escapeHtml(notice.button)}</a></p>
</div>`,
  };
}

export const greet = (lang: Language, name: string) =>
  lang === 'ar' ? `أهلاً ${name}` : `Hi ${name}`;

/** 2000 + "USD" -> "20.00 USD". */
export const money = (cents: number, currency: string) =>
  `${(cents / 100).toFixed(2)} ${currency}`;

/** You received gift points for your first service (SRS 3.8). */
export function firstServicePointsContent(
  lang: Language,
  name: string,
  points: number,
  url: string,
): MailContent {
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? `حصلت على ${points} نقطة هدية`
        : `You received ${points} gift points`,
    greeting: greet(lang, name),
    lines:
      lang === 'ar'
        ? [`شكراً لنشر أول خدمة لك. أضفنا ${points} نقطة هدية إلى محفظتك.`]
        : [
            `Thanks for publishing your first service. We added ${points} gift points to your wallet.`,
          ],
    button: lang === 'ar' ? 'افتح المحفظة' : 'Open wallet',
    url,
  });
}

/** Verified badge approved, with the bonus when it was the first approval (SRS 5.8, VER-09). */
export function badgeApprovedContent(
  lang: Language,
  name: string,
  bonusPoints: number,
  url: string,
): MailContent {
  const lines =
    lang === 'ar'
      ? ['تهانينا! حسابك الآن يحمل شارة التوثيق، وتظهر بجانب اسمك في كل مكان.']
      : [
          'Congratulations! Your account now has the verified badge, shown next to your name everywhere.',
        ];
  if (bonusPoints > 0) {
    lines.push(
      lang === 'ar'
        ? `أضفنا ${bonusPoints} نقطة هدية إلى محفظتك.`
        : `We added ${bonusPoints} gift points to your wallet.`,
    );
  }
  return renderNotice(lang, {
    subject:
      lang === 'ar' ? 'حصلت على شارة التوثيق' : 'You have the verified badge',
    greeting: greet(lang, name),
    lines,
    button: lang === 'ar' ? 'افتح ملفك' : 'Open your profile',
    url,
  });
}

/** Verified badge request rejected, with the reason and when to try again (VER-06, VER-09). */
export function badgeRejectedContent(
  lang: Language,
  name: string,
  reason: string,
  canRequestAt: Date,
  url: string,
  dates: MailDates = UTC_DATES,
): MailContent {
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? 'لم نقبل طلب شارة التوثيق'
        : 'Your verified badge request was not approved',
    greeting: greet(lang, name),
    lines:
      lang === 'ar'
        ? [
            `السبب: ${reason}`,
            `يمكنك إرسال طلب جديد بتاريخ ${dates.date(canRequestAt)}.`,
          ]
        : [
            `Reason: ${reason}`,
            `You can send a new request on ${dates.date(canRequestAt)}.`,
          ],
    button: lang === 'ar' ? 'شارة التوثيق' : 'Verified badge',
    url,
  });
}

/** Verified badge removed by an admin, with the reason; no points are taken back (VER-07, VER-09). */
export function badgeRemovedContent(
  lang: Language,
  name: string,
  reason: string,
  canRequestAt: Date,
  url: string,
  dates: MailDates = UTC_DATES,
): MailContent {
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? 'أزلنا شارة التوثيق من حسابك'
        : 'Your verified badge was removed',
    greeting: greet(lang, name),
    lines:
      lang === 'ar'
        ? [
            `السبب: ${reason}`,
            `يمكنك إرسال طلب جديد بتاريخ ${dates.date(canRequestAt)}.`,
          ]
        : [
            `Reason: ${reason}`,
            `You can send a new request on ${dates.date(canRequestAt)}.`,
          ],
    button: lang === 'ar' ? 'شارة التوثيق' : 'Verified badge',
    url,
  });
}

export interface ReceiptDetails {
  packageName: string;
  points: number;
  priceCents: number;
  currency: string;
  paidAt: Date;
  reference: string | null;
  /** PAYMENT_MODE=simulated: the receipt must say no money was charged. */
  simulated: boolean;
}

/** The line every payment email carries in simulated mode, so it never looks like a real receipt. */
export function simulatedPaymentLine(lang: Language): string {
  return lang === 'ar'
    ? 'هذه عملية دفع تجريبية: لم يُخصم أي مبلغ حقيقي.'
    : 'This was a simulated payment: no real money was charged.';
}

/** Payment receipt: points added (PAY-13). */
export function paymentReceiptContent(
  lang: Language,
  name: string,
  receipt: ReceiptDetails,
  url: string,
  dates: MailDates = UTC_DATES,
): MailContent {
  const amount = money(receipt.priceCents, receipt.currency);
  const reference = receipt.reference ?? '-';
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? `إيصال الدفع: أضفنا ${receipt.points} نقطة`
        : `Payment receipt: ${receipt.points} points added`,
    greeting: greet(lang, name),
    lines:
      lang === 'ar'
        ? [
            `الباقة: ${receipt.packageName}`,
            `النقاط: ${receipt.points}`,
            `المبلغ: ${amount}`,
            `التاريخ: ${dates.date(receipt.paidAt)}`,
            `رقم العملية: ${reference}`,
            'النقاط المشتراة لا تُسترد ولا تُحوَّل إلى مال.',
            ...(receipt.simulated ? [simulatedPaymentLine(lang)] : []),
          ]
        : [
            `Package: ${receipt.packageName}`,
            `Points: ${receipt.points}`,
            `Amount: ${amount}`,
            `Date: ${dates.date(receipt.paidAt)}`,
            `Payment reference: ${reference}`,
            'Bought points cannot be refunded or turned into money.',
            ...(receipt.simulated ? [simulatedPaymentLine(lang)] : []),
          ],
    button: lang === 'ar' ? 'افتح المحفظة' : 'Open wallet',
    url,
  });
}

/** Payment failed (SRS 13.2). */
export function paymentFailedContent(
  lang: Language,
  name: string,
  reason: string,
  url: string,
  simulated = false,
): MailContent {
  return renderNotice(lang, {
    subject:
      lang === 'ar'
        ? 'لم تكتمل عملية الدفع'
        : 'Your payment did not go through',
    greeting: greet(lang, name),
    lines: (lang === 'ar'
      ? ['لم نستلم المبلغ، ولم نضف أي نقاط.', `السبب: ${reason}`]
      : [
          'We did not receive the money and no points were added.',
          `Reason: ${reason}`,
        ]
    ).concat(simulated ? [simulatedPaymentLine(lang)] : []),
    button: lang === 'ar' ? 'حاول مرة أخرى' : 'Try again',
    url,
  });
}
