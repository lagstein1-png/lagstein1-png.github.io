#!/usr/bin/env node
/* =====================================================================
   record.js — הקלטת המאגרים לקבצי MP3, השכבה המוקלטת של תאוריה מדברת

   **הוראת הבעלים, 21.9.2026:** ״תעתיק את המנוע, כבר שילמנו, ותיישם
   כמנוע שממנו לוקחים בעתיד.״ המנוע שם הוא `tools/tts-build.js` +
   `audio/` + `STATIC` ב-`index.html`; כאן הוא שלושה קבצים:
   הקובץ הזה (ייצור), `/speech/recorded.js` (ניגון), ו-`recorded.js`
   שבתיקייה הזאת (הבדיקה).

   רץ על רנר של GitHub (`record.yml`) עם המפתח שב-Secrets — לא
   בסביבת הפיתוח (הרשת חסומה כאן) ולא בדפדפן (מפתח בדף).

     node .claude/qa/record.js --plan [app...]     כמה מחרוזות, כמה תווים, כיסוי — בלי רשת
     node .claude/qa/record.js --check             המניפסט תואם לקבצים — נכנס ל-all.js (3 = קבצים בריפו אחר, לא נבדק)
     node .claude/qa/record.js --verify <app...>   כל מזהה במניפסט — יש לו קובץ (AUDIO_ROOT_1/2), ולא אבד מזהה מול HEAD — ל-record.yml
     node .claude/qa/record.js --next              מי הכי חסרה — לריצה המתוזמנת
     GEMINI_API_KEY=… node .claude/qa/record.js english [--max 300]   מקליט מה שחסר (gemini)
     TTS_PROVIDER=gcloud TTS_KEY=… TTS_VOICE=he-IL-Chirp3-HD-Kore node .claude/qa/record.js english [--replace]

   **מה מוקלט.** כל מחרוזת `he:"…"` בת שתי מילים ומעלה במאגר של
   האפליקציה — שאלה, תשובות, הסברים, רמזים — אחרי אותו ניקוי
   שהאפליקציה עושה לפני הקראה (`plainOf`: בלי תגיות, רווח אחד).
   המזהה הוא גיבוב של הטקסט המנוקה (`RECORDED.id`, זהה ל-`audioId`
   שבריפו הנפרד); מה שנשלח למנוע הוא הטקסט אחרי `HESPEECH.spoken`,
   בדיוק כמו `forSpeech` שם. עריכת ניסוח = מזהה חדש = הקלטה חדשה,
   ולעולם לא קובץ ישן על טקסט שהשתנה.

   **הקצב נמדד שם ולא שוער:** מודל ה-TTS מוגבל לכ-5 בקשות לדקה
   גם במדרגה בתשלום (הערת `pace` ב-`tts-build.js` שם: 12 שניות,
   עובד אחד, ״התשלום פתח את החסימה, הוא לא הרים את התקרה לדקה״).
   לכן ריצה אחת מקליטה מאות, לא אלפים, וההרצה מתחדשת: קובץ קיים
   אינו מופק שוב אם הוא כבר באיכות היעד. קליפ ישן נשמר עד שתחליף תקין מוכן.

   **המניפסט נגזר מהדיסק בסוף כל ריצה** — קובץ שקיים ואינו במניפסט
   לא ינוגן, ומזהה במניפסט בלי קובץ היה מנגן שקט במקום ליפול לקול
   המכשיר. `--check` נופל על שני הכיוונים.
   ===================================================================== */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
require(path.join(ROOT, 'speech', 'recorded.js'));
require(path.join(ROOT, 'tutor', 'he-speech.js'));
const R = globalThis.RECORDED, H = globalThis.HESPEECH;
const QUALITY = require('./record-quality.js');

/* שני ספקים, כמו ב-tools/tts-build.js שם: gemini (ברירת מחדל, PCM
   דרך ffmpeg) ו-gcloud (Cloud Text-to-Speech, LINEAR16 דרך אותו ffmpeg — ראו synthGcloud).
   הבעלים העלה 23.9.2026 חמש דוגמאות ״לדיבור נכון״: 32 kbps, 24 kHz,
   מונו, בלי ID3 ובלי Info — לא הצינור שלנו (ffmpeg מוסיף את שניהם)
   ולא ההקלטות שבריפו הנפרד; מתאים ל-MP3 שמחזיר Cloud TTS. לכן
   הספק הזה נכנס, ובוחרים אותו ב-TTS_PROVIDER=gcloud עם TTS_KEY. */
/* **Cloud TTS אסור — הכרעת הבעלים 5.10.2026.** הוא הוקם, נבדק
   בריצת אימות קטנה (37310788622, שמונה קליפים ב-geography בקול
   he-IL-Chirp3-HD-Gacrux), והבעלים האזין ופסל: **הקול אינו מובן.**
   שמונת הקליפים נמחקו והמניפסט הוחזר. כל ההקלטות ממשיכות בג׳מיני.

   המסלול עצמו (`synthGcloud`, `GCLOUD`, תמחור `cloud-tts`) נשאר
   בקובץ ואינו נמחק — הוא עבד, והמחיקה הייתה מוחקת גם את הידיעה
   שניסינו ולמה נפסל. אבל הוא **חסום**: בקשה מפורשת ל-gcloud
   נעצרת כאן ולא בבקשה הראשונה, אחרי שכבר שילמנו על הרנר. */
const PROVIDER = (process.env.TTS_PROVIDER || 'gemini').toLowerCase();
if (PROVIDER === 'gcloud' && process.env.TTS_ALLOW_GCLOUD !== 'I-KNOW-THE-OWNER-REJECTED-IT') {
  console.error('Cloud TTS נפסל על ידי הבעלים ב-5.10.2026 — הקול אינו מובן. ' +
                'כל ההקלטות בג׳מיני. (TTS_PROVIDER=gemini)');
  process.exit(1);
}
const KEY   = PROVIDER === 'gcloud'
  ? (process.env.TTS_KEY || '')
  : (process.env.GEMINI_API_KEY || process.env.GEMINI_KEY || '');
