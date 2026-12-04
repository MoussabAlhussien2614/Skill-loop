/**
 * The demo data's content: who the members are and what they offer. The
 * seeder (demo-seeder.ts) turns it into accounts, services, bookings and the
 * rest through the app's own services. Mostly Arabic, some English.
 */

/** Every demo account ends with this domain: it can never receive email. */
export const DEMO_EMAIL_DOMAIN = 'demo.skillloop.test';

/**
 * One password for every demo member. Public on purpose (the repository is
 * public): only for the demo server. Never run seed-demo-server where real users are.
 */
export const DEMO_PASSWORD = 'Demo12345';

/** A seeded category (by slug) or a name typed under "Other". */
export type DemoCategory = { slug: string } | { other: string };

export interface DemoMember {
  key: MemberKey;
  fullName: string;
  /** The part before @demo.skillloop.test. */
  email: string;
  phone: string;
  city: string;
  bio: string;
  language: 'ar' | 'en';
  /** false: registered but never confirmed the email (no welcome points, cannot book). */
  emailVerified: boolean;
  links: Array<{ name: string; url: string }>;
  categories: DemoCategory[];
}

export type MemberKey =
  | 'samer'
  | 'lina'
  | 'reem'
  | 'ziad'
  | 'noor'
  | 'omar'
  | 'hala'
  | 'karim'
  | 'yousef'
  | 'dana';

export const MEMBERS: DemoMember[] = [
  {
    key: 'samer',
    fullName: 'سامر الخطيب',
    email: 'samer',
    phone: '+962799000101',
    city: 'عمّان',
    bio: 'مطوّر واجهات أمامية منذ 6 سنوات، أعمل بـ React وNode.js. أحب تعليم البرمجة بخطوات بسيطة.',
    language: 'ar',
    emailVerified: true,
    links: [
      { name: 'GitHub', url: 'https://github.com/demo-samer' },
      { name: 'معرض أعمالي', url: 'https://samer.demo.skillloop.test' },
    ],
    categories: [{ slug: 'programming' }, { slug: 'ai-services' }],
  },
  {
    key: 'lina',
    fullName: 'لينا حدّاد',
    email: 'lina',
    phone: '+962799000102',
    city: 'إربد',
    bio: 'مصممة هويات بصرية وواجهات. أستخدم Figma وIllustrator، وأستمتع بشرح أساسيات التصميم للمبتدئين.',
    language: 'ar',
    emailVerified: true,
    links: [{ name: 'Behance', url: 'https://www.behance.net/demo-lina' }],
    categories: [{ slug: 'design' }],
  },
  {
    key: 'reem',
    fullName: 'ريم العلي',
    email: 'reem',
    phone: '+962799000103',
    city: 'الزرقاء',
    bio: 'مدرّسة لغة إنجليزية ومدرّبة IELTS. أبحث عن من يساعدني في تصميم موقعي الشخصي.',
    language: 'ar',
    emailVerified: true,
    links: [],
    categories: [{ slug: 'languages' }, { slug: 'design' }],
  },
  {
    key: 'ziad',
    fullName: 'زياد المصري',
    email: 'ziad',
    phone: '+962799000104',
    city: 'عمّان',
    bio: 'عازف عود منذ الطفولة، أدرّس المقامات والتقنيات الأساسية للمبتدئين.',
    language: 'ar',
    emailVerified: true,
    links: [{ name: 'YouTube', url: 'https://www.youtube.com/@demo-ziad' }],
    categories: [{ slug: 'music' }, { other: 'قراءة الأبراج' }],
  },
  {
    key: 'noor',
    fullName: 'نور منصور',
    email: 'noor',
    phone: '+962799000105',
    city: 'السلط',
    bio: 'مسوّقة رقمية، أكتب خطط محتوى وأدير حسابات تواصل اجتماعي لمشاريع صغيرة.',
    language: 'ar',
    emailVerified: true,
    links: [{ name: 'Instagram', url: 'https://www.instagram.com/demo.noor' }],
    categories: [{ slug: 'digital-marketing' }, { other: 'Photoshop editing' }],
  },
  {
    key: 'omar',
    fullName: 'Omar Haddad',
    email: 'omar',
    phone: '+962799000106',
    city: 'Amman',
    bio: 'Data engineer who builds small AI tools for businesses. I teach Python to beginners on weekends.',
    language: 'en',
    emailVerified: true,
    links: [{ name: 'LinkedIn', url: 'https://www.linkedin.com/in/demo-omar' }],
    categories: [{ slug: 'ai-services' }, { slug: 'programming' }],
  },
  {
    key: 'hala',
    fullName: 'هالة يوسف',
    email: 'hala',
    phone: '+962799000107',
    city: 'مادبا',
    bio: 'طاهية منزلية متخصصة بالأكلات الأردنية والحلويات، وهاوية خط عربي.',
    language: 'ar',
    emailVerified: true,
    links: [],
    categories: [{ slug: 'cooking' }, { other: 'خط عربي' }],
  },
  {
    key: 'karim',
    fullName: 'كريم عبدالله',
    email: 'karim',
    phone: '+962799000108',
    city: 'العقبة',
    bio: 'طالب جامعي، أتعلّم التسويق والتصوير وأشتري النقاط لحجز الجلسات.',
    language: 'ar',
    emailVerified: true,
    links: [],
    categories: [{ slug: 'design' }, { other: 'تصوير فوتوغرافي' }],
  },
  {
    key: 'yousef',
    fullName: 'يوسف قاسم',
    email: 'yousef',
    phone: '+962799000109',
    city: 'جرش',
    bio: 'أقدّم خدمات زيادة المتابعين.',
    language: 'ar',
    emailVerified: true,
    links: [],
    categories: [{ slug: 'digital-marketing' }],
  },
  {
    key: 'dana',
    fullName: 'دانا سليمان',
    email: 'dana',
    phone: '+962799000110',
    city: 'عمّان',
    bio: 'سجّلت حديثًا ولم أؤكد بريدي بعد.',
    language: 'ar',
    emailVerified: false,
    links: [],
    categories: [],
  },
];

