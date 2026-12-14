// מועד סגירת אישורי הגעה (events.rsvp_deadline, timestamptz).
//
// NULL = אין הגבלה. אחרי המועד כל ה-RPC של האורח נדחים בשרת עם 'RSVP_CLOSED'
// (מיגרציה 20261214150000_rsvp_deadline) — הבדיקה כאן היא רק כדי שהדף יציג
// את המצב הסגור מיד, בלי לחכות שאורח ילחץ "שמור".
//
// הזמנים מוצגים ומוזנים תמיד בשעון ישראל, לא בשעון של הדפדפן: בעלי האירוע
// שמגדירים "18:00" מתכוונים ל-18:00 בישראל גם כשהם מחוץ לארץ.

import { normalizeIsraeliPhone } from "./phone";
import { buildWhatsAppSendUrl } from "./rsvpMessage";

export const ISRAEL_TZ = "Asia/Jerusalem";
export const RSVP_CLOSED_CODE = "RSVP_CLOSED";

const deadlineMs = (deadline) => {
  if (!deadline) return null;
  const ms = new Date(deadline).getTime();
  return Number.isNaN(ms) ? null : ms;
};

export const isRsvpClosed = (deadline, now = Date.now()) => {
  const ms = deadlineMs(deadline);
  return ms !== null && now > ms;
};

// כמה זמן עד הסגירה (ms), או null כשאין מועד או שהוא כבר עבר.
export const msUntilRsvpClose = (deadline, now = Date.now()) => {
  const ms = deadlineMs(deadline);
  return ms === null || now > ms ? null : ms - now;
};

export const isRsvpClosedError = (error) =>
  String(error?.message || "").includes(RSVP_CLOSED_CODE);

const israelParts = (date) =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: ISRAEL_TZ,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );

// ההפרש בין שעון ישראל ל-UTC ברגע נתון (כולל שעון קיץ).
const israelOffsetMs = (date) => {
  const p = israelParts(date);
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
};

// timestamptz -> "YYYY-MM-DDTHH:mm" לשדה datetime-local, בשעון ישראל.
export const toIsraelInputValue = (deadline) => {
  const ms = deadlineMs(deadline);
  if (ms === null) return "";
  const p = israelParts(new Date(ms));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};

// "YYYY-MM-DDTHH:mm" (שעון ישראל) -> ISO ב-UTC, או null לשדה ריק/לא תקין.
// שני מעברים: ההפרש נמדד שוב ברגע שהתקבל, כך שמועד ליד מעבר שעון קיץ/חורף
// לא זז בשעה.
export const fromIsraelInputValue = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value || "");
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let ms = wall - israelOffsetMs(new Date(wall));
  ms = wall - israelOffsetMs(new Date(ms));
  return new Date(ms).toISOString();
};

// "יום ראשון, 20 בדצמבר 2026 בשעה 18:00"
export const formatRsvpDeadline = (deadline) => {
  const ms = deadlineMs(deadline);
  if (ms === null) return "";
  const date = new Date(ms);
  const day = date.toLocaleDateString("he-IL", {
    timeZone: ISRAEL_TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const time = date.toLocaleTimeString("he-IL", {
    timeZone: ISRAEL_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return `${day} בשעה ${time}`;
};

// קישור וואטסאפ לבעלי השמחה (design_config.contact_phone), או null כשאין
// מספר תקין — ואז הדף מציג את ההודעה בלי כפתור.
export const contactWhatsAppUrl = (contactPhone, guestName) => {
  const phone = normalizeIsraeliPhone(contactPhone);
  if (!phone) return null;
  const greeting = guestName ? `היי, כאן ${guestName}.` : "היי,";
  return buildWhatsAppSendUrl(
    phone,
    `${greeting} אישורי ההגעה המקוונים כבר נסגרו ורציתי לעדכן שינוי ברגע האחרון:`,
  );
};