const MODEL = PROVIDER === 'gcloud' ? 'cloud-tts' : (process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts');
/* מצב אצווה (--batch): בקשה אחת מקליטה ~40 מחרוזות. המכסה היומית
   במדרגה החינמית היא לבקשה ולמודל (O-71: כ-15 בקשות ליום), ולכן
   אצווה מכפילה את התפוקה פי גודל האצווה, וסבב בין שני מודלי 2.5
   מכפיל אותה שוב. הקול זהה (Kore) כדי שכל הקבצים יישמעו אחיד.
   הבעלים, 2.10.2026: מודל אחד, 2.5 Flash, ותקרה של $25 — Pro ו-3.1 Flash
   עולים פי שניים לאסימון אודיו ולא היו נכנסים בתקרה (`--plan`). */
const MODELS = (process.env.GEMINI_TTS_MODELS || 'gemini-2.5-flash-preview-tts')
  .split(',').map(x => x.trim()).filter(Boolean);
const BATCH = process.argv.includes('--batch') || /^(1|YES|true)$/i.test(process.env.TTS_BATCH || '');
const BATCH_SIZE = (() => { const i = process.argv.indexOf('--batch-size');
  return i >= 0 ? Math.max(2, parseInt(process.argv[i + 1], 10) || 40) : 40; })();
/* תווי קלט מקסימליים לאצווה: משאירים מקום להנחיה מתחת לתקרת
   8,192 אסימוני קלט (בעברית אסימון הוא פחות מ-4 תווים). */
const BATCH_MAX_CHARS = 16000;
/* תקרת שניות אודיו משוערת לאצווה: מתחת לתקרת 16,384 אסימוני פלט
   (25 אסימונים לשנייה = כ-655 שניות). ~11 תווים לשניית דיבור
   בעברית + 2.2 שניות שקט בין פריטים. */
const BATCH_MAX_SEC = 600;
/* הערך ל-gcloud נשאר רשום, אבל הספק חסום (ראו למעלה). Gacrux
   **כן** קיים ב-Chirp3-HD לעברית — השער שב-record.yml אימת זאת
   מול רשימת הקולות של השרת ב-5.10.2026 — אלא שהצליל עצמו נפסל
   בהאזנה. קיים אינו אומר מובן. */
const VOICE = process.env.TTS_VOICE || process.env.GEMINI_TTS_VOICE ||
              (PROVIDER === 'gcloud' ? 'he-IL-Chirp3-HD-Gacrux' : 'Gacrux');   /* Gacrux — הקול של כל המניפסטים ושל לימור (O-83, ארתור; O-242, 26.10.2026). עד כאן Kore, ואפליקציה עם מניפסט ריק הייתה מוקלטת בקול אחר */
const API   = 'https://generativelanguage.googleapis.com/v1beta';
const GCLOUD = 'https://texttospeech.googleapis.com/v1/text:synthesize';
/* מחיר למיליון תווים, כפי שכתוב ב-tools/tts-build.js של הריפו הנפרד
   (gcloud 40, azure 16, elevenlabs 150; gemini ״לא נמדד״). אומדן, לא
   חשבונית — המחיר של היום נמצא בדף התמחור של גוגל. תוקן 3.10.2026:
   הבעלים — הגג הוא 40, לא 30. */
const PRICE_PER_M = { gcloud: 40, gemini: null };

/* --- תקרת הוצאה (2.10.2026) ----------------------------------------
   הבעלים: ״עלות מקסימלית $25 חד פעמי״. עד היום שום דבר בקוד לא
   עצר כסף — רק מכסה (429). עכשיו כל בקשה נבדקת לפני שהיא יוצאת:
   אם האומדן שלה יחצה את התקרה, עוצרים כמו על מכסה, ומה שהוקלט נשמר.
   אחרי התשובה נרשם המחיר לפי usageMetadata (אסימונים אמיתיים).
   ההוצאה מצטברת בין ריצות (record-spend.json ו-record-spend/, ראו למטה).
   המחיר בדולר למיליון אסימונים [קלט טקסט, פלט אודיו] — מ-cloudprice.net
   ומחיפוש, 2.10.2026, **לא מדף התמחור של גוגל ולא מחשבונית**. מודל
   שאינו בטבלה מחויב במחיר היקר שבה. התקרה: TTS_BUDGET_USD
   (ברירת מחדל 100 — הכרעת הבעלים 5.10.2026, ״$100 combined, Gemini + Cloud״;
   האומדן לסיום הכול הוא כ-$43). */
const PRICES = { 'gemini-2.5-pro-preview-tts': [1, 20], 'gemini-2.5-flash-preview-tts': [0.5, 10],
                 'gemini-3.1-flash-tts-preview': [1, 20] };
const BUDGET = Number(process.env.TTS_BUDGET_USD || 100);
/* ריצות במקביל (הבעלים, 3.10.2026: ״רוץ בכמה חזיתות״): קובץ אחד משותף
   היה מתנגש בכל דחיפה. לכן כל ריצה כותבת רק לקובץ משלה,
   record-spend/<GITHUB_RUN_ID>.json, וההוצאה הכוללת היא record-spend.json
   (הבסיס, עד הריצות המקבילות) ועוד כל הקבצים בתיקייה. ריצות שרצות
   באותו זמן לא רואות זו את זו, ולכן התקרה יכולה לעבור בסכום שלהן. */
const SPEND_FILE = path.join(ROOT, '.claude', 'qa', 'record-spend.json');
const SPEND_DIR = path.join(ROOT, '.claude', 'qa', 'record-spend');
const RUN_FILE = path.join(SPEND_DIR, (process.env.GITHUB_RUN_ID || 'local') + '.json');
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const SPEND = readJson(RUN_FILE) || { usd: 0, requests: 0, byModel: {} };
const OTHERS = (() => {
  let usd = (readJson(SPEND_FILE) || {}).usd || 0;
  try { for (const f of fs.readdirSync(SPEND_DIR))
    if (f.endsWith('.json') && path.join(SPEND_DIR, f) !== RUN_FILE) usd += (readJson(path.join(SPEND_DIR, f)) || {}).usd || 0; }
  catch (e) {}
  return usd;
})();
const spent = () => OTHERS + SPEND.usd;
class BudgetError extends Error {}
function costOf(model, inTok, outTok) {
  if (model === 'cloud-tts') return 0;
  const [i, o] = PRICES[model] || [1, 20];
  return (inTok * i + outTok * o) / 1e6;
}
/* אומדן לפני הבקשה: ~11 תווים לשניית דיבור, 2.2 שניות שקט בין
   פריטי אצווה, 25 אסימוני אודיו לשנייה (ההערות על BATCH_MAX_SEC);
   אסימון קלט ≈ 3 תווים, ועוד 200 להנחיה. gcloud — לפי תווים. */
function estimate(model, chars, n) {
  if (model === 'cloud-tts') return chars / 1e6 * PRICE_PER_M.gcloud;
  const sec = chars / 11 + (n > 1 ? 2.2 * n : 0);
  return costOf(model, chars / 3 + 200 * Math.ceil(n / BATCH_SIZE), sec * 25);
}
const guess = (model, texts) => estimate(model, texts.reduce((s, t) => s + t.length, 0), texts.length);
function spendGate(model, texts) {
  const g = guess(model, texts);
  if (spent() + g > BUDGET) throw new BudgetError('תקרת ההוצאה $' + BUDGET + ': הוצאו $' + spent().toFixed(2) +
    ', והבקשה הבאה (' + model + ') עולה כ-$' + g.toFixed(2));
}
function spendAdd(model, texts, usage) {
  const u = usage || {};
  const c = model !== 'cloud-tts' && u.promptTokenCount != null && u.candidatesTokenCount != null
    ? costOf(model, u.promptTokenCount, u.candidatesTokenCount) : guess(model, texts);
  SPEND.usd = Math.round((SPEND.usd + c) * 1e4) / 1e4;
  SPEND.requests = (SPEND.requests || 0) + 1;
  SPEND.byModel = SPEND.byModel || {};
  SPEND.byModel[model] = Math.round(((SPEND.byModel[model] || 0) + c) * 1e4) / 1e4;
  SPEND.budgetUsd = BUDGET;
  fs.mkdirSync(SPEND_DIR, { recursive: true });
  writeRun();
}

/* **למה הסיבה נכתבת לקובץ ולא רק ללוג — 6.10.2026.** שלוש ריצות של
   `geography` נגמרו עם 0–2 קבצים ודיווחו ״success״, והסיבה ישבה בלוג
   של ה-job בלבד — שאינו נגיש מסביבת הפיתוח (`gh api …/logs` מפנה
   ל-blob חיצוני). ולכן אי אפשר היה לדעת אם זו מכסה, תקרת הוצאה,
   ה-timeout או שער האיכות, וההנחה הראשונה (״מכסה יומית״) הייתה
   שגויה. ‏`stopped`, `made` ו-`failed` נכתבים עכשיו ל-
   `record-spend/<run>.json`, שנדחף בכל מקטע — ולכן הריצה הבאה עונה
   על השאלה בעצמה. */
function writeRun() {
  SPEND.stopped = STOPPED || null;
  SPEND.made = RUN_MADE;
  SPEND.failed = RUN_FAILED;
  fs.mkdirSync(SPEND_DIR, { recursive: true });
  fs.writeFileSync(RUN_FILE, JSON.stringify(SPEND, null, 1) + '\n');
}
/* מכסה או תקרה: אין טעם לעבור לאפליקציה הבאה ב---all */
let STOPPED = '';
/* **מצטברים בין מקטעים, כמו `usd` ו-`requests`.** `record.yml` מריץ
   את הקובץ הזה פעם לכל מקטע של 400 מחרוזות, כלומר תהליך node חדש
   בכל פעם — ולכן מונה שמתאפס בתחילת התהליך מתאר את המקטע האחרון
   בלבד. נמדד 6.10.2026: ריצה שהעלתה את `geography` מ-8 ל-407
   קליפים כתבה `made: 0`, מפני שהמקטע האחרון לא הוסיף דבר. */
let RUN_MADE = SPEND.made || 0, RUN_FAILED = SPEND.failed || 0;
/* עצירה בזמן (3.10.2026): ריצה שנחתכה ב-timeout של Actions מאבדת את
   כל הקבצים וגם את רישום ההוצאה, וגוגל גובה בכל זאת (ריצה 27).
   record.yml עוטף כל אפליקציה ב-`timeout -s INT` לפני גבול ה-job;
   SIGINT מסיים את הבקשה שבדרך, כותב מניפסט כרגיל ויוצא — והקבצים נדחפים. */
process.on('SIGINT', () => { if (!STOPPED) { STOPPED = 'time'; console.log('  SIGINT — מסיימים את הבקשה הנוכחית וכותבים מניפסט'); } });
const KBPS  = 64;                 /* אושר דרך Main 30.9: נקי יותר ללומד; ה-6,823 של הריפו הנפרד נשארות 32k */
const LANG  = 'he';
const MIN_BYTES = 512;            /* קובץ קטן מזה הוא תשובה ריקה, לא דיבור */

/* --- המאגרים: מאיפה מגיעות המחרוזות של כל אפליקציה ----------------
   מי שאינו כאן אינו ניתן להקלטה מראש: המתמטיקה מחוללת טקסט
   מפרמטרים, נתיב מקריא טקסט שהלומד הדביק, כותבים ביחד מרכיבה
   טקסט מחלקים, ורקיע ובגרות 806 בונות את הנאמר בזמן ריצה
   (כותרת + טקסט, נוסחה → מילים). הן ממשיכות בקול המכשיר. */
const SOURCES = {
  english: ['english/index.html'],
  history: ['history/index.html'],
  ulpan:   ['ulpan/index.html'],
  lomda:   () => fs.readdirSync(path.join(ROOT, 'lomda', 'data'))
                   .filter(f => f.endsWith('.js')).sort().map(f => 'lomda/data/' + f),
  /* מבדק חוסרים 30.9 סעיף 4 - חמש האפליקציות שחוטמו לשכבה. */
  civics: ['civics/index.html'],
  hebrew: ['hebrew/bank.json'],
  literature: ['literature/index.html'],
  tanakh: ['tanakh/index.html'],
  'hebrew-arab': ['hebrew-arab/index.html'],
  biology: ['biology/index.html'],
  /* רוסית לבגרות (3.10.2026): התוכן ברוסית בלבד ("ru"), ואין בו מחרוזת "he" עם אותיות עבריות מלבד שמות הנושאים. לא מוקלט כלום; ההקראה בקול המכשיר (CL="ru"). */
  russian: ['russian/index.html'],
  islam: ['islam/index.html'],
  /* מדע (3.10.2026): המאגר SCIBANK ב-index.html הוא מערכים ("he":[...]),
     לא מחרוזות, ולכן corpus קורא אותו במסלול נפרד (sciBank). */
  science: ['science/index.html'],
  'science-mid': ['science-mid/index.html'],
  'science-12': ['science-12/js/data.js'],
  /* math-elem (3.10.2026): התוכן הסטטי עטוף ב-L(he,ar,ru,en) — ראה L()
     ב-math-elem/index.html. corpus קורא כל קריאת L בנפרד (mathElemBank).
     בכוונה לא כולל: STR (תוויות ממשק/שבחים) ואת מחרוזות optSay שחלקן
     נבנות בזמן ריצה ממספרים (שברים, זמן, יחידות) — בדיוק הסיבה ששאר
     משפחת math-* אינה ב-SOURCES בכלל. */
  'math-elem': ['math-elem/index.html'],
  /* math-g7 (3.10.2026): אותו מבנה L(he,ar,ru,en) כמו math-elem. */
  'math-g7': ['math-g7/index.html'],
  /* תנ״ך לילדים (3.10.2026): הנתונים ב-js/data.js כשורות מופרדות ב-| (L משפט, Q שאלה, S כותרת, E ישות/תשובה), קוראים אותם במסלול נפרד (tanakhElem). */
  'tanakh-elem': ['tanakh-elem/js/data.js'],
  /* מולדת ואזרחות לילדים (3.10.2026): הנתונים ב-js/data.js כשורות מופרדות ב-| (L משפט, Q שאלה, S כותרת, E ישות/תשובה), קוראים אותם במסלול נפרד (civicsElem). */
  'civics-elem': ['civics-elem/js/data.js'],
  'net-elem': ['net-elem/js/data.js'],
  'culture-elem': ['culture-elem/js/data.js'],
  'history-elem': ['history-elem/js/data.js'],
  /* אנגלית לילדים (3.10.2026): הנתונים ב-js/data.js כשורות מופרדות ב-| (S כותרת, L פתיח, Q הנחיה, T/W/X תרגום). */
  'english-elem': ['english-elem/js/data.js'],
  /* קריאה ושפה (4.10.2026, O-115): משפטים, קטעים, כותרות ושאלות מ-js/data.js,
     והוראות התרגיל (i_*) מ-js/i18n.js. corpus קורא אותם במסלול נפרד (hebrewLit).
     מ-11.12.2026 גם ליבת כיתה א׳: 22 שמות אותיות (LETTER_NAME), 133 מילים
     מנוקדות (WORDS) ו-205 הברות יחידות (WORDS[].s). משפטי CT_* שנבנים
     בזמן ריצה מנושא ופועל עדיין אינם כאן. */
  /* גאוגרפיה ליסודי (5.10.2026): `GEOBANK` בנוי בדיוק כמו `SCIBANK`
     של `science` — שורה היא ["נושא", רמה, {he:[…],ar:[…],…}] — ולכן
     אותו קורא, עם שם המערך כפרמטר. **שיעורי geo1–geo3 אינם כאן**:
     שם `he` הוא אובייקט מפתחות (`he:{g1Title:"…"}`) ואף קורא אינו
     תופס אותו; זה מסלול נוסף שעוד לא נכתב. */
  /* מוט״ל (5.10.2026): 153 פריטים סטטיים, מבנה literature. **לא**
     הקורא הכללי — ראו ההערה מעל motalBank. */
  /* נוף — גיאוגרפיה לבגרות (5.10.2026): 98 פריטים ו-61 מושגים
     סטטיים. **לא** הקורא הכללי — ראו ההערה מעל geoBank. */
  geography: ['geography/index.html'],
  motal: ['motal/index.html'],
  'geography-elem': ['geography-elem/index.html'],
  /* כותבים ביחד (5.10.2026): הקטעים עטופים ב-`F(he,ar,ru,en)` — אותו
     מבנה כמו `L()` ב-math-elem, בשם אחר. נמדד: `F("…",` תופס 130
     מתוך 130 הקריאות, ואין בקובץ אף קריאה משורשרת. */
  kotvim: ['kotvim/index.html'],
  'hebrew-lit': ['hebrew-lit/js/data.js', 'hebrew-lit/js/i18n.js'],
  /* לימור (5.10.2026, הבעלים: ״רוץ״): המשפטים הקבועים של המוח המקומי —
     הבלוק `he` של `R` ב-josh-local.js — ועוד הברכה ושתי הפניות היזומות
     מ-tutor.js, פעם אחת לכל האפליקציות, אל `tutor/audio/`. תשובות השרת
     נכתבות חיות ואין להן הקלטה; ראו recParts ב-tutor/tutor.js. מסלול
     נפרד (tutorBank). */
  tutor: ['tutor/josh-local.js', 'tutor/tutor.js']
};

/* ‏`topic()` + `Q(id,q,opts,ok,hint,ex,fig,wrong)` — חתימה אחת לשבע.
   הרשימה אינה קשיחה: היא נגזרת מן הקוד, כדי שאפליקציה שמן שמונה תיווסף
   מחר לא תישאר מאחור בשקט, כפי שקרה לשש האלה. */
const Q_BANK_EMPTY = [];
const Q_BANK_APPS = new Set(Object.keys(SOURCES).filter(app => {
  const f = path.join(ROOT, app, 'index.html');
  if (!fs.existsSync(f)) return false;
  const html = fs.readFileSync(f, 'utf8');
  return html.includes('function Q(id,q,opts,ok,hint,ex,fig,wrong)') &&
         html.includes('\nvar TOPICS=[];') && html.includes('\nfunction itemId(');
}));

/* בדיוק מה ש-plainOf עושה באפליקציה: תגיות יורדות, ישויות נפתחות,
   רווחים מתכווצים. הטקסט הזה הוא מה שהאפליקציה מוסרת ל-play. */
function plainOf(h) {
  return String(h || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim();
}
/* מחרוזת JS כפי שהיא כתובה בקובץ → הערך שלה */
function unquote(raw) {
  try { return JSON.parse('"' + raw + '"'); } catch (e) { return raw.replace(/\\"/g, '"'); }
}

/* המזהה נחשב על הטקסט שהאפליקציה באמת מוסרת ל-RECORDED.play, ולא על
   השדה הגולמי. ברוב האפליקציות אתרי הקריאה כותבים `speak(saySpell(...))`,
   ולכן saySpell כבר רץ כשהמזהה נחשב — ואילו ב-lomda הוא רץ *אחרי*
   RECORDED.play, בכוונה ומתועד שם. ההבחנה נמדדת מהקוד: אפליקציה שיש בה
   `speak(saySpell(` באתרי הקריאה מקבלת את הפונקציה שלה, והשאר לא.

   אין כאן העתק של saySpell אלא **חילוץ של הפונקציה של האפליקציה עצמה**:
   ל-history יש גרסה משלה (ספרות רומיות), ועותק שנשאר מאחור הוא בדיוק
   מזהה שגוי — קליפ שלא ינוגן לעולם. */
const SPELL_MISS = [];
const SPELL_CACHE = new Map();
function appSaySpell(app) {
  if (SPELL_CACHE.has(app)) return SPELL_CACHE.get(app);
  const idx = path.join(ROOT, app, 'index.html');
  let fn = x => String(x == null ? '' : x);
  if (fs.existsSync(idx)) {
    const html = fs.readFileSync(idx, 'utf8');
    const wraps = (html.match(/speak\(saySpell\(/g) || []).length;
    const k = html.indexOf('\nfunction saySpell(');
    const end = k < 0 ? -1 : html.indexOf('\n}\n', k);
    if (wraps > 0 && k >= 0 && end > k) {
      try { fn = new Function(html.slice(k + 1, end + 3) + '\nreturn saySpell;')(); }
      catch (e) { SPELL_MISS.push(app + ' — saySpell לא נבנה: ' + e.message); }
    } else if (wraps > 0) {
      SPELL_MISS.push(app + ' — ' + wraps + ' אתרי speak(saySpell( ואין הגדרה לחלץ');
    }
  }
  SPELL_CACHE.set(app, fn);
  return fn;
}
/* בדיוק מה ש-speak עושה לפני RECORDED.play: saySpell של האפליקציה,
   ואז <br> לנקודה־רווח (O-145), ואז plainOf. */
function sayText(app, raw) {
  return plainOf(appSaySpell(app)(String(raw == null ? '' : raw))
    .replace(/<br\s*\/?>/gi, '. '));
}

/* science/index.html: const SCIBANK=[["bio",1,{"he":[...],"en":[...]}],...].
   המחרוזות העבריות הן המערכים שבתוך "he". קוראים את המערך בספירת
   סוגריים (מחרוזות מוגנות) ו-JSON.parse, בלי eval. */
function sciBank(text, name) {
  /* 5.10.2026: אותו מבנה בדיוק קיים גם ב-geography-elem בשם `GEOBANK`
     — שורה היא ["נושא", רמה, {he:[…],ar:[…],ru:[…],en:[…]}]. במקום
     קורא שני, שם המערך הוא פרמטר. */
  name = name || 'SCIBANK';
  const decl = 'const ' + name + '=';
  const k = text.indexOf(decl);
  if (k < 0) throw new Error(name + ' לא נמצא');
  const i = k + decl.length;
  let d = 0, q = null, esc = false, j = i;
  for (; j < text.length; j++) {
    const c = text[j];
    if (q) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === q) q = null; continue; }
    if (c === '"') { q = c; continue; }
    if (c === '[') d++;
    if (c === ']') { d--; if (d === 0) { j++; break; } }
  }
  return JSON.parse(text.slice(i, j));
}

/* math-elem/index.html: תוכן סטטי עטוף ב-L("he",...). קוראים כל
   קריאת L בנפרד — בלי eval, רק רג׳קס על הארגומנט הראשון (מחרוזת).
   חייבים פסיק מיד אחרי המרכאות הסוגרות: L("איזה מספר בא אחרי "+n+"?",…)
   הוא שרשור בזמן ריצה, לא מחרוזת סטטית — בלעדי התנאי הזה חולצת כאן
   רק את התחילית הקטועה ("איזה מספר בא אחרי "), מקליטה אותה, ואף
   RECORDED.play בזמן ריצה לא יתאים לה לעולם (ה-id תלוי במספר) —
   הוצאה בלי תועלת. נמצא ותוקן 3.10.2026, לפני ההקלטה הראשונה. */
/* שבע אפליקציות בנות אותו מבנה — ולמה לא הקורא הכללי.

   ‏motal, civics, literature, tanakh, islam, biology ו-hebrew-arab חולקות
   חתימה אחת: `topic(id,trk,n,d,levels)` וכל רמה מערך של
   `Q(id,q,opts,ok,hint,ex,fig,wrong)` (נמדד: `function Q(` זהה בשבע).
   עד 26.10.2026 רק motal קיבלה קורא משלה, והשש האחרות נפלו לקורא הכללי,
   שמקליט את הדבר הלא נכון — ולכן O-241.

   המבנה כאן זהה ל-literature: שלוש קריאות `topic(id,trk,n,d,levels)`,
   וכל רמה מערך של `Q(id,q,opts,ok,hint,ex,fig,wrong)`. הקורא הכללי
   (`he:"…"`) אמנם רץ עליו, אבל הוא מקליט את הדבר הלא נכון: את
   **ההסבר לבדו** (`ex`), שלעולם אינו נאמר לבד, ומחמיץ את ההקראה
   המרכזית של האפליקציה — `say`, שהוא ״השאלה, התשובה הנכונה וההסבר״
   מחוברים (`buildFromItem`, שורה 2191). מזהה ההקלטה הוא גיבוב של
   המחרוזת השלמה, ולכן קליפ של ההסבר לבדו לא יתאים לעולם.

   שלוש הצורות שבאמת מגיעות ל-`speak`, ועוד אחת בדף המושגים:
     1. `gl(it.q)`                      — `askBox`, **בלי** saySpell
     2. `saySpell(gl(it.hint))`         — שורות 4272, 4475
     3. `saySpell(q.say)`               — שורות 2426, 2590
     4. `gl(o)` לכל אפשרות                — כפתור רמקול לכל תשובה, שורה 2408
     5. `term + ". " + def`             — דף המושגים, שורה 2241
   `plainOf` חל אחר כך בתוך `speak`, בדיוק כמו כאן. */
/* geography/index.html — למה לא הקורא הכללי, במספרים.

   הרצתי את שניהם על אותו קובץ. הכללי (`he:"…"`) מחזיר 825 מחרוזות,
   אבל רק 576 מהן נאמרות כלשונן: 249 הן בזבוז גמור — 98 הסברים
   (`ex`) שנאמרים רק בתוך `say`, שמות ותיאורי נושא שאין להם כפתור
   כלל, וכותרות מושגים שנאמרות רק בזוג. ובכיוון השני הוא **מחמיץ
   172 מחרוזות ו-27,193 תווים** — בדיוק את ההסבר המלא ואת המושגים,
   הערך הגבוה ביותר ללומד.

   שש הצורות שמגיעות ל-`speak`:
     1. `gl(it.q)`                                   — askBox, בלי saySpell
     2. `saySpell(gl(it.q))`                         — repeat_question של לימור
     3. `gl(o)` לכל אפשרות                            — כפתור לכל תשובה
     4. `saySpell(gl(it.hint))`                      — הרמז
     5. `saySpell(q + " " + ans + ". " + ex)`        — `say`, אחרי המענה
     6. `gl(c.t) + ". " + gl(c.d)`                   — דף המושגים, כזוג */
function geoBank(text) {
  const vm = require('vm');
  const a = text.indexOf('\ntopic("gvulot"');
  const b = text.indexOf('\nvar CONCEPTS=[', a);
  if (a < 0 || b < 0) throw new Error('geography: בלוק ה-topic לא נמצא');
  /* בין קריאת ה-topic האחרונה ל-CONCEPTS יושבות עוד פונקציות של הדף
     (saySpell ואחרות). חותכים עד סוף קריאת ה-topic האחרונה, בספירת
     סוגריים, ולא עד CONCEPTS. */
  const last = text.lastIndexOf('\ntopic("', b);
  let pd = 0, pq = null, pe = false, end = last;
  for (; end < b; end++) {
    const c = text[end];
    if (pq) { if (pe) pe = false; else if (c === '\\') pe = true; else if (c === pq) pq = null; continue }
    if (c === '"' || c === "'") { pq = c; continue }
    if (c === '(') pd++;
    if (c === ')') { pd--; if (!pd) { end++; break } }
  }
  while (end < b && /[\s;]/.test(text[end])) end++;
  const ctx = { TOPICS: [] };
  vm.createContext(ctx);
  vm.runInContext(
    'function topic(id,trk,n,d,levels){TOPICS.push({id:id,trk:trk,n:n,d:d,L:levels})}' +
    'function Q(id,q,opts,ok,hint,ex,fig){return {id:id,q:q,o:opts,ok:ok,hint:hint,ex:ex,fig:fig||null}}' +
    text.slice(a, end),
    ctx, { timeout: 20000 });

  /* הפונקציה של geography עצמה, מחולצת — לא העתק. */
  const saySpell = appSaySpell('geography');
  const he = o => (o && o.he) || '';

  const out = [];
  for (const tp of ctx.TOPICS)
    for (const lv of (tp.L || []))
      for (const it of (lv || [])) {
        if (!it) continue;
        out.push(he(it.q));
        out.push(saySpell(he(it.q)));
        for (const o of (it.o || [])) out.push(he(o));
        if (it.hint) out.push(saySpell(he(it.hint)));
        out.push(saySpell(he(it.q) + ' ' + he(it.o && it.o[it.ok]) + '. ' + he(it.ex)));
      }

  const i = b + '\nvar CONCEPTS='.length;
  let d = 0, q = null, esc = false, j = i;
  for (; j < text.length; j++) {
    const c = text[j];
    if (q) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === q) q = null; continue }
    if (c === '"') { q = c; continue }
    if (c === '[') d++;
    if (c === ']') { d--; if (!d) { j++; break } }
  }
  /* ב-geography מפתחות ה-CONCEPTS אינם במרכאות (`{trk:"mid",…}`),
     ולכן JSON.parse נופל. מריצים אותם באותו הקשר מבודד. */
  const concepts = vm.runInContext('(' + text.slice(i, j) + ')', ctx, { timeout: 20000 });
  for (const c of concepts) out.push(he(c.t) + '. ' + he(c.d));
  return out;
}

function qBank(app, text) {
  const vm = require('vm');
  const a = text.indexOf('\nvar TOPICS=[];');
  const b = text.indexOf('\nfunction itemId(', a);
  if (a < 0 || b < 0) throw new Error(app + ': בלוק ה-topic לא נמצא');
  const ctx = { TOPICS: [] };
  vm.createContext(ctx);
  vm.runInContext(
    'var TOPICS=[];' +
    'function topic(id,trk,n,d,levels){TOPICS.push({id:id,trk:trk,n:n,d:d,L:levels})}' +
    'function Q(id,q,opts,ok,hint,ex,fig,wrong){' +
    '  return {id:id,q:q,o:opts,ok:ok,hint:hint,ex:ex,fig:fig||null,wrong:wrong||null} }' +
    text.slice(a, b).replace(/^[\s\S]*?var TOPICS=\[\];/, ''),
    ctx, { timeout: 20000 });

  /* הפונקציה של האפליקציה עצמה, מחולצת — לא העתק. מזהה שגוי כאן הוא
     קליפ שלא ינוגן לעולם, וזה בדיוק מה שהעתק שנשאר מאחור מייצר.
     ‏islam ו-hebrew-arab בונות את `say` מ-`leadFor(it)` ולא מ-`gl(it.q)`,
     ו-`leadFor` מחזירה `gl(it.q)` כש-`state.lang==="he"` — נקרא בשתיהן.
     ההקלטה היא עברית בלבד (אין אלא `audio/he/` בכל המאגר), ולכן שבע
     האפליקציות מייצרות כאן בדיוק את אותה מחרוזת. */
  const saySpell = appSaySpell(app);
  const he = o => (o && o.he) || '';

  const out = [];
  for (const tp of ctx.TOPICS)
    for (const lv of (tp.L || []))
      for (const it of (lv || [])) {
        if (!it) continue;
        out.push(he(it.q));
        if (it.hint) out.push(saySpell(he(it.hint)));
        const ans = he(it.o && it.o[it.ok]);
        out.push(saySpell(he(it.q) + ' ' + ans + '. ' + he(it.ex)));
        /* לכל אפשרות כפתור רמקול משלה בתרגול החופשי (שורה 2408):
           `data-say="plainOf(o.h)"`, ו-`o.h` הוא `esc(gl(o))`.
           ה-`plainOf` שכאן מפענח ישויות, ולכן הטקסט הגולמי מספיק. */
        for (const o of (it.o || [])) out.push(he(o));
      }

  /* דף המושגים: `term + ". " + def`, מחרוזת אחת מחוברת. */
  const ck = text.indexOf('\nvar CONCEPTS=[');
  if (ck >= 0) {
    const i = ck + '\nvar CONCEPTS='.length;
    let d = 0, q = null, esc = false, j = i;
    for (; j < text.length; j++) {
      const c = text[j];
      if (q) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === q) q = null; continue }
      if (c === '"') { q = c; continue }
      if (c === '[') d++;
      if (c === ']') { d--; if (!d) { j++; break } }
    }
    /* ‏JS, לא JSON: ל-islam יש פסיק נגרר ב-CONCEPTS (`}},\n]`), ו-JSON.parse
       נופל עליו. נקרא באותו vm כמו ה-topics. */
    const cctx = { V: null };
    vm.createContext(cctx);
    vm.runInContext('V=' + text.slice(i, j), cctx, { timeout: 20000 });
    for (const c of (cctx.V || [])) out.push(he(c.t) + '. ' + he(c.d));
  }
  return out;
}

