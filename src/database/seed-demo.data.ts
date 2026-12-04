/**
 * Demo data for `npm run seed:demo`: Arabic text for an Arabic-speaking app.
 * Plain data only (no database code), so seed-demo.data.spec.ts can check every
 * value against the real request schemas without a database.
 */

/** One password for every demo account (8-64 characters, a letter and a number). */
export const DEMO_PASSWORD = 'Demo12345';

export const DEMO_ADMIN = {
  fullName: 'مدير المنصة',
  email: 'demo.admin@example.com',
} as const;

export interface DemoMember {
  key: string;
  fullName: string;
  email: string;
  /** E.164, unique. */
  phone: string;
  city: string;
  bio: string;
  verified: boolean;
}

export const DEMO_MEMBERS: readonly DemoMember[] = [
  {
    key: 'layla',
    fullName: 'ليلى منصور',
    email: 'demo.layla@example.com',
    phone: '+963900000001',
    city: 'دمشق',
    bio: 'مصممة جرافيك بخبرة ست سنوات في الهوية البصرية وتصميم الشعارات. أحب مساعدة المبتدئين على بناء أول معرض أعمال لهم.',
    verified: true,
  },
  {
    key: 'ahmad',
    fullName: 'أحمد الحلبي',
    email: 'demo.ahmad@example.com',
    phone: '+963900000002',
    city: 'حلب',
    bio: 'مطوّر ويب يعمل بجافاسكربت وريأكت. أقدّم جلسات تعليم برمجة للمبتدئين وأراجع الكود للمشاريع الصغيرة.',
    verified: true,
  },
  {
    key: 'sara',
    fullName: 'سارة شامية',
    email: 'demo.sara@example.com',
    phone: '+963900000003',
    city: 'دمشق',
    bio: 'معلمة لغة إنجليزية حاصلة على شهادة آيلتس. أساعدك على تحسين المحادثة والكتابة بثقة.',
    verified: true,
  },
  {
    key: 'youssef',
    fullName: 'يوسف العمري',
    email: 'demo.youssef@example.com',
    phone: '+963900000004',
    city: 'حماة',
    bio: 'عازف عود ومدرّس موسيقى منذ عشر سنوات. أعلّم المقامات العربية والأداء من الصفر.',
    verified: true,
  },
  {
    key: 'noureddine',
    fullName: 'نور الدين الحموي',
    email: 'demo.noureddine@example.com',
    phone: '+963900000005',
    city: 'حماة',
    bio: 'طاهٍ هاوٍ متخصص في المطبخ العربي. أشارك وصفاتي وأسرار الطهي التقليدي.',
    verified: true,
  },
  {
    key: 'mariam',
    fullName: 'مريم الشامي',
    email: 'demo.mariam@example.com',
    phone: '+963900000006',
    city: 'دمشق',
    bio: 'مختصة تسويق رقمي. أدير حملات إعلانية وأحلل نتائجها لمساعدة المشاريع الصغيرة على النمو.',
    verified: true,
  },
  {
    key: 'khaled',
    fullName: 'خالد السعدي',
    email: 'demo.khaled@example.com',
    phone: '+963900000007',
    city: 'حلب',
    bio: 'مهندس ذكاء اصطناعي. أبني حلولاً بسيطة بالأتمتة ونماذج اللغة للشركات الناشئة.',
    verified: true,
  },
  {
    key: 'hana',
    fullName: 'هناء الخطيب',
    email: 'demo.hana@example.com',
    phone: '+963900000008',
    city: 'دمشق',
    bio: 'معلّقة صوتية بصوت دافئ. أسجّل إعلانات وكتباً صوتية بالعربية الفصحى واللهجة الشامية.',
    verified: true,
  },
  {
    key: 'rana',
    fullName: 'رنا الأيوبي',
    email: 'demo.unverified@example.com',
    phone: '+963900000009',
    city: 'حمص',
    bio: 'عضو جديد في المنصة مهتم باستكشاف الخدمات وتجربة الحساب قبل تأكيد البريد الإلكتروني.',
    verified: false,
  },
];

/** Category slugs from the CategoriesFigma migration. */
export type DemoCategorySlug =
  | 'design'
  | 'programming'
  | 'languages'
  | 'music'
  | 'cooking'
  | 'business'
  | 'digital-marketing'
  | 'voice-over'
  | 'ai-services';

interface DemoServiceBase {
  /** Names a DemoMember.key and is the key other parts of the seed use to find the service. */
  key: string;
  provider: string;
  category: DemoCategorySlug;
  title: string;
  description: string;
  /** Created, then set to PAUSED (so search shows only the others). */
  paused?: boolean;
}