export type ServiceKey =
  | 'samerWebsite'
  | 'samerCodeReview'
  | 'linaLogo'
  | 'linaFigma'
  | 'reemConversation'
  | 'reemIelts'
  | 'ziadOud'
  | 'noorContentPlan'
  | 'noorSocialPosts'
  | 'noorPhotoshop'
  | 'omarGpt'
  | 'omarPython'
  | 'halaMansaf'
  | 'halaSweets'
  | 'halaCalligraphy'
  | 'halaCake'
  | 'yousefFollowers';

interface DemoServiceBase {
  key: ServiceKey;
  owner: MemberKey;
  category: DemoCategory;
  title: string;
  description: string;
}

export type DemoService = DemoServiceBase &
  (
    | {
        type: 'SESSION';
        durationMinutes: 60 | 120;
        level: 'BEGINNER' | 'INTERMEDIATE' | 'EXPERT';
        mode: 'ONLINE' | 'IN_PERSON' | 'BOTH';
      }
    | {
        type: 'DELIVERABLE';
        deliveryDays: number;
        complexity: 'SIMPLE' | 'MEDIUM' | 'COMPLEX';
      }
  );

/**
 * Programming, design and AI each have several ACTIVE services from
 * different providers, so "Find a swap" has results to rank.
 */