function mathElemBank(text, fn) {
  /* 5.10.2026: `kotvim` עוטף את הקטעים ב-`F(he,ar,ru,en)` — אותו מבנה
     בדיוק, בשם אחר. שם הפונקציה הוא פרמטר, והפסיק אחרי המרכאות
     הסוגרות נשאר חובה מאותה סיבה (ראו ההערה למעלה). */
  fn = fn || 'L';
  const seen = new Map();
  const re = new RegExp('\\b' + fn + '\\(\\s*"((?:[^"\\\\]|\\\\.)*)"\\s*,', 'g');
  for (const m of text.matchAll(re)) {
    const t = plainOf(unquote(m[1]));
    if (!/[א-ת]/.test(t)) continue;
    if (t.split(' ').length < 2) continue;
    const id = R.id(t);
    if (!seen.has(id)) seen.set(id, t);
  }
  return seen;
}

/* tanakh-elem/js/data.js: RAW הוא טקסט שורות. מוקלט כל הטקסט העברי שהאפליקציה מקריאה:
   כותרת סיפור (S), משפט (L), שאלה (Q), הסבר (Y, O-174) ותשובה (E). שדה 'he' הוא הראשון אחרי הקידומת. */
function tanakhElem(text) {
  const k = text.indexOf('String.raw`');
  if (k < 0) throw new Error('tanakh-elem: RAW לא נמצא');
  const out = [];
  const re = /String\.raw`([^`]*)`/g; let m;
  while ((m = re.exec(text))) for (const line of m[1].split('\n')) {
    if (!line.trim()) continue;
    const kind = line[0], f = line.slice(2).split('|');
    if (kind === 'S') out.push(f[3]);
    else if (kind === 'L') out.push(f[0]);
    else if (kind === 'Q') out.push(f[0]);
    else if (kind === 'Y') out.push(f[0]);
    else if (kind === 'E') out.push(f[2]);
  }
  return out;
}

/* hebrew-lit: בדיוק מה ש-mk().spoken עושה ב-js/speech.js — מפרקים לפי
   רווחים, מוחקים קווים תחתונים (המקום הריק ב-CLOZE), ומשאירים רק אסימון
   שיש בו אות או ספרה. זה הטקסט שמגיע ל-RECORDED.play. */
function hebrewLitSpoken(t) {
  return String(t).split(/\s+/).filter(Boolean).map(w => w.replace(/_+/g, ''))
    .filter(w => /[\u0590-\u05FFa-zA-Z\u0400-\u04FF\u0600-\u06FF0-9]/.test(w)).join(' ');
}
/* hebrew-lit/js/data.js: שדות w (משפט ב-CLOZE וב-SENT_QA), q (שאלה), title,
   text ו-nk (קטע, עם ניקוד ובלעדיו). מחרוזת בת מילה אחת נופלת במסנן של
   המסלול הזה. ליבת כיתה א׳ — מילה, הברה ושם אות — נכנסת ב-hebrewLitCore.
   hebrew-lit/js/i18n.js: S("i_…", he, …) — ההוראה שנקראת לפני כל תרגיל. */
function hebrewLit(dataText, i18nText) {
  const out = [];
  for (const m of dataText.matchAll(/(?:[{,]\s*)"?(w|q|title|text|nk)"?\s*:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g)) {
    const raw = m[2].slice(1, -1);
    const val = m[2][0] === '"' ? unquote(raw) : raw.replace(/\\'/g, "'");
    out.push(m[1] === 'title' ? val : hebrewLitSpoken(val));
  }
  for (const m of i18nText.matchAll(/\bS\(\s*"(i_[^"]*)"\s*,\s*"((?:[^"\\]|\\.)*)"/g))
    out.push(hebrewLitSpoken(unquote(m[2])));
  return out;
}

/* ליבת כיתה א׳, מתוך הרצת data.js — לא מתוך regex.
   אות: השם המנוקד (LETTER_NAME), אותו טקסט ש-letterSay מוסר ל-RECORDED.play.
   מילה: WORDS[].w. הברה: כל איבר ב-WORDS[].s. כפילות (הברה שהיא גם מילה,
   או שם אות שהוא גם מילה, כמו כַּף וקוֹף) נשארת קליפ אחד. */
function hebrewLitCore(dataText) {
  const ctx = {};
  vm.runInNewContext(dataText, ctx, { timeout: 5000 });
  const out = [];
  const names = ctx.LETTER_NAME || {};
  for (const l of ctx.LETTERS || []) out.push({ kind: 'letter', letter: l, text: names[l] || '' });
  for (const w of ctx.WORDS || []) {
    if (w && w.w) out.push({ kind: 'word', text: String(w.w) });
    if (w && Array.isArray(w.s)) for (const s of w.s) if (s) out.push({ kind: 'syl', text: String(s) });
  }
  return out;
}

/* האות על המסך נשארת התו. מה ש-GEN.first שם ב-say, ומה שחשיפת התשובה
   משמיעה כשיש say, הוא LETTER_NAME. בלי זה הקליפ נשמר על השם והנגן
   מחפש את האות הבודדת. */
function hebrewLitLetterSayGap() {
  const dataP = path.join(ROOT, 'hebrew-lit', 'js', 'data.js');
  const engP = path.join(ROOT, 'hebrew-lit', 'js', 'engine.js');
  const appP = path.join(ROOT, 'hebrew-lit', 'js', 'app.js');
  if (!fs.existsSync(dataP) || !fs.existsSync(engP) || !fs.existsSync(appP)) return ['חסר קובץ'];
  const ctx = { Math, console };
  vm.createContext(ctx);
  try {
    vm.runInContext(fs.readFileSync(dataP, 'utf8') + '\n' + fs.readFileSync(engP, 'utf8'), ctx, { timeout: 5000 });
  } catch (e) { return ['המנוע לא עלה: ' + e.message]; }
  const bad = [];
  if (typeof ctx.letterSay !== 'function' || !ctx.LETTER_NAME) return ['אין letterSay'];
  for (const l of ctx.LETTERS || []) {
    if (ctx.letterSay(l) !== ctx.LETTER_NAME[l] || !ctx.LETTER_NAME[l]) bad.push(l);
  }
  let q;
  try { q = ctx.GEN.first(); } catch (e) { return ['GEN.first: ' + e.message]; }
  for (const o of q.opts || []) {
    if ((ctx.LETTERS || []).indexOf(o.t) >= 0 && o.say !== ctx.LETTER_NAME[o.t]) bad.push(o.t);
  }
  if ((ctx.LETTERS || []).indexOf(q.reveal) < 0) bad.push('reveal');
  const app = fs.readFileSync(appP, 'utf8');
  if (!/q\.opts\[q\.ans\]&&q\.opts\[q\.ans\]\.say/.test(app)) bad.push('app-reveal');
  if (ctx.letterSay('ב') !== 'בֵּית') bad.push('bet');
  return bad;
}

/* מדפיס את כיסוי הליבה. מחזיר 1 כשחסר פריט או שהאות אינה נאמרת בשמה. */
function hebrewLitCoreReport(corpusMap) {
  const dataP = path.join(ROOT, 'hebrew-lit', 'js', 'data.js');
  if (!fs.existsSync(dataP) || !corpusMap) return 0;
  const core = hebrewLitCore(fs.readFileSync(dataP, 'utf8'));
  const have = new Set(corpusMap.values());
  const uniq = { letter: new Set(), word: new Set(), syl: new Set() };
  const miss = { letter: 0, word: 0, syl: 0 };
  for (const item of core) {
    const text = plainOf(item.text);
    if (uniq[item.kind].has(text)) continue;
    uniq[item.kind].add(text);
    if (!text || !have.has(text)) miss[item.kind]++;
  }
  const nMiss = miss.letter + miss.word + miss.syl;
  if (nMiss) {
    console.log('✗ hebrew-lit חסרות במאגר ההקלטה: אותיות ' + (uniq.letter.size - miss.letter) + '/' + uniq.letter.size +
      ', מילים ' + (uniq.word.size - miss.word) + '/' + uniq.word.size +
      ', הברות ' + (uniq.syl.size - miss.syl) + '/' + uniq.syl.size);
    return 1;
  }
  const texts = new Set([...uniq.letter, ...uniq.word, ...uniq.syl]);
  const disk = onDisk('hebrew-lit');
  const attempts = QUALITY.loadAttempts(dirOf('hebrew-lit'));
  let queued = 0, on = 0, tired = 0;
  for (const text of texts) {
    const id = R.id(text);
    if (disk.has(id)) on++;
    else if (QUALITY.exhausted(attempts, id)) tired++;
    else queued++;
  }
  let kept = 0;
  for (const id of disk) if (corpusMap.has(id)) kept++;
  console.log('✓ hebrew-lit ליבה במאגר: ' + uniq.letter.size + ' אותיות, ' + uniq.word.size + ' מילים, ' +
    uniq.syl.size + ' הברות · ' + texts.size + ' מחרוזות · בתור ' + queued + ' · כבר על הדיסק ' + on +
    (tired ? ' · מוצו ' + tired : ''));
  console.log('  קליפים קיימים שנשארים: ' + kept + ' מתוך ' + disk.size + ' על הדיסק (הטקסט שלהם עדיין במאגר)');
  const sayBad = hebrewLitLetterSayGap();
  if (sayBad.length) {
    console.log('✗ hebrew-lit האות אינה נאמרת בשם המנוקד — ' + sayBad.slice(0, 8).join(', '));
    return 1;
  }
  console.log('✓ hebrew-lit אות נאמרת בשמה המנוקד, ו-RECORDED.play מקבל את הטקסט שהמאגר מקליט');
  return 0;
}

/* civics-elem/js/data.js: RAW הוא טקסט שורות. מוקלט כל הטקסט העברי שהאפליקציה מקריאה:
   כותרת נושא (S), משפט (L), שאלה (Q), הסבר (Y, O-174) ותשובה (E). שדה 'he' הוא הראשון אחרי הקידומת.
   אותו מסלול משמש את net-elem, culture-elem ו-history-elem. ב-science-12 ההסבר הוא
   `"why":{"he":…}`, והוא נאסף בלולאת `"he":` הכללית שב-corpus — בלי מסלול משלו. */
function civicsElem(text) {
  const k = text.indexOf('String.raw`');
  if (k < 0) throw new Error('civics-elem: RAW לא נמצא');
  const out = [];
  const re = /String\.raw`([^`]*)`/g; let m;
  while ((m = re.exec(text))) for (const line of m[1].split('\n')) {
    if (!line.trim()) continue;
    const kind = line[0], f = line.slice(2).split('|');
    if (kind === 'S') out.push(f[3]);
    else if (kind === 'L') out.push(f[0]);
    else if (kind === 'Q') out.push(f[0]);
    else if (kind === 'Y') out.push(f[0]);
    else if (kind === 'E') out.push(f[2]);
  }
  return out;
}

/* english-elem/js/data.js: RAW הוא טקסט שורות. מוקלט הטקסט העברי שהאפליקציה מקריאה:
   כותרת (S), פתיח (L), הנחיית שאלה (Q) ותרגום כרטיס (T, W, X). */
function englishElem(text) {
  const k = text.indexOf('String.raw`');
  if (k < 0) throw new Error('english-elem: RAW לא נמצא');
  const out = [];
  const re = /String\.raw`([^`]*)`/g; let m;
  while ((m = re.exec(text))) for (const line of m[1].split('\n')) {
    if (!line.trim()) continue;
    const kind = line[0], f = line.slice(2).split('|');
    if (kind === 'S') out.push(f[3]);
    else if (kind === 'L') out.push(f[0]);
    else if (kind === 'Q') out.push(f[1]);
    else if (kind === 'T') out.push(f[3]);
    else if (kind === 'W') out.push(f[2]);
    else if (kind === 'X') out.push(f[1]);
  }
  return out;
}

/* לימור: הבלוק העברי של `var R = {` ב-josh-local.js, מ-`he: {` ועד
   `ar: {`, ומ-tutor.js הברכה (`greet`, `greetFloat`) והפניות היזומות
   (`nudge`) מהמילון העברי — רק מה שנכנס לבועה ונאמר. כל מחרוזת
   מפורקת בשורה חדשה, כמו recParts שם: reply מחבר פסקאות ב-\n\n,
   והברכה מצרפת את greetFloat ב-\n. [[act:…|מילה]] נאמר ״מילה״ (actStrip). */
function tutorBank(local, ui) {
  const out = [];
  const a = local.indexOf('var R = {'), he = local.indexOf('he: {', a), ar = local.indexOf('\nar: {', he);
  if (a >= 0 && he >= 0 && ar >= 0)
    for (const m of local.slice(he, ar).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/"((?:[^"\\]|\\.)*)"/g))
      out.push(unquote(m[1]));
  const h = ui.indexOf('he:{ btn:'), end = ui.indexOf('\nar:{', h);
  if (h >= 0 && end > h) {
    const blk = ui.slice(h, end);
    for (const k of ['greet', 'greetFloat', 'stuck', 'frustrated']) {
      const m = blk.match(new RegExp('\\b' + k + ':"((?:[^"\\\\]|\\\\.)*)"'));
      if (m) out.push(unquote(m[1]));
    }
  }
  return out.map(x => x.replace(/\[\[act:[a-z_]+(?::[^|\]]+)?\|([^\]]+)\]\]/g, '$1'))
            .flatMap(x => x.split(/\n+/)).map(x => x.trim()).filter(Boolean);
}

/* משפטי המשוב של משפחת elem (O-241, 26.10.2026). ״יפה מאוד!״, ״כמעט.
   ננסה שוב, בלי למהר.״ ו״נסתכל יחד. התשובה היא:״ נאמרים דרך speakSeq
   כמקטע נפרד, ו-RECORDED.play מקבל אותם כמו שהם (t(key)) — אבל הם
   ב-js/i18n.js ולא ב-js/data.js, ולכן אף קורא לא אסף אותם, והלומד שמע
   את התוכן בקול המוקלט ואת המשוב בקול המכשיר. הערך הסופי נלקח מהרצת
   הקובץ ב-vm, כי S() מאוחר דורס מוקדם (science-12 מגדירה את good1–4
   פעמיים). מילה בודדת כאן מותרת: זה משוב, לא מילה שהילד מפענח. */
const ELEM_FB_APPS = new Set(['civics-elem', 'culture-elem', 'history-elem', 'tanakh-elem',
                              'science-12', 'english-elem', 'hebrew-lit']);
const ELEM_FB_KEYS = ['good1', 'good2', 'good3', 'good4', 'streak', 'try1', 'reveal', 'h2note'];
function elemFeedback(app) {
  const f = path.join(ROOT, app, 'js', 'i18n.js');
  if (!fs.existsSync(f)) return [];
  const ctx = { state: { lang: 'he' } };
  try { require('vm').runInNewContext(fs.readFileSync(f, 'utf8'), ctx); } catch (e) { return []; }
  const S = ctx._S || {};
  return ELEM_FB_KEYS.filter(k => S[k] && S[k].he).map(k => S[k].he);
}
function corpus(app) {
  const seen = corpusOf(app);
  if (seen && ELEM_FB_APPS.has(app)) for (const raw of elemFeedback(app)) {
    const text = plainOf(String(raw));
    if (!/[א-ת]/.test(text)) continue;
    const id = R.id(text);
    if (!seen.has(id)) seen.set(id, text);
  }
  return seen;
}
function corpusOf(app) {
  const src = SOURCES[app];
  if (!src) return null;
  const files = typeof src === 'function' ? src() : src;
  const seen = new Map();       /* id → text, בסדר ההופעה */
  if (app === 'tutor') {
    const [lf, uf] = files.map(f => path.join(ROOT, f));
    if (!fs.existsSync(lf) || !fs.existsSync(uf)) return seen;
    for (const raw of tutorBank(fs.readFileSync(lf, 'utf8'), fs.readFileSync(uf, 'utf8'))) {
      const text = plainOf(String(raw));
      if (!/[א-ת]/.test(text)) continue;
      if (text.split(' ').length < 2) continue;
      const id = R.id(text);
      if (!seen.has(id)) seen.set(id, text);
    }
    return seen;
  }
  if (app === 'english-elem') {
    const tf = path.join(ROOT, files[0]);
    if (!fs.existsSync(tf)) return seen;
    for (const raw of englishElem(fs.readFileSync(tf, 'utf8'))) {
      const text = plainOf(String(raw));
      if (!/[א-ת]/.test(text)) continue;
      if (text.split(' ').length < 2) continue;
      const id = R.id(text);
      if (!seen.has(id)) seen.set(id, text);
    }
    return seen;
  }
  if (app === 'net-elem' || app === 'civics-elem' || app === 'culture-elem' || app === 'history-elem') {
    const tf = path.join(ROOT, files[0]);
    if (!fs.existsSync(tf)) return seen;
    const extra = [];
    if(app === 'net-elem') {
      const it = fs.readFileSync(path.join(ROOT, 'net-elem/js/i18n.js'), 'utf8');
      for(const m of it.matchAll(/^S\("[^"]+",("(?:[^"\\]|\\.)*")/gm)) extra.push(JSON.parse(m[1]));
      const ctx = {}; require('vm').runInNewContext(fs.readFileSync(tf,'utf8'),ctx);
      for(const obj of [ctx.NET_HINTS,ctx.NET_EXAMPLES]) for(const v of Object.values(obj)) extra.push(v.he);
    }
    for (const raw of civicsElem(fs.readFileSync(tf, 'utf8')).concat(extra)) {
      const text = plainOf(String(raw));
      if (!/[א-ת]/.test(text)) continue;
      if (app !== 'net-elem' && text.split(' ').length < 2) continue;
      const id = R.id(text);
      if (!seen.has(id)) seen.set(id, text);
    }
    return seen;
  }
  if (app === 'hebrew-lit') {
    const [df, tf] = files.map(f => path.join(ROOT, f));
    if (!fs.existsSync(df) || !fs.existsSync(tf)) return seen;
    const dataText = fs.readFileSync(df, 'utf8');
    for (const raw of hebrewLit(dataText, fs.readFileSync(tf, 'utf8'))) {
      const text = plainOf(String(raw));
      if (!/[א-ת]/.test(text)) continue;
      if (text.split(' ').length < 2) continue;
      const id = R.id(text);
      if (!seen.has(id)) seen.set(id, text);
    }
    /* מילה, הברה ושם אות — גם כשהן אסימון אחד. הקליפ הקיים לא נמחק:
       מזהה שכבר על הדיסק פשוט לא נכנס לתור ההקלטה. */
    for (const item of hebrewLitCore(dataText)) {
      const text = plainOf(item.text);
      if (!text || !/[א-ת]/.test(text)) continue;
      const id = R.id(text);
      if (!seen.has(id)) seen.set(id, text);
    }
    return seen;
  }
  if (app === 'geography') {
    const tf = path.join(ROOT, files[0]);
    if (!fs.existsSync(tf)) return seen;
    for (const raw of geoBank(fs.readFileSync(tf, 'utf8'))) {
      const text = plainOf(String(raw));
      if (!/[\u05d0-\u05ea]/.test(text)) continue;
      if (text.split(' ').length < 2) continue;
      const id = R.id(text);
      if (!seen.has(id)) seen.set(id, text);
    }
    return seen;
  }
  /* שבע אפליקציות באותו מבנה, קורא אחד. עד 26.10.2026 רק motal הייתה כאן;
     השש האחרות נפלו לקורא הכללי, שהקליט את ההסבר לבדו (`ex`) — מחרוזת
     שלעולם אינה נאמרת לבדה — והחמיץ את `say`, מה שבאמת נאמר אחרי המענה.
     זה O-241(א). */
  if (Q_BANK_APPS.has(app)) {
    const tf = path.join(ROOT, files[0]);
    if (!fs.existsSync(tf)) return seen;
    const rows = qBank(app, fs.readFileSync(tf, 'utf8'))
      .map(raw => plainOf(String(raw)))
      .filter(text => /[\u05d0-\u05ea]/.test(text) && text.split(' ').length >= 2);
    /* ‏russian חולקת את החתימה אבל המאגר שלה רוסי בלבד: `Q("ru-orth-1-1",{"ru":…})`
       בלי שדה `he`, ולכן הקורא הזה מחזיר עליה אפס. ההקלטה עברית, אז אפס הוא
       התשובה הנכונה לבנק — אבל *להחליף* 27 מחרוזות באפס הוא רגרסיה שקטה.
       אפליקציה שהקורא הזה אינו מוציא ממנה עברית נופלת חזרה לקורא הכללי,
       ו-`--check` אומר את שמה, כדי שזה לא ייעלם. */
    if (!rows.length) { Q_BANK_EMPTY.push(app); }
    else {
      for (const text of rows) {
        const id = R.id(text);
        if (!seen.has(id)) seen.set(id, text);
      }
      return seen;
    }
  }
  if (app === 'tanakh-elem') {
    const tf = path.join(ROOT, files[0]);
    if (!fs.existsSync(tf)) return seen;
    for (const raw of tanakhElem(fs.readFileSync(tf, 'utf8'))) {
      const text = plainOf(String(raw));
      if (!/[א-ת]/.test(text)) continue;
      if (text.split(' ').length < 2) continue;
      const id = R.id(text);
      if (!seen.has(id)) seen.set(id, text);
    }
    return seen;
  }
  if (app === 'math-elem' || app === 'math-g7' || app === 'kotvim') {
    const sf = path.join(ROOT, files[0]);
    if (!fs.existsSync(sf)) return seen;
    return mathElemBank(fs.readFileSync(sf, 'utf8'), app === 'kotvim' ? 'F' : 'L');
  }
  if (app === 'science' || app === 'geography-elem') {
    const sf = path.join(ROOT, files[0]);
    if (!fs.existsSync(sf)) return seen;
    const bank = sciBank(fs.readFileSync(sf, 'utf8'),
                         app === 'geography-elem' ? 'GEOBANK' : 'SCIBANK');
    for (const row of bank) for (const raw of (row[2] && row[2].he) || []) {
      const text = plainOf(String(raw)).replace(/[\u{1F300}-\u{1FAFF}\u{FE0F}\u{200D}]/gu, '').replace(/\s{2,}/g, ' ').trim();
      if (!/[א-ת]/.test(text)) continue;
      if (text.split(' ').length < 2) continue;
      const id = R.id(text);
      if (!seen.has(id)) seen.set(id, text);
    }
    return seen;
  }
  for (const f of files) {
    if (!fs.existsSync(path.join(ROOT, f))) continue;
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const m of s.matchAll(/\b"?he"?\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
      const text = sayText(app, unquote(m[1]));
      if (!/[א-ת]/.test(text)) continue;
      if (text.split(' ').length < 2) continue;
      const id = R.id(text);
      if (!seen.has(id)) seen.set(id, text);
    }
  }
  if (app === 'lomda') for (const raw of lomdaParts(files)) {
    const text = plainOf(String(raw));
    if (!/[א-ת0-9]/.test(text)) continue;
    const id = R.id(text);
    if (!seen.has(id)) seen.set(id, text);
  }
  return seen;
}

/* lomda (4.10.2026): השאלה, הכרטיס שאחרי המענה, הרמז והקטע נבנים
   בזמן ריצה מחלקים — ״כותרת. תיאור״, ״שאלה. כותרת · שנה״, ״השנה: 1869״,
   שורות קטע מחוברות ברווח — ו-speak שם מנגן אותם כרצף של קבצים
   (recParts ב-lomda/index.html). נמדד: 0 הקלטות ב-42 שאלות במסלולים
   האלה. כאן החלקים שחסרו: כותרת בת מילה אחת, שורות קטע (he:[…]),
   השנה כפי ש-yr() כותבת אותה (וההזזות של formWhen), המאה של centuryStr,
   ותוויות השאלה והרמז מהמילון העברי. ההקלטה של משפט מורכב שלם הייתה
   עולה פי 2.8 מהמאגר כולו (357 אלף תווים) — החלקים: כ-26 אלף.
   מה שמשתנה ב-index.html נתפס ב-`recorded.js --browser`. */
function lomdaParts(files) {
  const out = [];
  const idx = path.join(ROOT, 'lomda', 'index.html');
  const ui = fs.existsSync(idx) ? fs.readFileSync(idx, 'utf8') : '';
  const L = k => { const m = ui.match(new RegExp('\\b' + k + ':"([^"]*)"')); return m ? m[1] : ''; };
  for (const k of ['qWhen', 'qWhat', 'qWhy', 'qEff', 'qFirst', 'qTerm', 'qName',
                   'hintYearL', 'hintTopicL', 'hintSrcL', 'hintOrderL']) out.push(L(k));
  const bce = L('bce'), ce = L('ce'), cent = L('century');
  const yr = y => y < 0 ? -y + ' ' + bce : y < 1000 ? y + ' ' + ce : String(y);
  const OFF = [-200, -100, -50, -30, 30, 50, 100, 200];   /* formWhen: מסיחים כשהתקופה דלילה */
  for (const f of files) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const m of s.matchAll(/\b"?he"?\s*:\s*"((?:[^"\\]|\\.)*)"/g)) out.push(unquote(m[1]));
    for (const m of s.matchAll(/\bhe\s*:\s*\[((?:[^\]"]|"(?:[^"\\]|\\.)*")*)\]/g))
      for (const x of m[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)) out.push(unquote(x[1]));
    if (!bce) continue;
    for (const m of s.matchAll(/\bE\(\s*(-?\d+)\s*,/g)) {
      const y = +m[1];
      for (const d of [0, ...OFF]) if (y + d !== 0) out.push(yr(y + d));
      out.push(cent + ' ה-' + (Math.floor((Math.abs(y) - 1) / 100) + 1) + (y < 0 ? ' ' + bce : ''));
    }
  }
  return out;
}

function dirOf(app) { return path.join(ROOT, app, 'audio'); }
function onDisk(app) {
  const d = path.join(dirOf(app), LANG);
  if (!fs.existsSync(d)) return new Set();
  return new Set(fs.readdirSync(d).filter(f => f.endsWith('.mp3'))
    .filter(f => fs.statSync(path.join(d, f)).size >= MIN_BYTES)
    .map(f => f.slice(0, -4)));
}
function readManifest(app) {
  const p = path.join(dirOf(app), 'manifest.json');
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return { broken: true }; }
}
function modelLabel() { return BATCH && PROVIDER !== 'gcloud' ? 'batch(' + MODELS.join('+') + ')' : MODEL; }
/* הקול במניפסט הוא הקול שבו הקבצים שעל הדיסק הוקלטו בפועל. build
   מעביר אותו (הוא יודע אם התחיל מדיסק ריק). בלי פרמטר (--manifest):
   דיסק ריק — הקול הנוכחי; יש קבצים — מה שהמניפסט כבר אומר עליהם. */
function writeManifest(app, voice) {
  const ids = [...onDisk(app)].sort();
  const old = readManifest(app);
  const fresh = !ids.length || !(old && old.voice);
  const kbpsById = Object.fromEntries(ids.map(id => [id, QUALITY.bitrate(path.join(dirOf(app), LANG, id + '.mp3'))]));
  const rates = Object.values(kbpsById);
  const m = { voice: voice || (ids.length ? (old && old.voice) || null : VOICE),
              model: fresh ? modelLabel() : old.model || modelLabel(),
              kbps: rates.length ? Math.min(...rates) : KBPS, targetKbps: KBPS, kbpsById, generated: new Date().toISOString().slice(0, 10),
              langs: { [LANG]: { count: ids.length, ids } } };
  fs.mkdirSync(dirOf(app), { recursive: true });
  fs.writeFileSync(path.join(dirOf(app), 'manifest.json'), JSON.stringify(m, null, 0) + '\n');
  return ids.length;
}

/* --- plan --------------------------------------------------------- */
function plan(apps) {
  let tot = 0, totChars = 0, totHave = 0;
  for (const app of apps) {
    const c = corpus(app); if (!c) { console.log('· ' + app.padEnd(9) + 'אין מאגר קבוע — קול המכשיר'); continue; }
    const have = onDisk(app);
    let chars = 0, got = 0;
    for (const [id, text] of c) { chars += text.length; if (have.has(id)) got++; }
    tot += c.size; totChars += chars; totHave += got;
    console.log('· ' + app.padEnd(9) + String(c.size).padStart(5) + ' מחרוזות · ' +
                String(chars).padStart(7) + ' תווים · מוקלטות ' + got + ' (' +
                (c.size ? Math.round(got / c.size * 100) : 0) + '%)');
  }
  console.log('\nסה״כ ' + tot + ' מחרוזות · ' + totChars + ' תווים · מוקלטות ' + totHave);
  const pr = PRICE_PER_M.gcloud;
  console.log('אומדן חד־פעמי ב-Cloud TTS לפי $' + pr + ' למיליון תווים (tts-build.js שם): $' +
              (totChars / 1e6 * pr).toFixed(2));
  /* gemini באצווה: אותו אומדן ש-spendGate עושה, על כל מה שעוד חסר */
  let missChars = 0, missN = 0;
  for (const app of apps) { const c = corpus(app); if (!c) continue; const have = onDisk(app);
    for (const [id, text] of c) if (!have.has(id)) { missChars += text.length; missN++; } }
  for (const m of MODELS) console.log('אומדן gemini ל-' + missN + ' החסרות, הכול ב-' + m + ' ($' + (PRICES[m] || [1, 20]).join('/$') +
    ' למיליון אסימונים, cloudprice.net): $' + estimate(m, missChars, missN).toFixed(2));
  console.log('תקרה $' + BUDGET + ' · הוצאו עד היום $' + spent().toFixed(2) + ' (record-spend.json + record-spend/)');
}

/* --- check -------------------------------------------------------- */
/* ===== O-215, 21.10.2026 — מניפסט מול אפס קבצים =====
   `--check` משווה מניפסט לקבצים **שעל הדיסק הזה**. ברגע שה-MP3 יעברו
   לריפו אחר (`docs/claude/audio-repos.md`, שלב 7), התיקייה תהיה ריקה
   והמניפסט עדיין יכריז אלפי מזהים. שתי תשובות לשאלה ״מה זה אומר״:
   · המתג ב-`speech/recorded.js` דולק (הקליפ נבנה על מקור אחר) — הקבצים
     שם, ומכאן אי אפשר לראות אותם. זה **לא** ✓: זו יציאה 3 של all.js,
     ״עבר, וחלק לא נבדק״ (O-210). ההוכחה עוברת ל-`record.js --verify`
     ב-`record.yml`, שרואה את שני הצדדים ברגע שהוא כותב אותם.
   · המתג כבוי — הקבצים אמורים להיות כאן, ואינם. ✗, כמו קודם.
   המתג נקרא מ-`RECORDED.clip`, הבונה היחיד של הכתובת, ולא מ-regex
   על הקובץ — כך אין שני מקורות אמת לשאלה ״לאן הקליפ הולך״. */
function anyMp3(dir) {
  if (!fs.existsSync(dir)) return false;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isFile() && e.name.endsWith('.mp3')) return true;
    if (e.isDirectory() && anyMp3(path.join(dir, e.name))) return true;
  }
  return false;
}
function remoteHost(app) {
  const u = R.clip('/' + app + '/audio', LANG, 'x');
  const m = /^(https?:\/\/[^/]+)/.exec(u);
  return m ? m[1] : '';
}
/* הדלי של האפליקציה — ON_2 ב-recorded.js. אינו מיוצא מהמודול, ולכן
   נקרא מהמקור; ON_2 שלא נמצא הוא שגיאה ולא ״דלי 1״ שקט. */
function onTwo(app) {
  const src = fs.readFileSync(path.join(ROOT, 'speech', 'recorded.js'), 'utf8');
  const m = /var ON_2 = \{([^}]*)\}/.exec(src);
  if (!m) { console.error('✗ ON_2 לא נמצא ב-speech/recorded.js'); process.exit(1); }
  return new Set([...m[1].matchAll(/"?([\w-]+)"?\s*:/g)].map(x => x[1])).has(app);
}
let UNCHECKED = 0;
function check() {
  let deadTotal = 0;
  let bad = 0;
  for (const app of Object.keys(SOURCES)) {
    const m = readManifest(app), disk = onDisk(app);
    /* מניפסט ריק יושב בכל אפליקציה מהיום הראשון: 404 על manifest.json
       נרשם בקונסולה כשגיאה, ו-smoke/exam נפלו על זה ב-main (ריצה 814). */
    if ((!m || !(((m.langs || {})[LANG] || {}).ids || []).length) && !disk.size) { console.log('· ' + app.padEnd(9) + 'אין הקלטות עדיין — קול המכשיר'); continue; }
    if (!m || m.broken) { bad++; console.log('✗ ' + app.padEnd(9) + 'יש קבצים ואין manifest.json תקין — ' + disk.size + ' קבצים לא ינוגנו'); continue; }
    const ids = ((m.langs || {})[LANG] || {}).ids || [];
    if (ids.length && !anyMp3(dirOf(app))) {
      const host = remoteHost(app);
      if (host) {
        UNCHECKED++;
        console.log('✓? ' + app.padEnd(9) + 'המניפסט מכריז ' + ids.length + ' קליפים ואין אף קובץ בדיסק — ' +
                    'הקבצים בריפו אחר? (' + host + ') לא נבדק. ההוכחה: record.js --verify ב-record.yml');
      } else {
        bad++;
        console.log('✗ ' + app.padEnd(9) + 'המניפסט מכריז ' + ids.length + ' קליפים ואין אף קובץ בדיסק, ' +
                    'והמתג ב-speech/recorded.js כבוי — הקבצים אמורים להיות כאן. כל קליפ ייפול ל-404 ולקול המכשיר');
      }
      continue;
    }
    const set = new Set(ids);
    const ghost = ids.filter(x => !disk.has(x));
    const orphan = [...disk].filter(x => !set.has(x));
    const c = corpus(app);
    const covered = c ? [...c.keys()].filter(x => set.has(x)).length : 0;
    if (ghost.length || orphan.length) {
      bad++;
      console.log('✗ ' + app.padEnd(9) + (ghost.length ? ghost.length + ' מזהים במניפסט בלי קובץ (ינגנו שקט) ' : '') +
                  (orphan.length ? orphan.length + ' קבצים שאינם במניפסט (לא ינוגנו)' : '') +
                  ' — node .claude/qa/record.js --manifest ' + app);
    } else {
      /* ‏ids.length פחות covered = קליפים ששולמו, יושבים בדיסק, ואף אתר קריאה
         לא יבקש אותם לעולם. זה O-241: הקורא הכללי הקליט את ההסבר לבדו. */
      const dead = c ? ids.filter(x => !c.has(x)).length : 0;
      console.log('✓ ' + app.padEnd(9) + ids.length + ' הקלטות, המניפסט תואם לדיסק · כיסוי ' +
                  covered + '/' + (c ? c.size : 0) +
                  (dead ? ' · ' + dead + ' קליפים שאינם נאמרים' : ''));
      deadTotal += dead;
    }
    if (app === 'hebrew-lit') bad += hebrewLitCoreReport(c);
  }
  /* ‏O-241: אפליקציה שיש בה חתימת ה-Q המשותפת חייבת להיקרא ב-qBank ולא בקורא
     הכללי. שש אפליקציות נפלו לכללי בשקט עד 26.10.2026, והוא הקליט את הדבר
     הלא נכון. הרשימה נגזרת, ולכן השביעית שתיכתב מחר נכנסת לבד — אבל אם מישהו
     יקשיח אותה שוב, כאן זה נופל. */
  const generic = Object.keys(SOURCES).filter(app => {
    if (Q_BANK_APPS.has(app) || Q_BANK_EMPTY.includes(app)) return false;
    const f = path.join(ROOT, app, 'index.html');
    if (!fs.existsSync(f)) return false;
    const html = fs.readFileSync(f, 'utf8');
    return html.includes('function Q(id,q,opts,ok,hint,ex,fig,wrong)') &&
           html.includes('\nvar TOPICS=[];') && html.includes('\nfunction itemId(');
  });
  if (generic.length) {
    bad++;
    console.log('✗ ' + 'קורא המאגר ' + generic.length + ' אפליקציות בחתימת Q המשותפת ' +
                'נקראות בקורא הכללי: ' + generic.join(', ') +
                ' — הוא מקליט את ההסבר לבדו ומחמיץ את מה שנאמר אחרי המענה (O-241)');
  }
  if (Q_BANK_EMPTY.length)
    console.log('· ' + 'קורא המאגר ' + 'נפלו לקורא הכללי, אין עברית במאגר שלהן: ' +
                Q_BANK_EMPTY.join(', '));
  if (deadTotal)
    console.log('· ' + 'קליפים '.padEnd(11) + deadTotal + ' קליפים בדיסק שאף אתר קריאה אינו מבקש (O-217, O-241)');
  return bad;
}

/* --- build -------------------------------------------------------- */
function findFfmpeg() {
  for (const f of [process.env.FFMPEG, 'ffmpeg'].filter(Boolean)) {
    const r = spawnSync(f, ['-version'], { encoding: 'utf8' });
    if (!r.error && r.status === 0) return f;
  }
  return null;
}
function pcmToMp3(ffmpeg, pcm, rate) {
  const base = path.join(os.tmpdir(), 'rec-' + process.pid + '-' + Math.random().toString(36).slice(2));
  const src = base + '.pcm', dst = base + '.mp3';
  fs.writeFileSync(src, pcm);
  try {
    const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', src, '-b:a', KBPS + 'k', dst], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error('ffmpeg: ' + String(r.stderr).slice(0, 160));
    return fs.readFileSync(dst);
  } finally { for (const f of [src, dst]) { try { fs.unlinkSync(f); } catch (e) {} } }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ויסות כמו שם: מרווח שמתארך על 429 ומתקצר בזהירות אחרי רצף הצלחות */
/* TTS_PACE_MIN_MS (3.10.2026): המפתח עבר ל-Tier 2, והבעלים ביקש לסיים
   ״עד הסוף״ — המרווח המינימלי יורד, ו-429 עדיין מאריך אותו (×1.5). */
const PACE_MIN = Math.max(500, Number(process.env.TTS_PACE_MIN_MS) || 5000);
const PACE = { gap: Math.max(PACE_MIN, Math.min(12000, PACE_MIN * 2)), min: PACE_MIN, max: 60000, ok: 0 };
/* הוראת הקראה (הבעלים, 3.10.2026: ״תקן את ה-7.5%״). בריצת המדידה 30
   נכשלו 15 מתוך 200 משפטים ב-ulpan: 11 ב-400 ״Model tried to generate
   text״ (המודל קרא את המשפט כהוראה וענה לו) ו-4 ב-200 בלי אודיו שש
   פעמים. רק אז — לא לכל משפט — אותו משפט נשלח שוב עם ההוראה לפניו,
   בנוסח של הנחיית האצווה שכבר עובדת. המזהים נרשמים ב-prompted.json
   ליד המניפסט, כדי שאפשר יהיה לבדוק באוזן שההוראה עצמה לא נשמעת. */
const READ_PROMPT = 'הקרא בקול ברור את המשפט הבא, בדיוק כפי שהוא כתוב, ואל תוסיף דבר:\n';
let lastPrompted = false;
async function synth(ffmpeg, text) {
  let prompted = false;
  for (let attempt = 0; attempt < 6; attempt++) {
    spendGate(MODEL, [text]);
    const r = await fetch(API + '/models/' + MODEL + ':generateContent?key=' + encodeURIComponent(KEY), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompted ? READ_PROMPT + text : text }] }],
        generationConfig: { responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } } } })
    });
    if (r.status === 429 || r.status >= 500) {
      PACE.ok = 0; PACE.gap = Math.min(PACE.max, Math.round(PACE.gap * 1.5));
      const body = await r.text();
      if (attempt === 5) throw new Error('gemini ' + r.status + ' ' + body.replace(/\s+/g, ' ').slice(0, 160));
      await sleep(PACE.gap); continue;
    }
    if (!r.ok) {
      const body = await r.text(); let msg = body;
      try { msg = JSON.parse(body).error.message; } catch (e) {}
      if (r.status === 400 && !prompted && /generate text/i.test(String(msg))) { prompted = true; continue; }
      throw new Error('gemini ' + r.status + ' ' + String(msg).replace(/\s+/g, ' ').slice(0, 160));
    }
    const j = await r.json();
    const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    const inline = parts.map(p => p.inlineData).filter(Boolean)[0];
    spendAdd(MODEL, [text], j.usageMetadata);
    /* 200 בלי אודיו — רעש חולף (voice.js); שלוש פעמים ברצף — עוברים להוראה */
    if (!inline || !inline.data) { if (attempt >= 2) prompted = true; await sleep(2000); continue; }
    if (++PACE.ok >= 8) { PACE.ok = 0; PACE.gap = Math.max(PACE.min, Math.round(PACE.gap * 0.8)); }
    const rate = Number((/rate=(\d+)/.exec(inline.mimeType || '') || [])[1]) || 24000;
    lastPrompted = prompted;
    return pcmToMp3(ffmpeg, Buffer.from(inline.data, 'base64'), rate);
  }
  throw new Error('תשובה בלי אודיו שש פעמים');
}

/* --- אצווה: בקשה אחת, K מחרוזות, פיצול לפי שקט ----------------
   ההנחיה מבקשת שתי שניות שקט מוחלט בין פריטים ושלא יקראו את
   המספרים. הפיצול מיפה לפי סדר: מספר המקטעים חייב להיות בדיוק K,
   אחרת אין לנו דרך לדעת איזה מקטע שייך לאיזו מחרוזת והאצווה כולה
   מושחרת (quarantine) — המחרוזות נשארות חסרות ויוקלטו בריצה אחרת. */
class QuotaError extends Error {}
/* מכסה, או קרדיט שנגמר — שניהם עוצרים את הריצה ואינם נספרים ככישלון של
   המחרוזת. 402 ״Your prepayment credits are depleted״ (14.10.2026) נושא את
   RESOURCE_EXHAUSTED בשדה status ולא ב-message, ולכן הביטוי הישן לא תפס
   אותו: כל מחרוזת נרשמה ככישלון והריצה המשיכה. record-safety.js תרחיש 10. */
const QUOTA_RE = /429|RESOURCE_EXHAUSTED|quota|\b402\b|prepayment|depleted|billing/i;
async function synthBatch(model, texts) {
  const k = texts.length;
  const prompt = 'הקרא בקול ברור, חם וטבעי את ' + k + ' הפריטים הבאים, בדיוק כפי שהם כתובים. ' +
    'בין פריט לפריט עצור לשתי שניות של שקט מוחלט. אל תקרא את מספרי הפריטים ואל תוסיף דבר משלך.\n' +
    texts.map((t, i) => (i + 1) + '. ' + t).join('\n');
  for (let attempt = 0; attempt < 2; attempt++) {
    spendGate(model, texts);
    const r = await fetch(API + '/models/' + model + ':generateContent?key=' + encodeURIComponent(KEY), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } } } })
    });
    if (r.status === 429) { const b = await r.text(); throw new QuotaError(model + ' 429 ' + b.replace(/\s+/g, ' ').slice(0, 120)); }
    if (r.status >= 500 && attempt === 0) { await sleep(PACE.gap); continue; }
    if (!r.ok) {
      const body = await r.text(); let msg = body;
      try { msg = JSON.parse(body).error.message; } catch (e) {}
      throw new Error('gemini ' + r.status + ' ' + String(msg).replace(/\s+/g, ' ').slice(0, 160));
    }
    const j = await r.json();
    const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    const inline = parts.map(p => p.inlineData).filter(Boolean)[0];
    spendAdd(model, texts, j.usageMetadata);
    if (!inline || !inline.data) { if (attempt === 0) { await sleep(2000); continue; } throw new Error(model + ' החזיר תשובה בלי אודיו'); }
    const rate = Number((/rate=(\d+)/.exec(inline.mimeType || '') || [])[1]) || 24000;
    return Buffer.from(inline.data, 'base64');
  }
  throw new Error(model + ' — שתי פעמים בלי אודיו');
}

/* PCM של אצווה → K קבצי MP3, לפי זיהוי שקט. null = הפיצול לא תקף. */
function splitBatch(ffmpeg, pcm, rate, k) {
  const base = path.join(os.tmpdir(), 'recb-' + process.pid + '-' + Math.random().toString(36).slice(2));
  const wav = base + '.wav', full = base + '.mp3';
  try {
    /* PCM גולמי → WAV (כותרת בלבד, בלי דחיסה) כדי ש-silencedetect יעבוד על המקור */
    const hdr = Buffer.alloc(44);
    hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVEfmt ', 8);
    hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(1, 22);
    hdr.writeUInt32LE(rate, 24); hdr.writeUInt32LE(rate * 2, 28); hdr.writeUInt16LE(2, 32);
    hdr.writeUInt16LE(16, 34); hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40);
    fs.writeFileSync(wav, Buffer.concat([hdr, pcm]));
    /* זיהוי שקט אדפטיבי (29.9, אחרי שהפיצול של Gacrux נכשל על הפרוג
       של Kore): כל קול עוצר אחרת בין פריטים. מנסים שלושה ספים על אותו
       PCM בלי עלות API, ומקבלים רק מעבר שמחזיר בדיוק k מקטעים. */
    const PASSES = [['-35dB', 1.6], ['-45dB', 1.0], ['-50dB', 0.7]];
    const dur = pcm.length / 2 / rate;
    let segs = null;
    for (const [noise, mind] of PASSES) {
      const det = spawnSync(ffmpeg, ['-hide_banner', '-i', wav, '-af', 'silencedetect=noise=' + noise + ':d=' + mind, '-f', 'null', '-'], { encoding: 'utf8' });
      const starts = [], ends = [];
      for (const m of String(det.stderr).matchAll(/silence_start: ([\d.]+)/g)) starts.push(Number(m[1]));
      for (const m of String(det.stderr).matchAll(/silence_end: ([\d.]+)/g)) ends.push(Number(m[1]));
      const bounds = [];
      let cur = 0;
      for (let i = 0; i < starts.length && i < ends.length; i++) { bounds.push([cur, starts[i]]); cur = ends[i]; }
      bounds.push([cur, dur]);
      /* מקטע אפסי או חריגה מהסדר — הפיצול לא אמין */
      const cand = bounds.filter(b => b[1] - b[0] > 0.15);
      if (cand.length === k) { segs = cand; break; }
    }
    if (!segs) return null;
    /* לא ממירים דרך PCM כפול: חותכים ישר מה-WAV */
    const out = [];
    for (let i = 0; i < segs.length; i++) {
      const seg = base + '-s' + i + '.mp3';
      const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', wav,
        '-ss', segs[i][0].toFixed(2), '-to', segs[i][1].toFixed(2), '-b:a', KBPS + 'k', seg], { encoding: 'utf8' });
      if (r.status !== 0) return null;
      const b = fs.readFileSync(seg);
      try { fs.unlinkSync(seg); } catch (e) {}
      if (b.length < MIN_BYTES) return null;
      out.push(b);
    }
    return out;
  } finally { for (const f of [wav, full]) { try { fs.unlinkSync(f); } catch (e) {} } }
}

/* Cloud Text-to-Speech: בקשה אחת. MP3 של Cloud TTS יוצא ב-32 kbps
   (ההערה למעלה, דוגמאות הבעלים 23.9), והיעד כאן KBPS — לכן מבקשים
   LINEAR16 (PCM בתוך WAV) ומקודדים באותו pcmToMp3 של gemini: שני
   הספקים יוצאים מאותו צינור, באותו קצב, בלי דחיסה כפולה. */
function wavToPcm(buf) {
  if (buf.slice(0, 4).toString() !== 'RIFF') return { pcm: buf, rate: 24000 };
  let rate = 24000, i = 12;
  while (i + 8 <= buf.length) {
    const id = buf.slice(i, i + 4).toString(), size = buf.readUInt32LE(i + 4);
    if (id === 'fmt ') rate = buf.readUInt32LE(i + 12);
    if (id === 'data') return { pcm: buf.slice(i + 8, i + 8 + size), rate };
    i += 8 + size + (size & 1);
  }
  throw new Error('gcloud החזיר WAV בלי data');
}
async function synthGcloud(ffmpeg, text) {
  for (let attempt = 0; attempt < 6; attempt++) {
    spendGate('cloud-tts', [text]);
    const r = await fetch(GCLOUD, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify({ input: { text }, voice: { languageCode: 'he-IL', name: VOICE },
                             audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: 24000, speakingRate: 1.0, pitch: 0 } })
    });
    if (r.status === 429 || r.status >= 500) {
      PACE.ok = 0; PACE.gap = Math.min(PACE.max, Math.round(PACE.gap * 1.5));
      const body = await r.text();
      if (attempt === 5) throw new Error('gcloud ' + r.status + ' ' + body.replace(/\s+/g, ' ').slice(0, 160));
      await sleep(PACE.gap); continue;
    }
    if (!r.ok) {
      const body = await r.text(); let msg = body;
      try { msg = JSON.parse(body).error.message; } catch (e) {}
      throw new Error('gcloud ' + r.status + ' ' + String(msg).replace(/\s+/g, ' ').slice(0, 160));
    }
    const j = await r.json();
    spendAdd('cloud-tts', [text]);
    if (!j.audioContent) throw new Error('gcloud החזיר תשובה בלי אודיו');
    if (++PACE.ok >= 8) { PACE.ok = 0; PACE.gap = Math.max(PACE.min, Math.round(PACE.gap * 0.8)); }
    const w = wavToPcm(Buffer.from(j.audioContent, 'base64'));
    return pcmToMp3(ffmpeg, w.pcm, w.rate);
  }
  throw new Error('gcloud — שש פעמים בלי אודיו');
}

/* prompted.json: המזהים שהוקלטו עם READ_PROMPT — לבדיקת אוזן */
function notePrompted(app, id) {
  const f = path.join(dirOf(app), 'prompted.json');
  let list = []; try { list = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
  if (!list.includes(id)) { list.push(id); fs.writeFileSync(f, JSON.stringify(list.sort(), null, 0) + '\n'); }
}
async function build(app, max) {
  const c = corpus(app);
  if (!c) { console.log('✗ ' + app + ' — אין מאגר קבוע להקלטה'); return 1; }
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) { console.log('✗ אין ffmpeg — FFMPEG=<נתיב> או ffmpeg ב-PATH'); return 1; }
  if (!QUALITY.probeOk()) { console.log('✗ אין ffprobe — FFPROBE=<נתיב> או ffprobe ב-PATH (בלעדיו אין בדיקת קצב)'); return 1; }
  if (!KEY) { console.log('✗ חסר ' + (PROVIDER === 'gcloud' ? 'TTS_KEY' : 'GEMINI_API_KEY')); return 1; }
  /* קול אחד לאפליקציה: ערבוב שני קולות נשמע כמו שני קריינים באותה
     שאלה. החלפת קול באפליקציה שיש בה הקלטות עדיין אינה נתמכת —
     עוצרים בלי למחוק דבר. אפליקציה בלי קבצים מוקלטת בקול הנוכחי,
     והוא שנרשם במניפסט (גם אם המניפסט הריק נשא קול אחר). */
  const m = readManifest(app);
  const have = onDisk(app);
  const oldVoice = m && m.voice;
  if (have.size && oldVoice !== VOICE) {
    console.log('✗ ' + app + ' הוקלטה בקול ' + (oldVoice || 'לא ידוע') + ' ועכשיו מבקשים ' + VOICE +
                '. החלפת קול באפליקציה עם הקלטות עדיין אינה נתמכת; אף קובץ לא נמחק.' +
                (oldVoice ? ' להמשך בקול הקיים: TTS_VOICE=' + oldVoice : ' חסר מניפסט תקין: node .claude/qa/record.js --manifest ' + app));
    return 1;
  }
  const liveVoice = have.size ? oldVoice : VOICE;
  const attempts = QUALITY.loadAttempts(dirOf(app));
  const current = id => QUALITY.ready(path.join(dirOf(app), LANG, id + '.mp3'), KBPS);
  /* קודם משדרגים קליפים קיימים שמתחת ליעד, אחר כך ממלאים חסרים.
     קליפ שמיצה MAX_TRIES ניסיונות יוצא מהתור (attempts.json). */
  const all = [...c].filter(([id]) => !current(id));
  const candidates = all.filter(([id]) => !QUALITY.exhausted(attempts, id));
  if (all.length > candidates.length) console.log('  מוצו ' + (all.length - candidates.length) + ' קליפים (' + QUALITY.MAX_TRIES + ' ניסיונות) — מחוץ לתור, ראו ' + app + '/audio/attempts.json');
  candidates.sort((a, b) => Number(have.has(b[0])) - Number(have.has(a[0])));
  const todo = candidates.slice(0, max);
  const installed = new Set();
  const outDir = path.join(dirOf(app), LANG);
  fs.mkdirSync(outDir, { recursive: true });
  console.log(app + ': ' + c.size + ' מחרוזות · מוקלטות ' + have.size + ' · בריצה הזאת עד ' + todo.length +
              ' · ספק ' + PROVIDER + ' · מודל ' + (BATCH ? MODELS.join('+') : MODEL) + ' · קול ' + VOICE);
  let made = 0, failed = 0, quota = false, requests = 0;
  const t0 = Date.now();
  if (BATCH && PROVIDER !== 'gcloud') {
    /* --- מצב אצווה --- */
    const batches = [];
    let cur = [], curChars = 0, curSec = 0;
    for (const [id, text] of todo) {
      const sec = text.length / 11 + 2.2;
      if (cur.length && (cur.length >= BATCH_SIZE || curChars + text.length > BATCH_MAX_CHARS || curSec + sec > BATCH_MAX_SEC)) {
        batches.push(cur); cur = []; curChars = 0; curSec = 0;
      }
      cur.push([id, text]); curChars += text.length; curSec += sec;
    }
    if (cur.length) batches.push(cur);
    console.log('  אצווה: ' + batches.length + ' בקשות מתוכננות (עד ' + BATCH_SIZE + ' מחרוזות לבקשה) · מודלים: ' + MODELS.join(' + '));
    /* אצווה שהפיצול שלה לא תקף מתחלקת פעם אחת לשניים ומנסה שוב —
       ככה אצווה ארוכה מדי לא נתקעת על אותה צורה כל יום. מקטע שכבר
       נכתב בריצה הזאת לא נכתב שוב (אותה תוכנית, אותו קובץ). */
    /* 6.10.2026 — O-154. **אצווה שנכשלה שילמה ולא התקינה דבר.**
       שרשרת החצייה 40→20→10→5→2→1 עולה 63 בקשות לפני שהיא מגיעה
       למחרוזת בודדת, ובסופה האצווה ״הושחרה״ — כלומר ארבעים
       מחרוזות שולמו ואף אחת לא נכתבה. נמדד ב-`record-spend/
       37430784014.json`: 191 בקשות, $3.53, ו-40 קליפים — 4.8
       בקשות לקליפ.
       שתי החלטות, ושתיהן מצמצמות הוצאה לקליפ:
       · החצייה נעצרת אחרי שתי רמות (40→20→10), ולא שש.
       · מה שלא התפצל **מוקלט מחרוזת־מחרוזת** במקום להישחר. אף
         בקשה לא משולמת יותר בלי ניסיון התקנה.
       עלות במקרה הגרוע: 1+2+4+40 = 47 בקשות ל-40 קליפים, במקום
       103 בקשות ל-אפס. */
    const MAX_HALVE = 2;
    const one = async (pair, model) => {
      try {
        requests++;
        lastPrompted = false;
        const mp3 = PROVIDER === 'gcloud' ? await synthGcloud(ffmpeg, H.spoken(pair[1])) : await synth(ffmpeg, H.spoken(pair[1]));
        if (mp3.length >= MIN_BYTES) {
          const f = path.join(outDir, pair[0] + '.mp3');
          if (!installed.has(pair[0]) && !current(pair[0])) { QUALITY.install(f, mp3, KBPS, ffmpeg); installed.add(pair[0]); delete attempts[pair[0]]; made++; }
          if (lastPrompted) notePrompted(app, pair[0]);
          console.log('  ' + made + '/' + todo.length + ' · מחרוזת בודדת אחרי כישלון פיצול (' + model + ')');
          return true;
        }
      } catch (e2) {
        if (e2 instanceof QuotaError || e2 instanceof BudgetError || QUOTA_RE.test(e2.message)) throw e2;
        QUALITY.fail(attempts, pair[0], e2.message);
        return false;
      }
      if (!attempts[pair[0]]) QUALITY.fail(attempts, pair[0], 'split');
      return false;
    };
    const doBatch = async (batch, model, depth) => {
      if (STOPPED === 'time') return;
      requests++;
      const pcm = await synthBatch(model, batch.map(x => H.spoken(x[1])));
      const segs = splitBatch(ffmpeg, pcm, 24000, batch.length);
      if (segs) {
        for (let i = 0; i < batch.length; i++) {
          const f = path.join(outDir, batch[i][0] + '.mp3');
          if (installed.has(batch[i][0]) || current(batch[i][0])) continue;
          /* קליפ שנדחה נספר ככישלון אחד, ואינו מפיל את שאר האצווה */
          try { QUALITY.install(f, segs[i], KBPS, ffmpeg); }
          catch (e) { failed++; QUALITY.fail(attempts, batch[i][0], e.message); console.log('  ✗ ' + batch[i][0] + ' ' + e.message); continue; }
          installed.add(batch[i][0]); delete attempts[batch[i][0]];
          made++;
        }
        console.log('  ' + made + '/' + todo.length + ' · בקשה ' + requests + ' (' + model + ') · ' + Math.round((Date.now() - t0) / 1000) + 'ש');
        return;
      }
      if (batch.length > 1 && depth < MAX_HALVE) {
        /* שרשרת חלוקה: 40 → 20 → 10, ואז מחרוזת־מחרוזת. שש רמות
           עלו 63 בקשות של תקורה לפני הניסיון הראשון שמתקין משהו. */
        const half = Math.ceil(batch.length / 2);
        console.log('  הפיצול לא החזיר ' + batch.length + ' מקטעים — מתחלק לשתי אצוות ומנסה שוב (עומק ' + (depth + 1) + ')');
        await doBatch(batch.slice(0, half), model, depth + 1);
        await doBatch(batch.slice(half), model, depth + 1);
        return;
      }
      /* נתיב אחרון: הקלטה ישירה, מחרוזת־מחרוזת, בלי אצווה ובלי
         פיצול. שגיאת מכסה עולה ללולאה הראשית כרגיל. */
      let ok = 0;
      for (const pair of batch) {
        if (STOPPED === 'time') break;
        if (installed.has(pair[0]) || current(pair[0])) continue;
        if (await one(pair, model)) ok++; else failed++;
      }
      if (ok < batch.length)
        console.log('  · אצווה של ' + batch.length + ': הפיצול לא החזיר ' + batch.length +
                    ' מקטעים — הוקלטו ' + ok + ' מחרוזת־מחרוזת');
    };
    const tired = new Set();
    for (const batch of batches) {
      if (STOPPED === 'time') break;
      const model = MODELS.find(m => !tired.has(m));
      if (!model) { quota = true; STOPPED = 'quota'; console.log('  כל המודלים נגמרו להיום. מה שנכתב נשמר; הרצה מחר ממשיכה.'); break; }
      try {
        await doBatch(batch, model, 0);
      } catch (e) {
        if (e instanceof BudgetError) { quota = true; STOPPED = 'budget'; console.log('  ' + e.message + ' — עוצרים. מה שנכתב נשמר.'); break; }
        if (e instanceof QuotaError || QUOTA_RE.test(e.message)) {
          tired.add(model);
          console.log('  מכסת ' + model + ' נגמרה (' + e.message.slice(0, 100) + ') — עוברים למודל הבא');
          /* אותה אצווה תנסה שוב עם המודל הבא בסיבוב */
          batches.unshift(batch);
          continue;
        }
        failed += batch.length;
        console.log('  ✗ אצווה נכשלה: ' + e.message.slice(0, 140));
      }
      await sleep(3000);
    }
    QUALITY.saveAttempts(dirOf(app), attempts);
    const n = writeManifest(app, liveVoice);
    console.log('\nנוצרו ' + made + ', נכשלו/הושחרו ' + failed + ' · בקשות ' + requests + ' · במניפסט ' + n + ' · ' +
                Math.round((Date.now() - t0) / 60000) + ' דק׳');
    RUN_MADE += made; RUN_FAILED += failed; writeRun();
    return quota && !made ? 1 : 0;
  }
  /* --- מצב רגיל: בקשה לכל מחרוזת --- */
  for (const [id, text] of todo) {
    if (STOPPED === 'time') break;
    try {
      lastPrompted = false;
      const mp3 = PROVIDER === 'gcloud' ? await synthGcloud(ffmpeg, H.spoken(text)) : await synth(ffmpeg, H.spoken(text));
      if (mp3.length < MIN_BYTES) throw new Error('קובץ ריק');
      QUALITY.install(path.join(outDir, id + '.mp3'), mp3, KBPS, ffmpeg);
      if (lastPrompted) { notePrompted(app, id); console.log('  ↺ ' + id + ' הוקלט עם הוראת הקראה'); }
      delete attempts[id];
      made++;
      if (made % 10 === 0) console.log('  ' + made + '/' + todo.length + ' · ' + Math.round((Date.now() - t0) / 1000) + 'ש · מרווח ' + PACE.gap + 'ms');
    } catch (e) {
      if (e instanceof BudgetError) { quota = true; STOPPED = 'budget'; console.log('  ' + e.message + ' — עוצרים. מה שנכתב נשמר.'); break; }
      failed++;
      console.log('  ✗ ' + id + ' ' + e.message.slice(0, 140));
      if (!QUOTA_RE.test(e.message)) QUALITY.fail(attempts, id, e.message);
      if (QUOTA_RE.test(e.message)) { quota = true; STOPPED = 'quota'; console.log('  המכסה נגמרה. מה שנכתב נשמר; הרצה חוזרת תמשיך מכאן.'); break; }
    }
    await sleep(PACE.gap);
  }
  QUALITY.saveAttempts(dirOf(app), attempts);
  const n = writeManifest(app, liveVoice);
  console.log('\nנוצרו ' + made + ', נכשלו ' + failed + ' · במניפסט ' + n + ' · ' +
              Math.round((Date.now() - t0) / 60000) + ' דק׳');
  RUN_MADE += made; RUN_FAILED += failed; writeRun();
  return quota && !made ? 1 : 0;
}

/* --- main --------------------------------------------------------- */
(async () => {
  const args = process.argv.slice(2);
  const maxI = args.indexOf('--max');
  const max = maxI >= 0 ? Math.max(1, parseInt(args[maxI + 1], 10) || 300) : 300;
  const apps = args.includes('--all') ? Object.keys(SOURCES)
    : args.filter(a => !a.startsWith('--') && !(maxI >= 0 && a === args[maxI + 1]));
  if (args.includes('--check')) {
    const bad = check();
    console.log(bad ? '\n' + bad + ' אפליקציות עם מניפסט שאינו תואם לדיסק'
      : UNCHECKED ? '\nהשכבה המוקלטת: מה שעל הדיסק תואם, ו-' + UNCHECKED + ' אפליקציות לא נבדקו — הקבצים שלהן אינם כאן (O-215)'
      : '\nהשכבה המוקלטת: המניפסטים תואמים לדיסק');
    /* 3 = ״עבר, וחלק לא נבדק״ — המוסכמה של all.js (O-210) */
    process.exit(bad ? 1 : UNCHECKED ? 3 : 0);
  }
  /* --verify <app>: כל מזהה שהמניפסט מכריז — יש לו קובץ. O-215.
     זו הבדיקה של record.yml, ולכן אין בה יציאה 3: מי שכתב את הקבצים
     רואה אותם. היעד: AUDIO_ROOT_1 / AUDIO_ROOT_2 (שורש עותק של
     bekol-audio / bekol-audio2, אותה פריסה <app>/audio/<lang>/), לפי
     הדלי של האפליקציה ב-recorded.js; ריק — הריפו הזה. */
  if (args.includes('--verify')) {
    let bad = 0;
    for (const app of apps) {
      const m = readManifest(app);
      if (!m) { console.log('· ' + app.padEnd(9) + 'אין manifest.json — אין הקלטות, אין מה להכריז'); continue; }
      if (m.broken) { bad++; console.log('✗ ' + app.padEnd(9) + 'manifest.json אינו JSON תקין'); continue; }
      const ids = ((m.langs || {})[LANG] || {}).ids || [];
      const root = onTwo(app) ? process.env.AUDIO_ROOT_2 : process.env.AUDIO_ROOT_1;
      const dir = path.join(root || ROOT, app, 'audio', LANG);
      const missing = ids.filter(id => {
        try { return fs.statSync(path.join(dir, id + '.mp3')).size < MIN_BYTES; } catch (e) { return true; }
      });
      /* והמניפסט לא איבד מזהים מול הקומיט האחרון. writeManifest גוזר
         אותו מהדיסק של הרנר — ואחרי המעבר זה דיסק שאין בו את מה שכבר
         הוקלט. מניפסט שהתכווץ תואם לקבצים שלו ובכל זאת השתיק אלפים. */
      const prev = spawnSync('git', ['show', 'HEAD:' + app + '/audio/manifest.json'], { cwd: ROOT, encoding: 'utf8' });
      let lost = [];
      if (prev.status === 0) {
        try {
          const now = new Set(ids);
          lost = ((((JSON.parse(prev.stdout).langs) || {})[LANG] || {}).ids || []).filter(id => !now.has(id));
        } catch (e) {}
      }
      if (lost.length) {
        bad++;
        console.log('✗ ' + app.padEnd(9) + lost.length + ' מזהים היו במניפסט ב-HEAD ונעלמו — למשל ' + lost.slice(0, 3).join(', '));
      }
      if (missing.length) {
        bad++;
        console.log('✗ ' + app.padEnd(9) + missing.length + ' מתוך ' + ids.length + ' מזהים במניפסט בלי קובץ ב-' + dir +
                    ' — למשל ' + missing.slice(0, 3).join(', '));
      } else if (!lost.length) {
        console.log('✓ ' + app.padEnd(9) + 'כל ' + ids.length + ' המזהים במניפסט — יש להם קובץ ב-' + dir);
      }
    }
    process.exit(bad || !apps.length ? 1 : 0);
  }
  /* --list: כל האפליקציות שיש להן מאגר — ל-app=all ב-record.yml */
  if (args.includes('--list')) { console.log(Object.keys(SOURCES).join(' ')); process.exit(0); }
  /* --ids <app>: מזהי המאגר כ-JSON — recorded.js --browser בונה מהם מניפסט ״הכול הוקלט״ */
  if (args.includes('--ids')) { console.log(JSON.stringify([...(corpus(apps[0]) || new Map()).keys()])); process.exit(0); }
  if (args.includes('--manifest')) {
    for (const app of apps.length ? apps : Object.keys(SOURCES)) console.log(app + ': ' + writeManifest(app) + ' במניפסט');
    process.exit(0);
  }
  /* קליפים קיימים שעדיין מתחת ל-KBPS ולא מיצו את הניסיונות */
  const pending = app => {
    const a = QUALITY.loadAttempts(dirOf(app));
    return [...onDisk(app)].filter(id => !QUALITY.exhausted(a, id) &&
      !QUALITY.ready(path.join(dirOf(app), LANG, id + '.mp3'), KBPS));
  };
  if (args.includes('--next') || args.includes('--pending')) {
    if (!QUALITY.probeOk()) { console.error('✗ אין ffprobe — אי אפשר לבדוק קצב'); process.exit(1); }
  }
  /* --pending <app>: כמה קליפים קיימים ממתינים לשדרוג (ל-MAX של record.yml) */
  if (args.includes('--pending')) { console.log(pending(apps[0] || 'english').length); process.exit(0); }
  /* --next: האפליקציה שהכי הרבה חסר בה — לריצה המתוזמנת, שאין לה קלט */
  if (args.includes('--next')) {
    /* קודם משדרגים את הקליפים הקיימים של אנגלית ל-KBPS, ואז התור הכללי.
       קליפ שמיצה את הניסיונות אינו נספר, ולכן אינו יכול לנעול את התור. */
    if (pending('english').length) { console.log('english'); process.exit(0); }
    let best = null, most = -1;
    for (const app of Object.keys(SOURCES)) {
      const c = corpus(app), a = QUALITY.loadAttempts(dirOf(app));
      const missing = [...c.keys()].filter(x => !QUALITY.exhausted(a, x) &&
        !QUALITY.ready(path.join(dirOf(app), LANG, x + '.mp3'), KBPS)).length;
      if (missing > most) { most = missing; best = app; }
    }
    console.log(most > 0 ? best : '');
    process.exit(0);
  }
  if (args.includes('--plan') || !apps.length) { plan(apps.length ? apps : Object.keys(SOURCES)); process.exit(0); }
  let code = 0;
  for (const app of apps) {
    if (STOPPED) { console.log('· ' + app + ' — דילוג (' + ({ budget: 'תקרת ההוצאה', quota: 'המכסה', time: 'הזמן' }[STOPPED]) + ')'); continue; }
    code = Math.max(code, await build(app, max));
  }
  process.exit(code);
})();
