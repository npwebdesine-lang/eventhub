import React from "react";
import { Lock, LockOpen } from "lucide-react";
import { formatRsvpDeadline, isRsvpClosed } from "../lib/rsvpDeadline";

// תג "פתוח / נסגר" לאישורי ההגעה — בכרטיס ה-RSVP בהגדרות האירוע ובכותרת
// רשימת המוזמנים.
export default function RsvpStatusBadge({ deadline, className = "" }) {
  const closed = isRsvpClosed(deadline);
  const label = closed
    ? "אישורי הגעה נעולים"
    : deadline
      ? `פתוח עד ${formatRsvpDeadline(deadline)}`
      : "פתוח · ללא מועד סגירה";
  const Icon = closed ? Lock : LockOpen;
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${
        closed
          ? "bg-rose-100 text-rose-800"
          : "bg-emerald-100 text-emerald-800"
      } ${className}`}
    >
      <Icon size={13} aria-hidden="true" />
      {label}
    </span>
  );
}
