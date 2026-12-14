// התאמת שמות בהושבה — אותו כלל כמו find_guest_seating ב-DB:
// רווחים מקוצצים ומכווצים, אותיות קטנות, ומקף ארוך (– —) נקרא כ-"-".
// "הילה אביעד" תואם שורה ששמה בדיוק כזה, או שורה שזה החלק שלפני המקף בה
// ("הילה אביעד – אוהד ושרון אביעד"): המקף מפריד בין שם האורח להערה שמבדילה
// בין שני אורחים באותו שם.

const DASHES = /[–—]/g;

export const normalizeSeatName = (name) =>
  String(name ?? "")
    .replace(DASHES, "-")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

export const seatBaseName = (name) =>
  normalizeSeatName(name)
    .replace(/\s-\s.*$/, "")
    .trim();

const hasNote = (name) => normalizeSeatName(name) !== seatBaseName(name);

// "שם - 14" / "שם – 14" / "שם, 14" / "שם 14" בכל שורה. שורה בלי מספר בסוף
// מדולגת, כמו קודם. שולחן משולב ("1+2", "1 + 2") נשמר כמו בייבוא מקובץ —
// בלי הרווחים, כדי ש-"1 + 2" ו-"1+2" יהיו אותו שולחן.
const PASTE_LINE = /^(.*?)[\s,\-–—]*(\d+(?:\s*\+\s*\d+)*)\s*$/;
export const parseSeatingPaste = (text) =>
  String(text ?? "")
    .split("\n")
    .map((line) => line.trim().match(PASTE_LINE))
    .filter((match) => match && match[1].trim())
    .map((match) => ({
      name: match[1].trim(),
      tableNumber: match[2].replace(/\s+/g, ""),
    }));

/**
 * מתכנן ייבוא הושבה מול השורות הקיימות, בלי לכתוב כלום.
 * existing: [{ id, guest_name, table_number }] — בסדר התצוגה.
 * incoming: [{ name, tableNumber }] — בסדר הקובץ/ההדבקה.
 *
 * כל שורה קיימת נתפסת פעם אחת לכל היותר, ולכן שתי שורות "הילה אביעד - 14"
 * ו-"הילה אביעד - 3" מתחלקות בין שתי ההילות במקום לדרוס את אותה שורה פעמיים.
 * קודם נתפסות שורות שכבר יושבות בשולחן המבוקש (ייבוא חוזר של אותו קובץ לא
 * מזיז אף אחד), ורק אחר כך השאר — לפי הסדר. התאמה מדויקת קודמת להתאמה לפי
 * החלק שלפני המקף, וזו נבדקת רק כשבשם המיובא עצמו אין הערה.
 * שורה מיובאת שלא נמצאה לה שורה פנויה — נוספת.
 */
export function planSeatingAssignments(existing, incoming) {
  const rows = (existing || []).map((row) => ({
    row,
    norm: normalizeSeatName(row.guest_name),
    base: seatBaseName(row.guest_name),
  }));
  const claimed = new Set();

  const candidatesFor = (item) => {
    const norm = normalizeSeatName(item.name);
    const exact = rows.filter((r) => r.norm === norm);
    const byBase = hasNote(item.name)
      ? []
      : rows.filter((r) => r.norm !== norm && r.base === norm);
    return [...exact, ...byBase].filter((r) => !claimed.has(r.row.id));
  };

  const items = (incoming || []).map((item) => ({ item, match: null }));

  // מעבר 1: מי שכבר יושב בשולחן המבוקש נשאר במקומו.
  items.forEach((entry) => {
    const same = candidatesFor(entry.item).find(
      (r) =>
        String(r.row.table_number).trim() ===
        String(entry.item.tableNumber).trim(),
    );
    if (same) {
      claimed.add(same.row.id);
      entry.match = same.row;
    }
  });

  // מעבר 2: השאר לפי הסדר, אל השורה הפנויה הראשונה שמתאימה.
  items.forEach((entry) => {
    if (entry.match) return;
    const next = candidatesFor(entry.item)[0];
    if (next) {
      claimed.add(next.row.id);
      entry.match = next.row;
    }
  });

  const toInsert = [];
  const toUpdate = [];
  let unchanged = 0;
  items.forEach(({ item, match }) => {
    if (!match) {
      toInsert.push({ guest_name: item.name, table_number: item.tableNumber });
    } else if (
      String(match.table_number).trim() !== String(item.tableNumber).trim()
    ) {
      toUpdate.push({ id: match.id, table_number: item.tableNumber });
    } else {
      unchanged += 1;
    }
  });
  return { toInsert, toUpdate, unchanged };
}