export type DemoService = DemoServiceBase &
  (
    | {
      type: 'SESSION';
      durationMinutes: number;
      level: 'BEGINNER' | 'INTERMEDIATE' | 'EXPERT';
      mode: 'ONLINE' | 'IN_PERSON' | 'BOTH';
    }
    | {
      type: 'DELIVERABLE';
      deliveryDays: number;
      complexity: 'SIMPLE' | 'MEDIUM' | 'COMPLEX';
    }
  );

export const DEMO_SERVICES: readonly DemoService[] = [
  {
    key: 'logo',
    provider: 'layla',
    category: 'design',
    type: 'DELIVERABLE',
    complexity: 'MEDIUM',
    deliveryDays: 3,
    title: 'تصميم شعار وهوية بصرية بسيطة',
    description:
      'أصمم لك شعاراً احترافياً مع لوحة ألوان وخطوط مناسبة لمشروعك. تحصل على ثلاثة مقترحات أولية، ثم أعدّل المقترح الذي تختاره حتى ترضى عنه، وأسلّمك الملفات جاهزة للطباعة والنشر.',
  },
  {
    key: 'figma',
    provider: 'layla',
    category: 'design',
    type: 'SESSION',
    durationMinutes: 60,
    level: 'BEGINNER',
    mode: 'ONLINE',
    title: 'جلسة تعلّم أساسيات التصميم باستخدام فيجما',
    description:
      'نتعلّم معاً واجهة فيجما وأهم الأدوات، ثم نصمم شاشة بسيطة خطوة بخطوة. مناسبة لمن لم يستخدم البرنامج من قبل ويريد البدء بثقة.',
  },
  {
    key: 'codeReview',
    provider: 'ahmad',
    category: 'programming',
    type: 'SESSION',
    durationMinutes: 60,
    level: 'INTERMEDIATE',
    mode: 'ONLINE',
    title: 'جلسة مراجعة كود وتحسين أداء مشروع ويب',
    description:
      'أراجع معك كود مشروعك المكتوب بجافاسكربت أو ريأكت، وأشرح لك الأخطاء الشائعة وطرق تحسين الأداء وتنظيم الملفات، مع توصيات عملية تطبّقها مباشرة.',
  },
  {
    key: 'landing',
    provider: 'ahmad',
    category: 'programming',
    type: 'DELIVERABLE',
    complexity: 'COMPLEX',
    deliveryDays: 7,
    title: 'بناء صفحة هبوط متجاوبة بالكامل',
    description:
      'أبني لك صفحة هبوط سريعة ومتجاوبة مع جميع الشاشات، بتصميم نظيف ودعم للغة العربية والاتجاه من اليمين إلى اليسار، وأسلّمك الكود منظماً وجاهزاً للرفع على الاستضافة.',
  },
  {
    key: 'english',
    provider: 'sara',
    category: 'languages',
    type: 'SESSION',
    durationMinutes: 60,
    level: 'BEGINNER',
    mode: 'BOTH',
    title: 'جلسة محادثة بالإنجليزية لتقوية الطلاقة',
    description:
      'نتحدث معاً عن مواضيع من حياتك اليومية وأصحّح لك النطق والأخطاء الشائعة بلطف، وأعطيك في النهاية قائمة بالمفردات والعبارات لتراجعها بعد الجلسة.',
  },
  {
    key: 'proofread',
    provider: 'sara',
    category: 'languages',
    type: 'DELIVERABLE',
    complexity: 'SIMPLE',
    deliveryDays: 2,
    paused: true,
    title: 'تدقيق وتحرير نصوص إنجليزية قصيرة',
    description:
      'أدقق نصك الإنجليزي لغوياً وأحسّن صياغته ليبدو طبيعياً واحترافياً، مناسب للرسائل الرسمية والسير الذاتية والمنشورات القصيرة حتى خمسمئة كلمة.',
  },
  {
    key: 'oud',
    provider: 'youssef',
    category: 'music',
    type: 'SESSION',
    durationMinutes: 60,
    level: 'BEGINNER',
    mode: 'IN_PERSON',
    title: 'درس عود للمبتدئين: المقامات الأساسية',
    description:
      'نبدأ بطريقة مسك العود والريشة، ثم نتدرب على مقامي الراست والبيات بمقطوعات قصيرة. أحضر عودك معك وسأتولى الباقي في جلسة هادئة وممتعة.',
  },
  {
    key: 'tagine',
    provider: 'noureddine',
    category: 'cooking',
    type: 'SESSION',
    durationMinutes: 60,
    level: 'BEGINNER',
    mode: 'ONLINE',
    title: 'تعلّم طبخ الطاجين المغربي خطوة بخطوة',
    description:
      'نطبخ معاً طاجين الدجاج بالليمون المخلل والزيتون عبر مكالمة فيديو. أرسل لك قائمة المكوّنات قبل الجلسة لتكون مستعداً، وأشرح أسرار التتبيلة وضبط النار.',
  },
  {
    key: 'marketingPlan',
    provider: 'mariam',
    category: 'digital-marketing',
    type: 'DELIVERABLE',
    complexity: 'MEDIUM',
    deliveryDays: 5,
    title: 'خطة محتوى وحملة إعلانية لمدة شهر',
    description:
      'أعدّ لك تقويماً كاملاً للمحتوى على منصات التواصل مع أفكار للمنشورات، وخطة حملة إعلانية بميزانية صغيرة وأهداف واضحة وطريقة لقياس النتائج.',
  },
  {
    key: 'automation',
    provider: 'khaled',
    category: 'ai-services',
    type: 'DELIVERABLE',
    complexity: 'MEDIUM',
    deliveryDays: 4,
    title: 'أتمتة مهمة متكررة باستخدام الذكاء الاصطناعي',
    description:
      'أحوّل مهمة تستهلك وقتك كل أسبوع، مثل فرز الرسائل أو تلخيص المستندات، إلى سير عمل آلي بسيط، وأشرح لك طريقة استخدامه وتعديله بنفسك.',
  },
  {
    key: 'voiceover',
    provider: 'hana',
    category: 'voice-over',
    type: 'DELIVERABLE',
    complexity: 'SIMPLE',
    deliveryDays: 2,
    title: 'تسجيل تعليق صوتي لإعلان حتى دقيقة',
    description:
      'أسجّل نصك الإعلاني بصوت واضح ودافئ بالعربية الفصحى أو اللهجة الشامية، مع تنقية الصوت وتسليمه بصيغة جاهزة للاستخدام في الفيديو أو الإذاعة.',
  },
];