export const SERVICES: DemoService[] = [
  {
    key: 'samerWebsite',
    owner: 'samer',
    category: { slug: 'programming' },
    type: 'DELIVERABLE',
    deliveryDays: 5,
    complexity: 'MEDIUM',
    title: 'بناء موقع تعريفي بـ React',
    description:
      'أبني لك موقعًا تعريفيًا من 3 إلى 5 صفحات بـ React، متجاوبًا مع الجوال وجاهزًا للنشر، مع شرح لطريقة تعديل المحتوى.',
  },
  {
    key: 'samerCodeReview',
    owner: 'samer',
    category: { slug: 'programming' },
    type: 'SESSION',
    durationMinutes: 60,
    level: 'INTERMEDIATE',
    mode: 'ONLINE',
    title: 'جلسة مراجعة كود JavaScript',
    description:
      'نراجع معًا مشروعك بـ JavaScript أو TypeScript: تنظيم الملفات، الأخطاء الشائعة، وكيف تكتب كودًا أسهل في الصيانة.',
  },
  {
    key: 'linaLogo',
    owner: 'lina',
    category: { slug: 'design' },
    type: 'DELIVERABLE',
    deliveryDays: 7,
    complexity: 'COMPLEX',
    title: 'تصميم شعار وهوية بصرية',
    description:
      'شعار بثلاث مقترحات أولية، ثم ألوان وخطوط الهوية وملف PDF يشرح استخدامها، مع ملفات المصدر.',
  },
  {
    key: 'linaFigma',
    owner: 'lina',
    category: { slug: 'design' },
    type: 'SESSION',
    durationMinutes: 60,
    level: 'BEGINNER',
    mode: 'ONLINE',
    title: 'جلسة أساسيات Figma',
    description:
      'جلسة عملية للمبتدئين: الإطارات، المكوّنات، التخطيط التلقائي، وتصميم أول شاشة لتطبيق جوال.',
  },
  {
    key: 'reemConversation',
    owner: 'reem',
    category: { slug: 'languages' },
    type: 'SESSION',
    durationMinutes: 60,
    level: 'BEGINNER',
    mode: 'BOTH',
    title: 'محادثة إنجليزية للمبتدئين',
    description:
      'جلسة محادثة بالإنجليزية بمواضيع يومية، مع تصحيح لطيف للنطق والقواعد وقائمة مفردات بعد الجلسة.',
  },
  {
    key: 'reemIelts',
    owner: 'reem',
    category: { slug: 'languages' },
    type: 'SESSION',
    durationMinutes: 120,
    level: 'EXPERT',
    mode: 'ONLINE',
    title: 'IELTS speaking practice',
    description:
      'A full mock IELTS speaking test (parts 1 to 3) with band-score feedback and a plan for what to practise next.',
  },
  {
    key: 'ziadOud',
    owner: 'ziad',
    category: { slug: 'music' },
    type: 'SESSION',
    durationMinutes: 60,
    level: 'BEGINNER',
    mode: 'IN_PERSON',
    title: 'دروس عود للمبتدئين',
    description:
      'تعلّم مسك الريشة، الدوزان، وأول مقام (العجم) مع تمارين بسيطة تتدرّب عليها في البيت.',
  },
  {
    key: 'noorContentPlan',
    owner: 'noor',
    category: { slug: 'digital-marketing' },
    type: 'DELIVERABLE',
    deliveryDays: 4,
    complexity: 'MEDIUM',
    title: 'خطة محتوى إنستغرام لشهر كامل',
    description:
      'خطة 30 يومًا: أفكار المنشورات، النصوص، الوسوم، وأفضل أوقات النشر لمشروعك، في ملف جاهز للتنفيذ.',
  },
  {
    key: 'noorSocialPosts',
    owner: 'noor',
    category: { slug: 'design' },
    type: 'DELIVERABLE',
    deliveryDays: 3,
    complexity: 'SIMPLE',
    title: 'تصميم 6 منشورات سوشال ميديا',
    description:
      'ستة منشورات بمقاس إنستغرام بهوية مشروعك، مع نسخة قصص (Stories) لكل منشور.',
  },
  {
    key: 'noorPhotoshop',
    owner: 'noor',
    category: { other: 'Photoshop editing' },
    type: 'DELIVERABLE',
    deliveryDays: 2,
    complexity: 'SIMPLE',
    title: 'تعديل صور المنتجات بالفوتوشوب',
    description:
      'إزالة الخلفية، تعديل الإضاءة والألوان، وتجهيز حتى 10 صور منتجات للمتجر الإلكتروني.',
  },
  {
    key: 'omarGpt',
    owner: 'omar',
    category: { slug: 'ai-services' },
    type: 'DELIVERABLE',
    deliveryDays: 6,
    complexity: 'COMPLEX',
    title: 'A custom AI assistant for your business',
    description:
      'I build an AI assistant that answers your customers from your own documents, and show you how to update it.',
  },
  {
    key: 'omarPython',
    owner: 'omar',
    category: { slug: 'programming' },
    type: 'SESSION',
    durationMinutes: 60,
    level: 'BEGINNER',
    mode: 'ONLINE',
    title: 'Python for absolute beginners',
    description:
      'Your first hour of Python: variables, lists, loops and a tiny project you can run on your own laptop.',
  },
  {
    key: 'halaMansaf',
    owner: 'hala',
    category: { slug: 'cooking' },
    type: 'SESSION',
    durationMinutes: 120,
    level: 'INTERMEDIATE',
    mode: 'IN_PERSON',
    title: 'طبخ المنسف خطوة بخطوة',
    description:
      'نطبخ المنسف معًا من البداية: تحضير الجميد، طبخ اللحم، وترتيب الطبق بالطريقة التقليدية.',
  },
  {
    key: 'halaSweets',
    owner: 'hala',
    category: { slug: 'cooking' },
    type: 'SESSION',
    durationMinutes: 60,
    level: 'BEGINNER',
    mode: 'IN_PERSON',
    title: 'حلويات رمضانية سهلة',
    description:
      'قطايف ومعمول بخطوات سهلة، مع أسرار العجينة والحشوات. الخدمة متوقفة مؤقتًا حتى شهر رمضان.',
  },
  {
    key: 'halaCalligraphy',
    owner: 'hala',
    category: { other: 'خط عربي' },
    type: 'SESSION',
    durationMinutes: 60,
    level: 'BEGINNER',
    mode: 'ONLINE',
    title: 'أساسيات خط الرقعة',
    description:
      'تعلّم أدوات الخط، مسك القلم، وكتابة الحروف المفردة بخط الرقعة مع كرّاسة تمارين.',
  },
  {
    key: 'halaCake',
    owner: 'hala',
    category: { slug: 'cooking' },
    type: 'SESSION',
    durationMinutes: 60,
    level: 'BEGINNER',
    mode: 'IN_PERSON',
    title: 'تزيين كيك أعياد الميلاد',
    description:
      'خدمة قديمة لم أعد أقدّمها: تزيين الكيك بالكريمة وعجينة السكر للمناسبات.',
  },
  {
    key: 'yousefFollowers',
    owner: 'yousef',
    category: { slug: 'digital-marketing' },
    type: 'DELIVERABLE',
    deliveryDays: 1,
    complexity: 'SIMPLE',
    title: 'زيادة 10 آلاف متابع خلال يوم',
    description:
      'أضيف لحسابك 10 آلاف متابع خلال 24 ساعة بأسعار رمزية، النتائج مضمونة.',
  },
];

