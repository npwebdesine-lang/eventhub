// ייבוא רשימת מוזמנים מקובץ Excel / CSV / Google Sheets, עבור השליחה
// החצי-אוטומטית בוואטסאפ.

import { findColumn, readSheetMatrix } from "./spreadsheet.js";

const NAME_HEADERS = [
  "שם",
  "שםמלא",
  "שםהאורח",
  "שםאורח",
  "שםהמוזמן",
  "אורח",
  "מוזמן",
  "name",
  "fullname",
  "guest",
  "guestname",
];

const PHONE_HEADERS = [
  "טלפון",
  "נייד",
  "מספר",
  "מספרטלפון",
  "מספרנייד",
  "טלפוןנייד",
  "פלאפון",
  "סלולרי",
  "phone",
  "mobile",
  "cell",
  "phonenumber",
  "tel",
];

const COUNT_HEADERS = [
  "כמות",
  "מספראורחים",
  "כמותאורחים",
  "אורחים",
  "count",
  "guests",
  "guestscount",
  "quantity",
];

// עבר ל-lib/phone.js (בלי תלויות, כדי שדף ההזמנה ישתמש בו בלי קוד הגיליונות).
// מיוצא מכאן הלאה כדי שהקוראים הקיימים לא ישתנו.
import { normalizeIsraeliPhone } from "./phone.js";
export { normalizeIsraeliPhone };

/**
 * מפענח קובץ מוזמנים. לא זורק על תוכן פגום — שורה בעייתית מסומנת ב-issues.
 */
export async function parseGuestFile(file) {
  const { matrix, sheetName } = await readSheetMatrix(file);

  const headerRow = matrix[0] || [];
  let nameIndex = findColumn(headerRow, NAME_HEADERS);
  let phoneIndex = findColumn(headerRow, PHONE_HEADERS);
  const countIndex = findColumn(headerRow, COUNT_HEADERS);
  const headerDetected = nameIndex !== -1 && phoneIndex !== -1;

  // בלי כותרות מזוהות: עמודה ראשונה = שם, שנייה = טלפון, וכל השורות נתונים.
  if (!headerDetected) {
    nameIndex = 0;
    phoneIndex = 1;
  }

  const dataRows = headerDetected ? matrix.slice(1) : matrix;

  return {
    sheetName,
    headerDetected,
    rows: dataRows
      .map((row, index) => {
        const name = String(row?.[nameIndex] ?? "").trim();
        const rawPhone = String(row?.[phoneIndex] ?? "").trim();
        const phone = normalizeIsraeliPhone(rawPhone);

        // תא ריק פירושו "לא צוין" ולכן 1, לא 0: Number("") הוא 0 ועובר את
        // בדיקת התקינות, מה שהיה רושם את האורח עם אפס מקומות.
        let guestsCount = 1;
        if (countIndex !== -1) {
          const rawCount = String(row?.[countIndex] ?? "").trim();
          if (rawCount) {
            const parsed = Number(rawCount);
            if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 20) {
              guestsCount = parsed;
            }
          }
        }

        const issues = [];
        if (!name) issues.push("missing_name");
        else if (name.length > 100) issues.push("name_too_long");
        // טלפון חסר אינו פוסל: אפשר לשמור את האורח ולהעתיק לו את ההודעה ידנית.
        if (rawPhone && !phone) issues.push("invalid_phone");

        return {
          rowNumber: index + (headerDetected ? 2 : 1),
          name,
          rawPhone,
          phone,
          guestsCount,
          issues,
        };
      })
      .filter((row) => row.name || row.rawPhone),
  };
}

// שורה נשמרת אם יש לה שם ואין טלפון שגוי. טלפון ריק מותר.
export const isValidGuestRow = (row) => row.issues.length === 0;
