// הורדת כל גלריית האירוע כ-ZIP, בצד הלקוח.
//
// * כל השורות של photos, לא רק העמודים שנטענו במסך (PostgREST מחזיר עד 1000
//   בכל בקשה, ולכן עוברים בעמודים).
// * קובץ שנכשל (נמחק מה-storage, תקלת רשת) מדולג ונספר — הוא לא מפיל את כל
//   ה-ZIP.
// * בלי דחיסה (STORE): התמונות כבר JPEG דחוס והסרטונים MP4, ודחיסה נוספת רק
//   מאטה את הדפדפן.
// * jszip ו-file-saver נטענים רק כשלוחצים, כדי לא להגדיל את הטעינה של המסך.

import { supabase } from "./supabase";

const PAGE = 1000;
const CONCURRENCY = 4;

// שם קובץ בטוח בכל מערכת: בלי תווים אסורים ובלי תווי בקרה. עברית נשארת.
export const safeFileName = (value, fallback = "file") => {
  const clean = String(value ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 60)
    .trim();
  return clean || fallback;
};

const extensionOf = (row) => {
  const fromUrl = /\.([a-z0-9]{2,5})(?:\?|#|$)/i.exec(row.image_url || "")?.[1];
  if (fromUrl) return fromUrl.toLowerCase();
  return row.media_type === "video" ? "mp4" : "jpg";
};

export const countGalleryMedia = async (eventId) => {
  const { count, error } = await supabase
    .from("photos")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId);
  if (error) throw error;
  return count || 0;
};

const fetchAllMedia = async (eventId) => {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("photos")
      .select("id, image_url, guest_name, media_type, created_at")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE) return rows;
  }
};

/**
 * @param {object} args
 * @param {string} args.eventId
 * @param {string} args.eventName
 * @param {(p: {done: number, total: number}) => void} [args.onProgress]
 * @returns {Promise<{total: number, added: number, failed: number}>}
 */
export const downloadGalleryZip = async ({ eventId, eventName, onProgress }) => {
  const [{ default: JSZip }, { saveAs }, rows] = await Promise.all([
    import("jszip"),
    import("file-saver"),
    fetchAllMedia(eventId),
  ]);

  const total = rows.length;
  if (total === 0) return { total, added: 0, failed: 0 };

  const zip = new JSZip();
  const pad = String(total).length;
  let done = 0;
  let added = 0;
  let failed = 0;
  onProgress?.({ done, total });

  // מספר רץ לפי סדר הצילום, ואז שם הצלם: "001_דני כהן.jpg".
  const fetchOne = async (row, index) => {
    try {
      const res = await fetch(row.image_url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const name = `${String(index + 1).padStart(pad, "0")}_${safeFileName(
        row.guest_name,
        "אורח",
      )}.${extensionOf(row)}`;
      zip.file(name, blob, { date: new Date(row.created_at) });
      added += 1;
    } catch (error) {
      console.warn("Skipping gallery file", row.id, error);
      failed += 1;
    } finally {
      done += 1;
      onProgress?.({ done, total });
    }
  };

  let next = 0;
  const worker = async () => {
    while (next < total) {
      const index = next++;
      await fetchOne(rows[index], index);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, total) }, worker),
  );

  if (added > 0) {
    const content = await zip.generateAsync({
      type: "blob",
      compression: "STORE",
    });
    saveAs(content, `${safeFileName(eventName, "event")}-gallery.zip`);
  }
  return { total, added, failed };
};
