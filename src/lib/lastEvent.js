import { safeGetItem, safeSetItem } from "./safeStorage";
import { isValidUUIDv4 } from "../utils/deviceId";

// האירוע האחרון שהאורח פתח. משמש כשהכתובת איבדה את ?event= — דפדפן בטלפון
// שטוען מחדש את הלשונית אחרי פתיחת המצלמה, או קישור ישן — כדי להחזיר את האורח
// לאירוע שלו במקום ספינר אינסופי או מבוי סתום.
const KEY = "last_event_id";

export const rememberEvent = (eventId) => {
  if (isValidUUIDv4(eventId)) safeSetItem(KEY, eventId);
};

export const getLastEventId = () => {
  const id = safeGetItem(KEY);
  return id && isValidUUIDv4(id) ? id : null;
};