/** A booking note must be 10-500 characters (BOOK-02). */
export const NOTES = {
  pending:
    'مرحباً، أرغب في حجز هذه الجلسة وأتمنى أن يناسبك موعد في عطلة نهاية الأسبوع.',
  accepted:
    'أهلاً، أحتاج هذه الجلسة للتحضير لمقابلة عمل قريبة، وسأكون ممتناً لمرونتك في الموعد.',
  declined: 'أريد شعاراً لمشروع صغير للمأكولات المنزلية، وأفضل الألوان الدافئة.',
  cancelled: 'أرغب في خطة محتوى لمتجري الإلكتروني الجديد خلال الشهر القادم.',
  delivered:
    'أحتاج إلى أتمتة تلخيص رسائل البريد الأسبوعية في ملف واحد مرتب.',
  completedA: 'أحتاج تعليقاً صوتياً لإعلان قصير عن افتتاح مشروعي الجديد.',
  completedB: 'أريد صفحة هبوط لمشروعي الصغير مع نموذج للتواصل.',
  completedC: 'أحتاج شعاراً بسيطاً لقناتي الصوتية مع ألوان هادئة.',
  disputed: 'أحتاج صفحة هبوط لتقديم دوراتي الموسيقية عبر الإنترنت.',
} as const;

export const TEXT = {
  declineReason: 'عذراً، جدولي ممتلئ هذا الأسبوع ولا أستطيع قبول طلب جديد.',
  cancelReason: 'تغيّرت ظروفي ولن أتمكن من المتابعة، أعتذر عن ذلك.',
  deliveryNote: 'تم التسليم، يسعدني تلقي ملاحظاتك وسأعدّل ما تحتاجه.',
  deliveryLink: 'https://example.com/demo/delivery',
  reviews: {
    voiceover: {
      rating: 5,
      comment: 'تسجيل ممتاز وصوت واضح، وسُلّم قبل الموعد. أنصح بالتعامل معها.',
    },
    landing: {
      rating: 4,
      comment: 'عمل جيد ومنظم، وكان التواصل سريعاً. تمنيت لو شمل الصفحة مزيداً من التفاصيل.',
    },
    logo: {
      rating: 5,
      comment: 'شعار جميل يعبّر عن فكرتي تماماً، وتعاملت مع ملاحظاتي بصدر رحب.',
    },
  },
  dispute: {
    reason: 'NOT_AS_DESCRIBED',
    description:
      'العمل المسلَّم لا يطابق الوصف المتفق عليه في الخدمة، وطلبت تعديلات لكن لم تتم الاستجابة لها.',
  },
  topUpNote: 'رصيد تجريبي',
} as const;
