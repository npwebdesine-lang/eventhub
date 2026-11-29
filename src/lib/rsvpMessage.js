import { getScheduleTime } from "./eventSchedule";
import { buildInviteLink, buildRsvpLink } from "./rsvpLink";

// הודעות וואטסאפ שבעלי השמחה שולחים לאורחים:
//   buildMagicLinkMessage    — קישור קסם אישי /r/<code>, לאורח אחד או לחבורה
//                              (אז guest הוא החבר הראשון, וה-RPC rsvp_guest_group
//                              טוען דרכו את כל מי שחולק את הטלפון).
//   buildGeneralInviteMessage — קישור ההזמנה הכללי /i/<code> מהדשבורד.
//
// ההודעה נשלחת לרוב ממספר שלא שמור אצל האורח, ולכן שתיהן:
//   1. פותחות בשם האירוע — האורח יודע ממי ההודעה לפני שהוא רואה קישור.
//   2. מסבירות מה לעשות כשהקישור לא לחיץ: וואטסאפ משבית קישורים ממספר לא
//      שמור עד שעונים להודעה.
//   3. מציעות קוד אירוע (events.short_code) למי שלא רוצה ללחוץ על קישור —
//      מוזן במסך הכניסה של האתר (ScanQR). בלי קוד השורה נשמטת.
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

// הקוד שהאורחים מזינים במסך הכניסה (ScanQR מחפש לפי events.short_code).
const getGuestCode = (event) => clean(event?.short_code);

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

// מה שבא מיד אחרי הקישור: פתרון לקישור לא לחיץ, וקוד אירוע כשיש.
const buildLinkFallbacks = (event) => {
  const guestCode = getGuestCode(event);
  return [
    "",
    '💡 *הקישור לא לחיץ?* (קורה בוואטסאפ כשהמספר לא שמור אצלכם) — פשוט השיבו להודעה במילה *"מזל טוב"* והקישור ייפתח מיד!',
    ...(guestCode
      ? [
          "",
          `🔑 *מעדיפים לא ללחוץ על קישורים?* היכנסו לאתר Eventick והזינו קוד אירוע: *${guestCode}*`,
        ]
      : []),
  ];
};

// event: { name, event_date, location, short_code, design_config }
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
    "זו ההזדמנות לוודא שהכל מעודכן אצלנו (אישור הגעה, כמות אורחים או העדפת מנה) — וגם להיכנס להזמנה האישית שלכם:",
    "",
    "💌 *לצפייה בהזמנה האישית ועדכון פרטים לחצו כאן:*",
    url,
    ...buildLinkFallbacks(event),
    "",
    "מחכים לראותכם ברחבה! 🥂💃🕺",
  ].join("\n");
};

// event: { id, name, event_date, location, short_code, design_config }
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
    ...buildLinkFallbacks(event),
    "",
    "מחכים לראותכם ברחבה! 💃🕺",
  ].join("\n");
};
