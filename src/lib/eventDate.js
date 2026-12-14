// תאריך האירוע לתצוגה בדף הבית של האורח.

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
