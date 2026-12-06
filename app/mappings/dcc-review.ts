// Recommendations are scoped to the exact direction, control pair and editions.
export type ReviewPair = {source_framework:string; target_framework:string; source_version:string|null; target_version:string|null; source_code:string; target_code:string};
export type Recommendation = { target:string; dccPage:number; eccPage:number; verdict:'partial'|'reject'; common:string; limit:string; evidence:string };
export const officialDocuments = {
  DCC:'https://cdn.nca.gov.sa/api/files/public/upload/32bf3911-3c6d-4802-af66-773c2174aee5_DCC-.pdf',
  ECC:'https://cdn.nca.gov.sa/api/files/public/upload/e4c81aa9-a609-4823-abab-347283e29731_ECC-2-2024-AR-19092024-.pdf',
};
const comparisons: Record<string, Recommendation> = {
  '1-1-1': {target:'1-8-1',dccPage:11,eccPage:17,verdict:'partial',
    common:'تراجع إدارة الأمن السيبراني تطبيق الضوابط دوريًا. يمكن مشاركة نتائج مراجعتها لضوابط البيانات ضمن التقييم العام.',
    limit:'يحدد DCC مراجعة ضوابط البيانات سنويًا على الأقل لجميع التصنيفات. تغطي مراجعة ECC نطاقًا أوسع من البيانات.',
    evidence:'خطة المراجعة وسجل مؤرخ يبين تصنيفات البيانات والفترات التي شملتها المراجعة.'},
  '1-1-2': {target:'1-8-2',dccPage:11,eccPage:17,verdict:'partial',
    common:'يُستفاد من تقرير المراجعة المستقلة في الجزء الذي اختبر تطبيق ضوابط البيانات.',
    limit:'يشترط DCC طرفًا داخليًا مستقلًا ومراجعة كل سنتين على الأقل للعام والمقيد، وسنويًا للسري والسري للغاية. تحقّق أيضًا من نطاق تدقيق ECC ومعاييره واستقلاله.',
    evidence:'ميثاق المراجعة وخطة التدقيق وتقرير يحدد الجهة المنفذة والعينة والتاريخ.'},
  '1-2-1': {target:'1-9-3',dccPage:11,eccPage:17,verdict:'partial',
    common:'يتقاطع مسح العاملين وتوثيق التزاماتهم عندما يتعامل صاحب الوظيفة الحساسة مع بيانات الجهة.',
    limit:'قارن فئات العاملين ومرحلة العلاقة المهنية. يمتد DCC إلى التعامل مع البيانات أثناء العمل وبعده، ويشمل تعهدًا يخص قنوات التعامل مع البيانات.',
    evidence:'مصفوفة الوظائف وعينة من نتيجة المسح والتعهد الموقّع مع بيان الفئة التي تغطيها.'},
  '1-3-1': {target:'1-10-3',dccPage:12,eccPage:17,verdict:'partial',
    common:'يمكن استخدام محتوى برنامج التوعية المؤسسي في المحاور التي تعالج السلوك المطلوب لحماية البيانات.',
    limit:'طابق محتوى التدريب مع محاور DCC الفرعية، ومنها التعامل أثناء السفر والاجتماعات والطباعة والإتلاف، بحسب التصنيف.',
    evidence:'مصفوفة المحاور والمواد المقدمة وسجلات حضور الفئات المستهدفة.'},
  '2-1-1': {target:'2-2-3',dccPage:13,eccPage:19,verdict:'partial',
    common:'قوائم المخولين بالتعامل مع البيانات تدعم اختبار الحاجة إلى المعرفة والحد الأدنى للصلاحيات.',
    limit:'راجع قيود الإتاحة والاعتماد والاستثناء وحماية قوائم الصلاحيات حسب التصنيف. افحص بقية متطلبات إدارة الهوية في ECC على حدة.',
    evidence:'عينة من قائمة صلاحيات معتمدة ومن قرار منح الوصول أو استثنائه، بعد حجب البيانات الشخصية.'},
  '2-1-3': {target:'2-2-3',dccPage:13,eccPage:19,verdict:'partial',
    common:'الجزء المقابل داخل الضابط المرتبط هو ECC 2-2-3-5، الخاص بالمراجعة الدورية للهويات والصلاحيات.',
    limit:'يضيف DCC مقارنة القوائم المعتمدة بالصلاحيات المستخدمة للتعامل مع البيانات ضمن دورية مرتبطة بالتصنيف. يظل الضابط الأب أوسع.',
    evidence:'مطابقة مؤرخة بين الصلاحيات المعتمدة والفعلية، مع تاريخ المراجعة السابقة وتصنيف البيانات.'},
  '2-2-1': {target:'2-3-3',dccPage:13,eccPage:19,verdict:'partial',
    common:'يمكن إعادة استخدام نتائج تحصين الأنظمة وتحديثها للأصول الموجودة في نطاقي الضابطين.',
    limit:'تحقّق من مدد التحديث ومراجعة التحصين حسب التصنيف، ومن الإعدادات المصنعية وتقييد تصوير الشاشة حيث ينطبق.',
    evidence:'عينة أصول تربط التصنيف بتواريخ التصحيح ومراجعة الإعدادات ونتائج اختبار القيود.'},
  '2-3-1': {target:'2-6-3',dccPage:14,eccPage:21,verdict:'partial',
    common:'سجل إدارة الأجهزة المحمولة يساعد في مراجعة الضوابط المطبقة على أجهزة الجهة والأجهزة الشخصية المشمولة.',
    limit:'يفصّل DCC الإدارة المركزية والحذف عن بُعد حسب فئة الجهاز وتصنيف البيانات. يتضمن ECC متطلبات أخرى لحماية استخدام الأجهزة.',
    evidence:'سجل الأجهزة وسياسات MDM ونتيجة اختبار الحذف عن بُعد مع بيان الأجهزة والتصنيفات المشمولة.'},
  '2-5-1': {target:'2-8-3',dccPage:15,eccPage:21,verdict:'partial',
    common:'تدعم إعدادات التشفير تقييم الحماية المتناسب مع تصنيف البيانات في الجانبين.',
    limit:'يربط DCC المستوى المطلوب بالتصنيف وحالات معالجة البيانات. ويشمل ECC أيضًا اختيار الحلول وإدارة المفاتيح. افحص نطاق كل دليل.',
    evidence:'مصفوفة التصنيف ومستوى التشفير وعينات إعدادات للنقل والتخزين والمعالجة، مع سجل مستقل لإدارة المفاتيح.'},
  '2-6-1-2': {target:'2-6-1',dccPage:15,eccPage:21,verdict:'reject',
    common:'العلاقة المعروضة تجمع إتلاف وسيط تخزين انتهت الحاجة إليه مع اعتماد متطلبات استخدام الأجهزة المحمولة.',
    limit:'موضوع الاختبار مختلف. رقم 2-6-1 داخل فقرة الإتلاف يعود إلى سياق DCC. تطابق الترقيم بين الإطارين لا يثبت تغطية.',
    evidence:'لتقييم DCC افحص محضر الإتلاف ومعرّف الوسيط وطريقة التنفيذ. ولتقييم ECC افحص متطلبات الأجهزة المحمولة المعتمدة.'},
  '2-6-1-4': {target:'2-6-1',dccPage:15,eccPage:21,verdict:'reject',
    common:'يتحقق DCC هنا من تنفيذ عمليات الإتلاف أو الحذف المشار إليها داخل إطار البيانات. ويطلب ECC توثيق واعتماد متطلبات الأجهزة المحمولة.',
    limit:'سجل التحقق من الإتلاف يؤدي غرضًا مختلفًا عن وثيقة اعتماد متطلبات الأجهزة المحمولة. أوصِ برفض هذا الربط المحدد.',
    evidence:'عينة من تحقق الإتلاف أو الحذف مرتبطة بالعملية الأصلية، ووثيقة مستقلة لاعتماد متطلبات الأجهزة المحمولة.'},
};

export function recommendationFor(row: ReviewPair) {
  if (row.source_framework !== 'DCC' || row.target_framework !== 'ECC' || row.source_version !== '1-2022' || row.target_version !== '2-2024') return undefined;
  const recommendation = comparisons[row.source_code];
  return recommendation?.target === row.target_code ? recommendation : undefined;
}
export const verdictLabel = (rec:Recommendation) => rec.verdict === 'partial' ? 'تغطية جزئية' : 'رفض الربط';
export function referenceFor(row:ReviewPair, rec:Recommendation) {
  return `DCC-1:2022 · ${row.source_code} (صفحة PDF ${rec.dccPage}) / ECC-2:2024 · ${row.target_code} (صفحة PDF ${rec.eccPage})`;
}
