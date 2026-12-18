import { getScheduleTime } from "./eventSchedule";
import { buildAlbumLink, buildInviteLink, buildRsvpLink } from "./rsvpLink";

// הודעות וואטסאפ שבעלי השמחה שולחים לאורחים:
//   buildMagicLinkMessage    — קישור קסם אישי /r/<code>, לאורח אחד או לחבורה
//                              (אז guest הוא החבר הראשון, וה-RPC rsvp_guest_group
//                              טוען דרכו את כל מי שחולק את הטלפון).
//   buildGeneralInviteMessage — קישור ההזמנה הכללי /i/<code> מהדשבורד.
//
// ההודעה נשלחת לרוב ממספר שלא שמור אצל האורח, ולכן שתיהן פותחות בשם
// האירוע — האורח יודע ממי ההודעה לפני שהוא רואה קישור.
//
// קישור הקסם הוא "צפייה ועדכון" בלי סטטוס: הוא פותח את ההזמנה האישית, ושם
// האורח מאשר/מבטל, משנה כמות ובוחר מנה. קישור עם ?s=1 היה מאשר הגעה כבר
// בלחיצה, וזה לא מה שההודעה מבטיחה.
//
// ההודעה נבנית כמערך שורות שמחובר ב-"\n" ולא כמחרוזת אחת עם שבירות בקוד:
// כך אין רווחים נגררים, ופורמט אוטומטי לא יכול לשנות את הטקסט. שורה ריקה =
// "". כוכביות = הדגשה בוואטסאפ. קישור וואטסאפ נבנה רק דרך
// buildWhatsAppSendUrl, שמקודד את הטקסט.

