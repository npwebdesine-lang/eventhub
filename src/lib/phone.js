// נרמול טלפון ישראלי. קובץ נפרד ובלי תלויות, כדי שדף ההזמנה יוכל להשתמש בו
// בלי למשוך את קוד הגיליונות של guestImport.js (שמייצא אותו הלאה).

/**
 * מנרמל טלפון ישראלי לפורמט שוואטסאפ מצפה לו: ספרות בלבד עם קידומת 972.
 * מחזיר null אם לא נשאר מספר סביר — הקורא מסמן את השורה במקום להמציא ערך.
 *
 *   050-123-4567   -> 972501234567
 *   +972 50 1234567 -> 972501234567
 *   0501234567     -> 972501234567
 */
export const normalizeIsraeliPhone = (raw) => {
  let digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return null;

  // 00972... — קידומת חיוג בינלאומית בכתיב הישן
  if (digits.startsWith("00")) digits = digits.slice(2);

  if (digits.startsWith("972")) {
    // 9720501234567 — קידומת בינלאומית שנשאר אחריה 0 מקומי
    const rest = digits.slice(3).replace(/^0+/, "");
    digits = `972${rest}`;
  } else if (digits.startsWith("0")) {
    digits = `972${digits.slice(1)}`;
  } else if (digits.length >= 8 && digits.length <= 10) {
    // מספר מקומי בלי 0 מוביל
    digits = `972${digits}`;
  }

  // 972 + 8..12 ספרות. חוסם גם מחרוזות ארוכות מדי שלא יעברו את ה-check
  // constraint על העמודה (7-15 תווים).
  if (!/^972\d{8,11}$/.test(digits)) return null;
  return digits;
};
