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
