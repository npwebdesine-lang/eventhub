// העלאת תמונה של אורח לגלריית האירוע — אותם כללים כמו ב-modules/Photos.jsx,
// שנאכפים בשרת:
//   * נתיב ב-storage חייב להתאים ל-policy event_assets_photos_insert:
//     photos/photo_<event uuid>_<ספרות>_<8 hex>.jpg
//   * guest_id חייב להיות מזהה המכשיר (photos_insert_own: guest_id = device_id())
//   * עד 10 תמונות לאורח לאירוע (טריגר check_photo_limit → photo_limit_exceeded)
// העלאת סרטונים כבויה גם ב-Photos.jsx (ENABLE_VIDEO_UPLOAD), ולכן כאן רק תמונות.

import { supabase } from "./supabase";
import { compressImage, isAllowedImageType } from "./imageUtils";

export const MAX_PHOTOS_PER_GUEST = 10;
export const MAX_PHOTO_FILE_MB = 15;
export const PHOTO_COLUMNS = "id, image_url, guest_name, created_at, media_type";

export const isUploadablePhoto = (file) =>
  isAllowedImageType(file) && file.size <= MAX_PHOTO_FILE_MB * 1024 * 1024;

export const isPhotoLimitError = (error) =>
  String(error?.message || "").includes("photo_limit_exceeded");

export const countMyPhotos = async (eventId, guestId) => {
  const { count, error } = await supabase
    .from("photos")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId)
    .eq("guest_id", guestId)
    .eq("media_type", "image");
  if (error) throw error;
  return count || 0;
};

// מעלה תמונה אחת ומחזיר את השורה החדשה מ-photos.
export const uploadGuestPhoto = async ({ eventId, guestId, guestName, file }) => {
  const path = `photos/photo_${eventId}_${Date.now()}_${crypto
    .randomUUID()
    .slice(0, 8)}.jpg`;
  const body = await compressImage(file, { maxWidth: 1200, quality: 0.82 });

  const { error: uploadError } = await supabase.storage
    .from("event-assets")
    .upload(path, body, {
      cacheControl: "3600",
      upsert: false,
      contentType: "image/jpeg",
    });
  if (uploadError) throw uploadError;

  const imageUrl = supabase.storage.from("event-assets").getPublicUrl(path)
    .data.publicUrl;

  const { data, error } = await supabase
    .from("photos")
    .insert([
      {
        event_id: eventId,
        guest_id: guestId,
        guest_name: (guestName || "").trim() || "אורח",
        image_url: imageUrl,
        media_type: "image",
      },
    ])
    .select(PHOTO_COLUMNS)
    .single();
  if (error) throw error;
  return data;
};