// event_date נשמר כ-"YYYY-MM-DD". new Date("2026-12-24") הוא חצות UTC, ובאזור
// זמן שלילי זה היה יוצא יום קודם — לכן התאריך נבנה מקומית מהרכיבים.
export const formatEventDate = (eventDate) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(eventDate || ""));
  if (!match) return "";
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString("he-IL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

// קישור שליחה עם טקסט מוכן. מכוון: api.whatsapp.com/send ולא wa.me.
// wa.me מפנה (302) ל-api.whatsapp.com ובדרך מקלקל אימוג'י: תו של 4 בתים
// כמו 💍 (%F0%9F%92%8D) יוצא מההפניה כ-%EF%BF%BD — סימן השאלה "�". הקידוד
// שלנו תקין; הפנייה ישירה ליעד של ההפניה פשוט מדלגת על השלב שמקלקל.
// בלי טלפון וואטסאפ פותח בחירת איש קשר (שיתוף ההזמנה הכללית).
export const buildWhatsAppSendUrl = (waPhone, text) => {
  const phone = waPhone ? `phone=${waPhone}&` : "";
  return `https://api.whatsapp.com/send?${phone}text=${encodeURIComponent(text)}`;
};

const clean = (value) => String(value ?? "").trim();

// "דני" | "דני ורותי" | "דני, רותי ויוסי"
const joinHebrewNames = (names) => {
  const list = names.map(clean).filter(Boolean);
  if (list.length <= 1) return list[0] || "";
  return `${list.slice(0, -1).join(", ")} ו${list[list.length - 1]}`;
};

// שורת הזיהוי, ואחריה פרטי האירוע. כל שורת פרט נשמטת כשאין לה ערך, בלי
// להשאיר שורה ריקה או "**" יתום.
const buildHeader = (event) => {
  const title = clean(event?.name);
  const schedule = event?.design_config?.schedule;
  const date = formatEventDate(event?.event_date);
  const location = clean(event?.location);
  const reception = getScheduleTime(schedule, "קבלת פנים");
  const chuppah = getScheduleTime(schedule, "חופה");

  const details = [
    date && `📅 *${date}*`,
    location && `📍 *${location}*`,
    reception && `🥂 קבלת פנים: *${reception}*`,
    chuppah && `✨ חופה וקידושין: *${chuppah}*`,
  ].filter(Boolean);

  return {
    senderLine: title ? `💍 *${title}*` : "💍 *הזמנה לאירוע שלנו*",
    details,
  };
};

// event: { name, event_date, location, design_config }
// guest: האורח (או החבר הראשון בחבורה) — ממנו נבנה הקישור.
// groupNames: שמות כל בני החבורה לפנייה; ברירת המחדל — שם האורח.
// magicUrl: אופציונלי; בלעדיו נבנה מ-origin + guest.id.
export const buildMagicLinkMessage = ({
  event,
  guest,
  groupNames,
  magicUrl,
  origin,
}) => {
  const { senderLine, details } = buildHeader(event);
  const names = joinHebrewNames(
    groupNames?.length ? groupNames : [guest?.guest_name],
  );
  const url = magicUrl || buildRsvpLink(origin, guest.id);

  return [
    senderLine,
    "",
    names ? `היי ${names}! ✨` : "היי! ✨",
    "האירוע מתקרב בצעדי ענק ואנחנו מתרגשים לחגוג איתכם!",
    ...(details.length ? ["", ...details] : []),
    "",
    "✅ *אישור ההגעה שלכם כבר מעודכן אצלנו במערכת והכל מסודר!*",
    "הקישור האישי מיועד *רק במידה ויש שינוי* (ביטול, עדכון כמות אורחים או העדפת מנה) או לאישור סופי.",
    "*לא חל שינוי? אין צורך למלא דבר — אנחנו מחשיבים אתכם כמגיעים כרגיל 😊*",
    "",
    "💌 *לצפייה בהזמנה האישית ועדכון פרטים לחצו כאן:*",
    url,
    "",
    "מחכים לראותכם ברחבה! 🥂💃🕺",
  ].join("\n");
};

// הודעת תודה אחרי האירוע, עם הקישור היחיד לגלריה הדיגיטלית (/album/<id>):
// שם האורח מעלה תמונות, משאיר ברכה ורואה את כל הרגעים.
// event: { id, name }. albumUrl: אופציונלי; בלעדיו נבנה מ-origin + event.id.
export const buildGalleryThankYouMessage = ({ event, albumUrl, origin }) => {
  const eventName = clean(event?.name);
  const galleryUrl = albumUrl || buildAlbumLink(origin, event.id);
  // בלי שם אירוע "ב${eventName}" היה יוצא "ב —"; אז "באירוע שלנו".
  const inEvent = eventName ? `ב${eventName}` : "באירוע שלנו";

  return [
    "היי לכולם! ❤️",
    `תודה ענקית שבאתם לחגוג ולשמוח איתנו ${inEvent} — היה פשוט בלתי נשכח!`,
    "",
    "אם צילמתם תמונות מהאירוע, נשמח ממש שתעלו אותן לאלבום המשותף שלנו (ואפשר גם להשאיר לנו ברכה קטנה בדרך 😊), ומשם תוכלו להיכנס לגלריה הדיגיטלית המלאה של כל התמונות מהערב:",
    galleryUrl,
  ].join("\n");
};

// event: { id, name, event_date, location, design_config }
// inviteUrl: אופציונלי; בלעדיו נבנה מ-origin + event.id.
export const buildGeneralInviteMessage = ({ event, inviteUrl, origin }) => {
  const { senderLine, details } = buildHeader(event);
  const url = inviteUrl || buildInviteLink(origin, event.id);

  return [
    senderLine,
    "",
    "שמחים ומתרגשים להזמין אתכם לחגוג איתנו! 🥂",
    ...(details.length ? ["", ...details] : []),
    "",
    "💌 *לצפייה בהזמנה ולאישור הגעה לחצו כאן:*",
    url,
    "",
    "מחכים לראותכם ברחבה! 💃🕺",
  ].join("\n");
};