/** What the admin decides for each name typed under "Other". */
export const SUGGESTION_DECISIONS = {
  approve: {
    name: 'خط عربي',
    category: {
      nameAr: 'الخط العربي',
      nameEn: 'Arabic Calligraphy',
      slug: 'arabic-calligraphy',
      icon: 'general' as const,
    },
  },
  merge: { name: 'Photoshop editing', intoSlug: 'design' },
  reject: { name: 'قراءة الأبراج' },
  /** Left PENDING for the admin to try live. */
  pending: { name: 'تصوير فوتوغرافي' },
};

/** What each demo account is good for showing (printed at the end of the seed). */
export const ACCOUNT_NOTES: Record<MemberKey, string> = {
  samer:
    'Verified badge; programming provider; completed swap with Lina; Noor opened a dispute he has not answered yet',
  lina: 'Verified badge; design provider; completed swap with Samer; a delivery to Ziad after his change request',
  reem: 'Languages provider and busy receiver: a PENDING request from Karim to answer, an upcoming IELTS session, admin top-ups',
  ziad: 'Badge request PENDING; a PENDING oud request from Reem to answer; won a full refund in a dispute',
  noor: "Badge request REJECTED; a delivery waiting for Hala to confirm; her open dispute against Samer; Karim's 1-star review of her is hidden",
  omar: 'English account; badge REMOVED by the admin; his no-show dispute against Hala has her answer (ready for the admin)',
  hala: 'Cooking provider: one PAUSED and one ARCHIVED service; her "Other" name became the new category Arabic Calligraphy',
  karim:
    'Bought points: payments PAID, FAILED, PENDING and EXPIRED; a request declined by Samer; a PENDING "Other" suggestion (photography)',
  yousef:
    'SUSPENDED: cannot log in; his service was archived by the admin and his pending booking cancelled by the system',
  dana: 'Registered but email NOT verified: no points, cannot book or offer services',
};
