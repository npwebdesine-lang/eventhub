// תאריך, ניווט ויומן לאירוע — משותף לדף הבית של האורח ולהזמנה.

// event_date הוא עמודת date ("2026-12-17"). new Date("2026-12-17") מפרש אותו
// כחצות UTC, ובאזור זמן שלילי זה כבר היום הקודם; לכן מפרקים לתאריך מקומי.
export const parseEventDate = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ""));
  if (!match) {
    const fallback = new Date(value);
    return Number.isNaN(fallback.getTime()) ? null : fallback;
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
};

// "יום חמישי, 17 בדצמבר 2026"
export const formatEventDate = (value) => {
  const date = parseEventDate(value);
  return date
    ? date.toLocaleDateString("he-IL", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";
};

export const wazeUrl = (location) =>
  `https://waze.com/ul?q=${encodeURIComponent(location)}&navigate=yes`;

export const googleMapsUrl = (location) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`;

const pad = (n) => String(n).padStart(2, "0");
const icsDate = (d) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const icsDateTime = (d) =>
  `${icsDate(d)}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
// RFC 5545: פסיק, נקודה-פסיק, לוכסן הפוך ושורה חדשה מסומנים בלוכסן.
const icsText = (value) =>
  String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/[,;]/g, (c) => `\\${c}`)
    .replace(/\r?\n/g, "\\n");

const EVENT_HOURS = 5;

/**
 * קובץ .ics לאירוע. startTime ("HH:MM", השלב הראשון בלוח הזמנים) הופך אותו
 * לאירוע בשעה מקומית ("floating" — לפי השעון של המכשיר, כמו שעה בהזמנה);
 * בלעדיו זה אירוע של יום שלם.
 */
export const buildEventIcs = ({ id, name, eventDate, startTime, location, url }) => {
  const day = parseEventDate(eventDate);
  if (!day) return null;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Eventick//HE",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${id || icsDate(day)}@eventick`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "")}`,
  ];
  const time = /^(\d{2}):(\d{2})$/.exec(startTime || "");
  if (time) {
    const start = new Date(day);
    start.setHours(Number(time[1]), Number(time[2]), 0, 0);
    const end = new Date(start.getTime() + EVENT_HOURS * 60 * 60 * 1000);
    lines.push(`DTSTART:${icsDateTime(start)}`, `DTEND:${icsDateTime(end)}`);
  } else {
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    lines.push(
      `DTSTART;VALUE=DATE:${icsDate(day)}`,
      `DTEND;VALUE=DATE:${icsDate(next)}`,
    );
  }
  lines.push(`SUMMARY:${icsText(name)}`);
  if (location) lines.push(`LOCATION:${icsText(location)}`);
  if (url) lines.push(`URL:${icsText(url)}`, `DESCRIPTION:${icsText(url)}`);
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.join("\r\n");
};

// מוריד את הקובץ; בטלפון מערכת ההפעלה מציעה להוסיף אותו ליומן.
export const downloadEventIcs = (event) => {
  const ics = buildEventIcs(event);
  if (!ics) return false;
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = "event.ics";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
  return true;
};
