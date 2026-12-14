import Modal from "./Modal";
import { clayButtonStyle } from "../lib/clay";

/**
 * אישור לפני פעולה שקשה להחזיר (הסרת אורח, "לא אגיע", יציאה בלי שמירה).
 * חלון בעיצוב האפליקציה במקום window.confirm — שנראה כמו הודעת מערכת זרה
 * בטלפון ונחסם בחלק מהדפדפנים שבתוך אפליקציות.
 *
 * dialog: { title, body, confirmLabel, cancelLabel, danger, onConfirm } | null
 * מתרנדר אחרי הגיליון שמתחתיו ב-DOM, ולכן נפתח מעליו (אותו z-index).
 */
export default function ConfirmDialog({ dialog, onClose, primaryColor }) {
  const confirm = () => {
    onClose();
    dialog?.onConfirm?.();
  };
  return (
    <Modal
      open={Boolean(dialog)}
      onClose={onClose}
      title={dialog?.title}
      size="sm"
      variant="sheet"
      hideClose
    >
      {dialog?.body && (
        <p className="text-slate-600 font-medium leading-relaxed text-center mb-5">
          {dialog.body}
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 min-h-12 rounded-full font-bold text-slate-600 bg-clay-chip shadow-clay-md active:shadow-clay-pressed transition-all"
        >
          {dialog?.cancelLabel || "ביטול"}
        </button>
        <button
          type="button"
          onClick={confirm}
          className="flex-1 min-h-12 rounded-full font-bold text-white transition-all active:scale-[0.97]"
          style={
            dialog?.danger
              ? { backgroundColor: "#b4234a", boxShadow: "inset 2px 2px 4px rgba(255,255,255,0.25), inset -2px -2px 4px rgba(0,0,0,0.15)" }
              : clayButtonStyle(primaryColor)
          }
        >
          {dialog?.confirmLabel || "אישור"}
        </button>
      </div>
    </Modal>
  );
}
