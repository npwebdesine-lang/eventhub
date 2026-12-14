import React, { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import {
  DEFAULT_DIETARY,
  DIETARY_OPTIONS,
  PRIMARY_DIETARY_OPTIONS,
  UNDER_5_DIETARY,
} from "../lib/dietary";
import { isValidUUIDv4 } from "../utils/deviceId";
import {
  Loader2,
  CalendarHeart,
  Clock,
  Car,
  PartyPopper,
  Briefcase,
  CheckCircle2,
  X,
  Send,
  AlertTriangle,
  Users,
  UserPlus,
  Save,
  Navigation,
  MapPin,
  Heart,
  Wine,
  Gift,
  Lock,
  MessageCircle,
} from "lucide-react";
import {
  contactWhatsAppUrl,
  formatRsvpDeadline,
  isRsvpClosed,
  isRsvpClosedError,
  msUntilRsvpClose,
} from "../lib/rsvpDeadline";
import BitGiftModal from "../components/BitGiftModal";
import { getGiftOptions, giftTitle } from "../lib/bitGift";
import gsap from "gsap";
import { accentOn } from "../lib/colors";
import { useToast } from "../components/Toast";
import { useModalBehavior } from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { rememberEvent } from "../lib/lastEvent";
import {
  CLAY_FIELD,
  CLAY_RAISED,
  DEFAULT_PRIMARY,
  clayButtonStyle,
  clayHeroStyle,
} from "../lib/clay";
import { useEventBackdrop } from "../lib/useEventBackdrop";
import InviteCountdown from "../components/InviteCountdown";
import { getEventSchedule } from "../lib/eventSchedule";

// שלב ייעודי ל"קישור קסם" (?guest_id=). 1-4 נשארים הזרימה העצמאית הקיימת.
const RSVP_STEP_GUEST = 0;
const MAGIC_STATUSES = ["confirmed", "canceled"];

// אדם אחד = שורה אחת. מוזמן שיובא עם כמות (למשל "דוד כהן, 2") נושא את
// הכמות על השורה שלו, אבל בקישור הקסם בני הלוויה נרשמים בשמם, כל אחד בשורה
// משלו. לכן אישור דרך הקישור מאפס את guests_count של השורה ל-1; בלי זה
// "2" מהייבוא ועוד שורה לבן הזוג היו נספרים כ-3 מנות.
const MAGIC_CONFIRMED_COUNT = 1;

const PARTICLE_SIZES = [18, 26, 12, 22, 15, 28];

const PHONE_PATTERN = /^[0-9+\-\s]{7,15}$/; // זהה ל-check constraint על event_guests

// ה-RPC זורק raise exception; PostgREST מחזיר את הטקסט בתוך message.
const RSVP_ERROR_COPY = {
  invalid_guest_name: "השם חייב להכיל בין תו אחד ל-100 תווים.",
  invalid_phone: "מספר הטלפון אינו תקין.",
  invalid_guests_count: "מספר האורחים חייב להיות בין 0 ל-20.",
  invalid_under_5_count: "מספר הילדים עד גיל 5 חייב להיות בין 0 ל-20.",
  invalid_dietary: "העדפת התזונה אינה תקינה.",
  invalid_status: "סטטוס ההגעה אינו תקין.",
  event_not_found: "האירוע לא נמצא.",
  primary_has_no_phone:
    "אי אפשר להוסיף אורחים להזמנה בלי מספר טלפון. פנו לבעלי האירוע.",
  // השרת דוחה כל עדכון אחרי events.rsvp_deadline (ראו lib/rsvpDeadline.js).
  RSVP_CLOSED: "אישורי ההגעה לאירוע נסגרו לעדכון מקוון 🔒",
  network: "שגיאה בשמירת אישור ההגעה",
};

const rsvpErrorCode = (error) => {
  const message = error?.message || "";
  return (
    Object.keys(RSVP_ERROR_COPY).find((code) => message.includes(code)) ||
    "network"
  );
};

// שורת המיקום — הכתובת עצמה ולא רק כפתור הניווט. עד עכשיו האורח היה צריך
// ללחוץ על "נווט לאירוע" רק כדי לגלות איפה זה.
//
// מחזיר null כשאין מיקום, ולכן כל קורא אחראי גם למרווח התחתון שלו — ראו
// המרווח המותנה על שורת התאריך, כדי שהפריסה לא תתכווץ כשאין כתובת.
const LocationLine = ({
  location,
  primaryColor,
  size = "md",
  className = "",
}) => {
  const text = (location || "").trim();
  if (!text) return null;
  const isSmall = size === "sm";
  return (
    <div
      className={`flex items-center justify-center gap-2 ${className}`}
      title={text}
    >
      <span
        className={`grid place-items-center rounded-full shrink-0 bg-clay-well shadow-[inset_2px_2px_5px_rgba(0,0,0,0.08),inset_-2px_-2px_5px_rgba(255,255,255,0.85)] ${
          isSmall ? "w-6 h-6" : "w-7 h-7"
        }`}
      >
        <MapPin
          size={isSmall ? 12 : 14}
          style={{ color: accentOn(primaryColor) }}
          aria-hidden="true"
        />
      </span>
      <span
        className={`font-medium text-clay-muted ${isSmall ? "text-sm" : "text-base"}`}
      >
        {text}
      </span>
    </div>
  );
};

// אייקון לפי התווית: ההזמנה העברית סטנדרטית מספיק כדי לזהות את שני השלבים
// הנפוצים; כל שלב אחר מקבל שעון.
const scheduleIcon = (label) => {
  if (label.includes("חופה")) return Heart;
  if (label.includes("קבלת פנים")) return Wine;
  return Clock;
};

// לוח הזמנים (design_config.schedule). "cards": כרטיסי חימר זה לצד זה בעמוד
// ההזמנה. "compact": שורת גלולות קטנה בתוך גיליון קישור הקסם. מחזיר null
// כשאין לוח זמנים, כך שאירועים בלי שעות נראים בדיוק כמו קודם.
const EventSchedule = ({
  items,
  primaryColor,
  variant = "cards",
  className = "",
}) => {
  if (!items.length) return null;
  const accent = accentOn(primaryColor);

  if (variant === "compact") {
    return (
      <ul
        className={`flex flex-wrap justify-center gap-2 ${className}`}
        aria-label="לוח זמנים"
      >
        {items.map((item) => (
          <li
            key={item.label}
            className="flex items-center gap-1.5 rounded-full bg-clay-well shadow-clay-inset px-3.5 py-1.5 text-sm whitespace-nowrap"
          >
            <span className="font-bold text-clay-muted">{item.label}</span>
            <span
              className="font-black tabular-nums"
              style={{ color: accent }}
              dir="ltr"
            >
              {item.time}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ul
      className={`flex justify-center gap-3 ${className}`}
      aria-label="לוח זמנים"
    >
      {items.map((item) => {
        const Icon = scheduleIcon(item.label);
        return (
          <li
            key={item.label}
            className="flex-1 min-w-0 max-w-[11rem] flex flex-col items-center gap-1 rounded-clay-field bg-clay-chip shadow-clay-md px-3 py-4"
          >
            <span className="w-9 h-9 rounded-full flex items-center justify-center bg-clay-well shadow-clay-inset mb-1">
              <Icon size={18} style={{ color: accent }} aria-hidden="true" />
            </span>
            <span className="text-xs font-bold text-clay-muted truncate max-w-full">
              {item.label}
            </span>
            <span
              className="text-2xl font-black text-slate-700 tabular-nums leading-none"
              dir="ltr"
            >
              {item.time}
            </span>
          </li>
        );
      })}
    </ul>
  );
};

// בורר העדפת תזונה — משמש גם בכרטיס קישור הקסם וגם לכל אורח בזרימה העצמאית.
// compact=true מקטין לשורת גלולות צרה שמתאימה מתחת לשדה שם.
// options: הנרשם עצמו מקבל PRIMARY_DIETARY_OPTIONS (בלי "מתחת לגיל 5");
// אורחים שנוספו מקבלים את הרשימה המלאה.
const DietaryPicker = ({
  options = DIETARY_OPTIONS,
  value,
  onChange,
  primaryColor,
  disabled,
  compact,
}) => (
  <div
    role="group"
    aria-label="העדפת תזונה"
    className={`flex flex-wrap gap-2 ${compact ? "" : "justify-center"}`}
  >
    {options.map((option) => {
      const active = (value || DEFAULT_DIETARY) === option.value;
      return (
        <button
          key={option.value}
          type="button"
          disabled={disabled}
          aria-pressed={active}
          onClick={() => onChange(option.value)}
          className={`flex items-center gap-1.5 rounded-full font-bold transition-all disabled:opacity-50 ${
            compact ? "min-h-11 px-3.5 text-xs" : "min-h-11 px-4 text-sm"
          } ${
            active
              ? "text-white active:scale-95"
              : "text-clay-muted bg-clay-well shadow-clay-inset"
          }`}
          style={active ? clayButtonStyle(primaryColor) : undefined}
        >
          <span aria-hidden="true">{option.emoji}</span>
          {option.label}
        </button>
      );
    })}
  </div>
);

// ילדים מתחת לגיל 5 מגיעים אבל אינם מנה בתשלום. אין להם מונה נפרד: הם
// נוספים בכפתור "הוסף אורח" כמו כל אורח, עם העדפת התזונה "ילדים מתחת לגיל 5
// (ללא מנה)" (UNDER_5_DIETARY). ה-DB גוזר מזה את הספירה — ראו lib/dietary.js.

// השלב היחיד של הזרימה העצמאית לפני השליחה: טופס אחד עם כל בני החבורה.
const RSVP_STEP_FORM = 1;
const RSVP_STEP_DUPLICATES = 3;
const RSVP_STEP_SUCCESS = 4;
// מסך האישור אחרי "שמור" בקישור קסם.
const RSVP_STEP_MAGIC_DONE = 5;

// תואם לתקרה של rsvp_self_register (עד 20 שורות לחבורה).
const MAX_PARTY = 20;

const newGuestDraft = (key) => ({ key, name: "", dietary: DEFAULT_DIETARY });

// בן חבורה בטיוטת קישור הקסם: savedDietary הוא מה שבשרת (null לאורח שעוד לא
// נשמר — id: null), כדי לדעת ב"שמור" מה השתנה.
const toDraftCompanion = (companion) => ({
  ...companion,
  key: companion.id,
  dietary: companion.dietary ?? DEFAULT_DIETARY,
  savedDietary: companion.dietary ?? DEFAULT_DIETARY,
});

const ADD_GUEST_BUTTON =
  "w-full min-h-12 rounded-full flex items-center justify-center gap-2 font-bold text-slate-600 bg-clay-chip shadow-clay-md active:shadow-clay-pressed transition-all disabled:opacity-40";

// "רוצים לפנק במתנה ב-bit?" — מוצג רק כשלאירוע יש קישור bit או PayBox תקין
// (getGiftOptions) ומודול המתנה דולק (design_config.gift_enabled), כך
// שאירועים בלי קישור או עם מודול כבוי נראים בדיוק כמו קודם. ספק אחד:
// בשמו ובצבעו; שניהם: "רוצים לפנק במתנה לזוג?".
const BitGiftButton = ({ gifts, onClick, className = "" }) => {
  const providers = Object.values(gifts || {});
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center justify-center gap-2 font-bold py-4 rounded-full text-sm transition-all active:scale-95 text-clay-ink ${CLAY_RAISED} active:shadow-clay-pressed ${className}`}
    >
      <span
        className="w-8 h-8 rounded-full flex items-center justify-center text-white shrink-0"
        style={{ backgroundColor: providers[0]?.accent }}
      >
        <Gift size={15} />
      </span>
      רוצים לפנק ב{giftTitle(gifts)}? 🎁
    </button>
  );
};

// כפתורי פעולה משותפים (Moved outside to prevent re-mounting)
const ActionButtons = ({
  theme,
  active_modules,
  location,
  id,
  primaryColor,
  onOpenRsvp,
  isMagic,
  navigate,
  bitGift,
  onOpenGift,
  rsvpClosed,
}) => {
  const isLight = theme === "light";
  return (
    <div
      className="fade-up-item mt-8 pt-8 border-t border-opacity-20 space-y-4 relative z-20"
      style={{ borderColor: isLight ? "#00000022" : "#ffffff22" }}
    >
      {active_modules?.rsvp !== false &&
        (rsvpClosed ? (
          // אחרי מועד הסגירה: כפתור אחד שפותח את כרטיס הסטטוס (תשובה שמורה +
          // פנייה לבעלי השמחה) במקום כפתורי העריכה.
          <button
            type="button"
            onClick={() => onOpenRsvp(false)}
            className={`w-full flex items-center justify-center gap-2 font-bold py-4 rounded-full text-base text-slate-600 transition-all active:scale-[0.97] ${CLAY_RAISED} active:shadow-clay-pressed`}
          >
            <Lock size={18} aria-hidden="true" />
            {isMagic ? "אישור ההגעה שלי" : "אישורי ההגעה נסגרו"}
          </button>
        ) : isMagic ? (
          // קישור קסם ישן (?guest_id=): הגיליון האישי כבר מציג את שתי
          // האפשרויות, ולכן נשאר כפתור אחד.
          <button
            onClick={() => onOpenRsvp(false)}
            className="w-full flex items-center justify-center gap-3 text-white font-black py-4 rounded-full text-lg active:scale-[0.97] transition-transform"
            style={clayButtonStyle(primaryColor)}
          >
            <CheckCircle2 size={24} /> אישור הגעה (RSVP)
          </button>
        ) : (
          // שתי תשובות כבר במסך הראשון: מי שלא מגיע רואה מיד איפה ללחוץ,
          // ולא צריך לגלות את האפשרות מתוך טופס אישור ההגעה.
          // flex-wrap: זה לצד זה, ובכרטיס הצר של תבנית "corporate" בטלפון
          // קטן — אחד מעל השני ברוחב מלא, במקום תווית שנשברת לשתי שורות.
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onOpenRsvp(false)}
              className="grow basis-32 whitespace-nowrap flex items-center justify-center text-white font-black py-4 px-2.5 rounded-full text-base sm:text-lg active:scale-[0.97] transition-transform"
              style={clayButtonStyle(primaryColor)}
            >
              מגיעים בשמחה ✅
            </button>
            <button
              type="button"
              onClick={() => onOpenRsvp(true)}
              className={`grow basis-32 whitespace-nowrap flex items-center justify-center font-bold py-4 px-2.5 rounded-full text-base sm:text-lg text-slate-600 transition-all active:scale-[0.97] ${CLAY_RAISED} active:shadow-clay-pressed`}
            >
              לא אוכל להגיע ❌
            </button>
          </div>
        ))}
      {bitGift && <BitGiftButton gifts={bitGift} onClick={onOpenGift} />}
      <div className="flex flex-col md:flex-row gap-3">
        {location && (
          <a
            href={`https://waze.com/ul?q=${encodeURIComponent(location)}&navigate=yes`}
            target="_blank"
            rel="noopener noreferrer"
            className={`flex-1 flex items-center justify-center gap-2 font-bold py-4 rounded-full text-sm transition-all active:scale-95 text-clay-ink ${CLAY_RAISED} active:shadow-clay-pressed`}
            title={`ניווט אל: ${location}`}
          >
            <span
              className="w-8 h-8 rounded-full flex items-center justify-center text-white shrink-0"
              style={clayButtonStyle(DEFAULT_PRIMARY)}
            >
              <Navigation size={15} />
            </span>
            נווט לאירוע
          </a>
        )}
        {active_modules?.rideshare && (
          <button
            onClick={() => navigate(`/rideshare?event=${id}`)}
            className={`flex-1 flex items-center justify-center gap-2 font-bold py-4 rounded-full text-sm transition-all active:scale-95 text-clay-ink ${CLAY_RAISED} active:shadow-clay-pressed`}
          >
            <span
              className="w-8 h-8 rounded-full flex items-center justify-center text-white shrink-0"
              style={clayButtonStyle("#cf9a8c")}
            >
              <Car size={15} />
            </span>
            לוח טרמפים
          </button>
        )}
      </div>
    </div>
  );
};

const STATUS_COPY = {
  confirmed: "מגיע/ה ✓",
  canceled: "לא מגיע/ה",
  pending: "טרם התקבלה תשובה",
};

// אחרי מועד הסגירה (events.rsvp_deadline) הכרטיס הזה מחליף את כל טופס
// האישור: מה שרשום בשרת (לא הטיוטה) ודרך ישירה לבעלי השמחה. guest ו-party
// ריקים בקישור הכללי — אז מוצגת רק ההודעה.
const RsvpClosedCard = ({
  guest,
  party,
  deadline,
  contactUrl,
  primaryColor,
  onClose,
  bitGift,
  onOpenGift,
}) => {
  const people = guest ? [guest, ...party] : [];
  const coming = people.filter((person) => person.status === "confirmed");
  // שורה מיובאת יכולה לשאת כמות (למשל 2) — סופרים אותה כמו בצד המנהל.
  const headcount = coming.reduce(
    (sum, person) => sum + Math.max(person.guests_count ?? 1, 1),
    0,
  );
  return (
    <div className="step-anim pt-4 text-center" role="status">
      <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 bg-clay-well shadow-clay-inset-deep">
        <Lock size={28} style={{ color: accentOn(primaryColor) }} />
      </div>
      {guest && (
        <p className="text-lg font-black text-slate-700 mb-1">
          היי {guest.guest_name},
        </p>
      )}
      <h2 className="text-xl font-black text-slate-700 mb-1">
        אישורי ההגעה לאירוע נסגרו לעדכון מקוון 🔒
      </h2>
      {/* רק מועד שבאמת עבר: כשהשרת נעל מוקדם יותר ("נעל עכשיו" אחרי שהדף
          נטען), המועד שבדף עדיין עתידי ו"נסגרו ב..." היה שקרי. */}
      {isRsvpClosed(deadline) && (
        <p className="text-xs font-bold text-clay-muted mb-5">
          נסגרו ב{formatRsvpDeadline(deadline)}
        </p>
      )}

      {guest && (
        <div className="rounded-clay-field p-4 mb-5 bg-clay-well shadow-clay-inset text-right">
          <p className="text-xs font-bold text-clay-muted mb-2">
            מה שרשום אצלנו
          </p>
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-slate-700">הסטטוס שלך</span>
            <span
              className="font-black"
              style={{
                color:
                  guest.status === "confirmed"
                    ? accentOn(primaryColor)
                    : undefined,
              }}
            >
              {STATUS_COPY[guest.status] || STATUS_COPY.pending}
            </span>
          </div>
          {headcount > 0 && (
            <>
              <div className="flex items-center justify-between gap-2 mt-2">
                <span className="font-bold text-slate-700">מגיעים</span>
                <span className="font-black tabular-nums">{headcount}</span>
              </div>
              <p className="mt-2 text-sm text-clay-muted">
                {coming.map((person) => person.guest_name).join(" · ")}
              </p>
            </>
          )}
        </div>
      )}

      <p className="text-sm font-medium text-slate-600 mb-3">
        לשינויים דחופים של הרגע האחרון, ניתן לפנות ישירות לבעלי השמחה
        {contactUrl ? ":" : "."}
      </p>
      {contactUrl && (
        <a
          href={contactUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full flex items-center justify-center gap-2 text-white font-black py-4 rounded-full text-base active:scale-[0.97] transition-transform"
          style={clayButtonStyle("#25a35a")}
        >
          <MessageCircle size={20} aria-hidden="true" />
          שליחת הודעה בוואטסאפ
        </a>
      )}
      <button
        type="button"
        onClick={onClose}
        className="mt-3 w-full text-slate-600 font-bold py-4 rounded-full transition-all bg-clay-chip shadow-clay-md active:shadow-clay-pressed"
      >
        סגירה
      </button>
      {bitGift && (
        <BitGiftButton gifts={bitGift} onClick={onOpenGift} className="mt-4" />
      )}
    </div>
  );
};

const Invite = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [eventData, setEventData] = useState(null);
  useEventBackdrop(eventData?.design_config?.colors?.background);
  const [loading, setLoading] = useState(true);

  // ----------------------------------------
  // RSVP States (Multi-step Form)
  // ----------------------------------------
  const [showRsvp, setShowRsvp] = useState(false);
  const [rsvpStep, setRsvpStep] = useState(1);
  // אדם אחד = שורה אחת = העדפת תזונה אחת. הראשון ברשימה הוא הנרשם עצמו,
  // והשאר נוספים בכפתור "הוסף אורח". לכל אורח key יציב (ולא האינדקס), כדי
  // שהסרת אורח מאמצע הרשימה לא תעביר את מה שהוקלד אצל השכן לכרטיס אחר.
  const guestKeyRef = useRef(1);
  const [guests, setGuests] = useState(() => [newGuestDraft(0)]);
  // הערה אחת לכל החבורה — נשמרת על השורה של הנרשם הראשי.
  const [rsvpNotes, setRsvpNotes] = useState("");
  const [submitterPhone, setSubmitterPhone] = useState("");
  // "לא אגיע" בקישור הכללי: רק שם והערה. נשמר כ-canceled — אותו ערך שקישור
  // הקסם כותב — כך שהמנהל רואה אותו ב"ביטלו" ולא צריך לרדוף אחריו.
  const [rsvpDeclining, setRsvpDeclining] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [duplicateWarnings, setDuplicateWarnings] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // ----------------------------------------
  // Magic link: /invite/:id?guest_id=<uuid>
  // ----------------------------------------
  const magicGuestId = searchParams.get("guest_id");
  const magicStatusHint = searchParams.get("status");
  // magicGuest ו-magicSavedCompanions הם מה שבשרת. כל השאר (magicStatus,
  // magicDietary, magicNotes, magicCompanions, removedCompanionIds) הוא טיוטה
  // מקומית: לחיצה על צ'יפ או הסרת אורח לא שולחת כלום, ורק "שמור" כותב —
  // ורק את מה שהשתנה.
  const [magicGuest, setMagicGuest] = useState(null);
  const [magicStatus, setMagicStatus] = useState(null);
  // שאר בני החבורה — שורות אמיתיות ב-event_guests שחולקות את אותו טלפון.
  const [magicSavedCompanions, setMagicSavedCompanions] = useState([]);
  const [magicCompanions, setMagicCompanions] = useState([]);
  const [removedCompanionIds, setRemovedCompanionIds] = useState([]);
  const companionKeyRef = useRef(1);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [newCompanionName, setNewCompanionName] = useState("");
  const [newCompanionDietary, setNewCompanionDietary] =
    useState(DEFAULT_DIETARY);
  // טופס המשנה של "הוסף אורח" — נפתח בלחיצה ונסגר אחרי שמירה או ביטול.
  const [companionDraftOpen, setCompanionDraftOpen] = useState(false);
  const [magicNotes, setMagicNotes] = useState("");
  const [magicDietary, setMagicDietary] = useState(DEFAULT_DIETARY);
  const [magicSaving, setMagicSaving] = useState(false);

  // סגירת אישורי ההגעה: לפי events.rsvp_deadline, או כשהשרת כבר דחה עדכון
  // עם RSVP_CLOSED (למשל שעון מכשיר שמפגר אחרי השרת).
  const [rsvpClosedByServer, setRsvpClosedByServer] = useState(false);
  // מרנדר מחדש ברגע הסגירה, כך שדף שנשאר פתוח ננעל בלי רענון.
  const [, setDeadlineTick] = useState(0);
  const rsvpDeadline = eventData?.rsvp_deadline ?? null;
  const rsvpClosed = rsvpClosedByServer || isRsvpClosed(rsvpDeadline);

  useEffect(() => {
    const ms = msUntilRsvpClose(rsvpDeadline);
    // setTimeout נשבר מעל ~24.8 ימים (2^31-1 ms); דף לא נשאר פתוח כל כך הרבה.
    if (ms === null || ms > 2 ** 31 - 1) return;
    const timer = setTimeout(() => setDeadlineTick((n) => n + 1), ms + 1000);
    return () => clearTimeout(timer);
  }, [rsvpDeadline]);

  // Refs לאנימציות רקע
  const bgDecor1 = useRef(null);
  const bgDecor2 = useRef(null);


  useEffect(() => {
    let isMounted = true;
    const fetchEvent = async () => {
      try {
        const { data, error } = await supabase
          .from("events")
          // רק מה שהדף מציג — בלי owner_id/short_code שאין לאורח סיבה לקבל.
          .select(
            "id, name, event_date, location, design_config, active_modules, rsvp_deadline",
          )
          .eq("id", id)
          .single();
        if (error) throw error;
        if (isMounted) setEventData(data);
        rememberEvent(data?.id);
      } catch (error) {
        console.error(error);
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    if (id) fetchEvent();
    return () => {
      isMounted = false;
    };
  }, [id]);

  // זיהוי אורח מקישור קסם. anon לא יכול לקרוא את event_guests ישירות (אין לו
  // policy), ולכן הקריאה עוברת דרך ה-RPC rsvp_guest_lookup — read-only, כך
  // שנחיתה על הדף לא יוצרת תשובה ולא מזיזה responded_at.
  useEffect(() => {
    if (!magicGuestId || !isValidUUIDv4(magicGuestId)) return;
    let isMounted = true;

    (async () => {
      try {
        // rsvp_guest_group מחזיר את כל בני החבורה (אותו טלפון), כי כל אדם
        // הוא שורה נפרדת עם ההעדפה שלו. is_self מסמן את מי שהקישור שייך לו.
        const { data, error } = await supabase.rpc("rsvp_guest_group", {
          p_guest_id: magicGuestId,
        });
        if (error) throw error;
        const rows = Array.isArray(data) ? data : [];
        const row = rows.find((entry) => entry.is_self) || rows[0];
        // מזהה לא מוכר, או אורח ששייך לאירוע אחר — נפילה שקטה לזרימה העצמאית
        // במקום לפנות לאדם הלא נכון בשמו.
        if (!isMounted || !row || row.event_id !== id) return;

        // ההודעה בוואטסאפ מבטיחה "לאישור / לביטול" בלחיצה אחת, ולכן status
        // שמגיע ב-URL מוחל מיד. הקישור הקצר (/r/<code>?s=1) מגיע לכאן דרך
        // RsvpLink.jsx, שמתרגם אותו לפרמטרים האלה.
        //
        // אישור דרך קישור קסם מאפס את guests_count של השורה ל-1 (ראו
        // MAGIC_CONFIRMED_COUNT). לכן קישור "לאישור" מוחל גם כשהסטטוס כבר
        // confirmed אבל המונה עדיין גדול מ-1 — למשל מוזמן שיובא עם כמות 2
        // וסומן כמאושר ידנית על ידי המנהל.
        const confirming = magicStatusHint === "confirmed";
        let finalRow = row;
        if (
          MAGIC_STATUSES.includes(magicStatusHint) &&
          (row.status !== magicStatusHint ||
            (confirming && row.guests_count !== MAGIC_CONFIRMED_COUNT))
        ) {
          const { data: applied, error: applyError } = await supabase.rpc(
            "rsvp_respond",
            {
              p_guest_id: magicGuestId,
              p_status: magicStatusHint,
              p_guests_count: confirming ? MAGIC_CONFIRMED_COUNT : null,
              p_notes: null,
              p_dietary: null,
            },
          );
          if (!isMounted) return;
          if (!applyError) {
            finalRow = (Array.isArray(applied) ? applied[0] : applied) || row;
          } else if (isRsvpClosedError(applyError)) {
            // קישור "לאישור/לביטול" שנלחץ אחרי הסגירה: לא נשמר כלום, והגיליון
            // נפתח על כרטיס הסטטוס עם התשובה השמורה.
            setRsvpClosedByServer(true);
          }
        }

        loadMagicDraft(
          finalRow,
          rows.filter((entry) => !entry.is_self),
        );
        setShowRsvp(true);
        setRsvpStep(RSVP_STEP_GUEST);
      } catch (error) {
        console.error(error);
        // גם כאן: שקט, והזרימה העצמאית נשארת זמינה.
      }
    })();

    return () => {
      isMounted = false;
    };
    // loadMagicDraft רק מעדכן state; הוספתו כתלות הייתה מריצה את הטעינה (ואת
    // ה-status מה-URL) מחדש בכל רינדור.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [magicGuestId, magicStatusHint, id]);

  // --- קסם האנימציות של GSAP ---
  useEffect(() => {
    if (loading || !eventData) return;

    const template = eventData.design_config?.invite_template || "modern";
    // Collect every tween so the infinite (repeat: -1) background loops are
    // killed on unmount / template change instead of running forever.
    const tweens = [];

    // אנימציית כניסה משותפת לכל התבניות (Fade Up Stagger)
    tweens.push(
      gsap.fromTo(
        ".fade-up-item",
        { y: 40, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 1,
          stagger: 0.1,
          ease: "power3.out",
          delay: 0.1,
        },
      ),
    );

    // אנימציות רקע ייחודיות לכל תבנית
    if (template === "modern") {
      tweens.push(
        gsap.to([bgDecor1.current, bgDecor2.current], {
          x: "random(-60, 60)",
          y: "random(-60, 60)",
          scale: "random(0.8, 1.2)",
          duration: "random(4, 8)",
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        }),
      );
    } else if (template === "elegant") {
      tweens.push(
        gsap.to(".elegant-particle", {
          y: "random(-80, 80)",
          x: "random(-40, 40)",
          scale: "random(0.6, 1.4)",
          opacity: "random(0.1, 0.4)",
          duration: "random(4, 9)",
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
          stagger: { amount: 2, from: "random" },
        }),
        gsap.to(".pulse-ring", {
          scale: 1.05,
          opacity: 0.4,
          duration: 2,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        }),
      );
    } else if (template === "corporate") {
      tweens.push(
        gsap.to(bgDecor1.current, {
          rotation: 360,
          duration: 60,
          repeat: -1,
          ease: "linear",
        }),
      );
    }

    return () => tweens.forEach((t) => t.kill());
  }, [loading, eventData]);

  useEffect(() => {
    if (showRsvp)
      gsap.fromTo(
        ".step-anim",
        { opacity: 0, x: 20 },
        { opacity: 1, x: 0, duration: 0.4, ease: "power2.out" },
      );
  }, [rsvpStep, showRsvp]);

  // טעינת מצב השרת לטיוטה — בכניסה מהקישור, ובחזרה בלי שמירה.
  const loadMagicDraft = (row, companions) => {
    setMagicGuest(row);
    setMagicStatus(row.status);
    setMagicNotes(row.notes ?? "");
    setMagicDietary(row.dietary ?? DEFAULT_DIETARY);
    setMagicSavedCompanions(companions);
    setMagicCompanions(companions.map(toDraftCompanion));
    setRemovedCompanionIds([]);
    closeCompanionDraft();
  };

  const closeCompanionDraft = () => {
    setCompanionDraftOpen(false);
    setNewCompanionName("");
    setNewCompanionDietary(DEFAULT_DIETARY);
  };

  const magicConfirmed = magicStatus === "confirmed";

  // אורח שהוקלד בטופס המשנה ולא נוסף — "שמור" מוסיף אותו, כמו קודם.
  const typedCompanion = () =>
    magicConfirmed && companionDraftOpen && newCompanionName.trim()
      ? {
          key: `new-${companionKeyRef.current++}`,
          id: null,
          guest_name: newCompanionName.trim(),
          dietary: newCompanionDietary,
          savedDietary: null,
          status: "confirmed",
          is_self: false,
        }
      : null;

  // מה ישתנה בשרת אם נלחץ "שמור". אורחים חדשים ושינויי תזונה של בני חבורה
  // נשלחים רק במצב "מגיע/ה" — כמו שהטופס מציג אותם רק אז.
  const primaryDirty = Boolean(
    magicGuest &&
      (magicStatus !== magicGuest.status ||
        magicDietary !== (magicGuest.dietary ?? DEFAULT_DIETARY) ||
        magicNotes.trim() !== (magicGuest.notes ?? "").trim() ||
        (magicConfirmed &&
          (magicGuest.guests_count ?? 1) !== MAGIC_CONFIRMED_COUNT)),
  );
  const companionsDirty = (companions) =>
    removedCompanionIds.length > 0 ||
    (magicConfirmed &&
      companions.some((c) => !c.id || c.dietary !== c.savedDietary));
  const magicDirty =
    primaryDirty ||
    companionsDirty(magicCompanions) ||
    Boolean(magicConfirmed && companionDraftOpen && newCompanionName.trim());

  // "הוסף" בטופס המשנה: האורח נכנס לטיוטה ונשמר עם "שמור".
  const addCompanion = () => {
    const companion = typedCompanion();
    if (!companion) {
      showToast("אנא הזינו שם", "warning");
      return;
    }
    setMagicCompanions((prev) => [...prev, companion]);
    closeCompanionDraft();
  };

  const requestRemoveCompanion = (companion) => {
    setConfirmDialog({
      title: `להסיר את ${companion.guest_name}?`,
      body: companion.id
        ? "ההסרה תישמר כשתלחצו \"שמור\"."
        : "האורח עוד לא נשמר, והוא פשוט יוסר מהרשימה.",
      confirmLabel: "הסרה",
      danger: true,
      onConfirm: () => {
        setMagicCompanions((prev) =>
          prev.filter((c) => c.key !== companion.key),
        );
        if (companion.id) {
          setRemovedCompanionIds((prev) => [...prev, companion.id]);
        }
      },
    });
  };

  const changeCompanionDietary = (companion, value) =>
    setMagicCompanions((prev) =>
      prev.map((c) => (c.key === companion.key ? { ...c, dietary: value } : c)),
    );

  const firstRow = (data) => (Array.isArray(data) ? data[0] : data) || null;

  // כותב לשרת רק את מה שהשתנה, לפי הסדר: השורה הראשית (קודם, כי הוספת בן
  // לוויה דורשת שורה ראשית מאושרת), הסרות, הוספות, ותזונה של בני חבורה.
  // כשלב נכשל עוצרים; מה שכבר נשמר נשאר שמור, והשאר נשאר בטיוטה לניסיון חוזר.
  const performMagicSave = async (companionsDraft) => {
    setMagicSaving(true);
    let row = magicGuest;
    let saved = magicSavedCompanions;
    let draft = companionsDraft;
    let removed = removedCompanionIds;
    let ok = false;
    try {
      if (primaryDirty) {
        const { data, error } = await supabase.rpc("rsvp_respond", {
          p_guest_id: magicGuestId,
          p_status: magicStatus,
          // שורה מאושרת היא תמיד אדם אחד (MAGIC_CONFIRMED_COUNT). בביטול
          // נשלח null, שמשאיר את הכמות הקיימת (coalesce ב-RPC).
          p_guests_count: magicConfirmed ? MAGIC_CONFIRMED_COUNT : null,
          p_notes: magicNotes.trim() || null,
          p_dietary: magicDietary,
        });
        if (error) throw error;
        row = firstRow(data) || {
          ...row,
          status: magicStatus,
          notes: magicNotes.trim() || null,
          dietary: magicDietary,
        };
      }

      for (const companionId of removedCompanionIds) {
        const { error } = await supabase.rpc("rsvp_remove_companion", {
          p_primary_guest_id: magicGuestId,
          p_companion_id: companionId,
        });
        if (error) throw error;
        saved = saved.filter((c) => c.id !== companionId);
        removed = removed.filter((cid) => cid !== companionId);
      }

      if (magicConfirmed) {
        for (const companion of draft.filter((c) => !c.id)) {
          const { data, error } = await supabase.rpc("rsvp_add_companion", {
            p_primary_guest_id: magicGuestId,
            p_guest_name: companion.guest_name,
            p_dietary: companion.dietary,
          });
          if (error) throw error;
          const added = {
            id: data,
            guest_name: companion.guest_name,
            dietary: companion.dietary,
            status: row.status ?? "confirmed",
            guests_count: 1,
            is_self: false,
          };
          saved = [...saved, added];
          draft = draft.map((c) =>
            c.key === companion.key
              ? { ...c, id: data, savedDietary: c.dietary }
              : c,
          );
        }

        for (const companion of draft.filter(
          (c) => c.id && c.dietary !== c.savedDietary,
        )) {
          const { error } = await supabase.rpc("rsvp_respond", {
            p_guest_id: companion.id,
            p_status: companion.status ?? "confirmed",
            p_guests_count: null,
            p_notes: null,
            p_dietary: companion.dietary,
          });
          if (error) throw error;
          saved = saved.map((c) =>
            c.id === companion.id ? { ...c, dietary: companion.dietary } : c,
          );
          draft = draft.map((c) =>
            c.key === companion.key ? { ...c, savedDietary: c.dietary } : c,
          );
        }
      }
      ok = true;
    } catch (err) {
      console.error("Magic RSVP error:", err);
      // הדף היה פתוח לפני הסגירה: הגיליון עובר לכרטיס הסטטוס, שמציג את מה
      // שבאמת נשמר (row/saved כאן מתעדכנים גם אם חלק מהשלבים כבר עברו).
      if (isRsvpClosedError(err)) setRsvpClosedByServer(true);
      showToast(RSVP_ERROR_COPY[rsvpErrorCode(err)], "error");
    } finally {
      if (row !== magicGuest) {
        setMagicGuest(row);
        setMagicNotes(row.notes ?? "");
        setMagicDietary(row.dietary ?? DEFAULT_DIETARY);
      }
      setMagicSavedCompanions(saved);
      setMagicCompanions(draft);
      setRemovedCompanionIds(removed);
      setMagicSaving(false);
    }
    if (ok) {
      showToast("נשמר בהצלחה ✓", "success");
      setRsvpStep(RSVP_STEP_MAGIC_DONE);
    }
  };

  // "שמור": הדבר היחיד בגיליון שכותב לשרת. בלי שינויים — אין קריאה לשרת
  // (ו-responded_at לא זז), רק אישור. "לא אגיע" חדש מקבל אישור לפני השליחה.
  const magicSaveInFlight = useRef(false);
  const handleMagicSave = async () => {
    if (!MAGIC_STATUSES.includes(magicStatus)) return;
    if (magicSaveInFlight.current || magicSaving) return;

    let companions = magicCompanions;
    const typed = typedCompanion();
    if (typed) {
      companions = [...companions, typed];
      setMagicCompanions(companions);
      closeCompanionDraft();
    }

    if (!primaryDirty && !companionsDirty(companions)) {
      showToast("נשמר בהצלחה ✓", "success");
      setRsvpStep(RSVP_STEP_MAGIC_DONE);
      return;
    }

    const save = async () => {
      magicSaveInFlight.current = true;
      try {
        await performMagicSave(companions);
      } finally {
        magicSaveInFlight.current = false;
      }
    };

    if (magicStatus === "canceled" && magicGuest?.status !== "canceled") {
      setConfirmDialog({
        title: "לעדכן שלא תגיעו?",
        body: "נעדכן את בעלי השמחה שלא תוכלו להגיע. אפשר לשנות את זה אחר כך דרך אותו קישור.",
        confirmLabel: "כן, לא אגיע",
        danger: true,
        onConfirm: save,
      });
      return;
    }
    await save();
  };

  // סגירת הגיליון (✕, Escape, לחיצה על הרקע). בקישור קסם עם שינויים שלא
  // נשמרו שואלים קודם; יציאה מחזירה את הטיוטה למצב השמור.
  const requestCloseRsvp = () => {
    if (confirmDialog || giftOpen) return;
    // אחרי הסגירה אין מה לשמור: טיוטה שנשארה פתוחה חוזרת בשקט למצב השמור.
    if (rsvpClosed) {
      if (magicGuest) loadMagicDraft(magicGuest, magicSavedCompanions);
      setShowRsvp(false);
      return;
    }
    if (rsvpStep === RSVP_STEP_GUEST && magicGuest && magicDirty) {
      setConfirmDialog({
        title: "לצאת בלי לשמור?",
        body: "השינויים שעשיתם עוד לא נשמרו.",
        confirmLabel: "יציאה בלי שמירה",
        cancelLabel: "חזרה לטופס",
        danger: true,
        onConfirm: () => {
          loadMagicDraft(magicGuest, magicSavedCompanions);
          setShowRsvp(false);
        },
      });
      return;
    }
    setShowRsvp(false);
  };

  // נעילת הגלילה ברקע + Escape לסגירה (כמו ✕).
  useModalBehavior({ open: showRsvp, onClose: requestCloseRsvp });

  const addGuest = () =>
    setGuests((prev) =>
      prev.length >= MAX_PARTY
        ? prev
        : [...prev, newGuestDraft(guestKeyRef.current++)],
    );

  // הנרשם עצמו (הראשון) אינו ניתן להסרה — בלעדיו אין למי לשייך את ההרשמה.
  const removeGuest = (key) =>
    setGuests((prev) =>
      prev.filter((guest, index) => index === 0 || guest.key !== key),
    );

  const updateGuest = (key, patch) =>
    setGuests((prev) =>
      prev.map((guest) => (guest.key === key ? { ...guest, ...patch } : guest)),
    );

  // שני הכפתורים במסך הראשון פותחים את אותו טופס, כל אחד במצב שלו. החלפה
  // בתוך הטופס נשארת אפשרית (מי שלחץ בטעות).
  const openRsvp = (declining) => {
    setRsvpDeclining(declining);
    setRsvpStep(magicGuest ? RSVP_STEP_GUEST : RSVP_STEP_FORM);
    setShowRsvp(true);
  };

  // ההרשמה כולה עוברת ב-RPC: ל-anon אין policy על event_guests ולכן הוא לא
  // יכול לקרוא או לכתוב אותה ישירות. שתי הפונקציות security definer מגבילות
  // אותו בדיוק לשתי הפעולות האלה.
  const handleVerifyBeforeSubmit = async (e) => {
    e.preventDefault();
    if (rsvpDeclining) {
      if (!guests[0].name.trim()) {
        showToast("אנא מלאו את השם", "warning");
        return;
      }
      // בסירוב הטלפון לא חובה, אבל אם הוזן הוא חייב להיות תקין.
      if (submitterPhone.trim() && !PHONE_PATTERN.test(submitterPhone.trim())) {
        showToast("מספר הטלפון אינו תקין", "warning");
        return;
      }
    } else {
      if (
        guests.some((guest) => !guest.name.trim()) ||
        !submitterPhone.trim()
      ) {
        showToast("אנא מלאו את כל השמות ואת מספר הטלפון", "warning");
        return;
      }
      if (!PHONE_PATTERN.test(submitterPhone.trim())) {
        showToast("מספר הטלפון אינו תקין", "warning");
        return;
      }
    }
    // סירוב עם טלפון מעדכן את הרשומה הקיימת של אותו שם+טלפון (ראו
    // rsvp_self_register), כך שאזהרת "השם כבר רשום" רק הייתה מבלבלת.
    if (rsvpDeclining && submitterPhone.trim()) {
      await executeSubmit();
      return;
    }
    setIsSubmitting(true);
    try {
      const names = rsvpDeclining
        ? [guests[0].name.trim()]
        : guests.map((guest) => guest.name.trim());
      const { data, error } = await supabase.rpc("rsvp_check_duplicates", {
        p_event_id: id,
        p_names: names,
      });
      if (error) throw error;
      if (Array.isArray(data) && data.length > 0) {
        setDuplicateWarnings(data);
        setRsvpStep(RSVP_STEP_DUPLICATES);
      } else {
        await executeSubmit();
      }
    } catch (err) {
      console.error(err);
      showToast("תקלה בבדיקת הנתונים", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  // אדם אחד = שורה אחת = העדפת תזונה אחת. ה-RPC מקבל מערך מסודר ומכניס שורה
  // לכל אדם, כולן עם אותו טלפון — הטלפון הוא מפתח הקיבוץ בצד המנהל.
  const executeSubmit = async () => {
    setIsSubmitting(true);
    try {
      // סירוב הוא אדם אחד: בלי מלווים ובלי העדפת תזונה — גם אם מולאו לפני
      // שנבחר "לא אוכל להגיע", הם נשארים בטופס ולא נשלחים. הטלפון כן נשלח
      // (אם הוזן): לפיו ה-RPC מוצא את הרשומה הקיימת ומעדכן אותה.
      const party = rsvpDeclining
        ? [{ name: guests[0].name.trim(), dietary: DEFAULT_DIETARY }]
        : guests
            .map((guest) => ({
              name: guest.name.trim(),
              dietary: guest.dietary,
            }))
            .filter((guest) => guest.name);

      const { error } = await supabase.rpc("rsvp_self_register", {
        p_event_id: id,
        p_phone: submitterPhone.trim() || null,
        p_guests: party,
        p_notes: rsvpNotes.trim() || null,
        // נשלח רק בסירוב; אישור נשען על ברירת המחדל 'confirmed' של ה-RPC.
        ...(rsvpDeclining ? { p_status: "canceled" } : {}),
      });
      if (error) throw error;

      setRsvpStep(RSVP_STEP_SUCCESS);
      setTimeout(() => {
        setShowRsvp(false);
        setRsvpStep(RSVP_STEP_FORM);
        guestKeyRef.current = 1;
        setGuests([newGuestDraft(0)]);
        setRsvpNotes("");
        setSubmitterPhone("");
        setRsvpDeclining(false);
      }, 4000);
    } catch (err) {
      console.error("Submit Error:", err);
      if (isRsvpClosedError(err)) setRsvpClosedByServer(true);
      showToast(RSVP_ERROR_COPY[rsvpErrorCode(err)], "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading)
    return (
      <div className="min-h-screen flex items-center justify-center bg-clay-gradient">
        <Loader2 className="animate-spin text-clay-muted" size={48} />
      </div>
    );
  if (!eventData)
    return (
      <div className="min-h-screen flex items-center justify-center text-clay-muted text-xl font-bold bg-clay-gradient">
        ההזמנה לא נמצאה :(
      </div>
    );

  const { name, event_date, location, design_config, active_modules } =
    eventData;
  const primaryColor = design_config?.colors?.primary || DEFAULT_PRIMARY;
  const template = design_config?.invite_template || "modern";
  const inviteImage = design_config?.invite_image;
  const schedule = getEventSchedule(design_config);
  const bitGift = getGiftOptions(design_config, id, window.location.origin);
  // הספירה לאחור מכוונת לשלב הראשון (קבלת הפנים), לא לשעה קבועה.
  const startTime = schedule[0]?.time;
  // אחרי הסגירה כל שלבי העריכה מוחלפים בכרטיס הסטטוס (null). מסך ההצלחה
  // של הרשמה שכבר עברה נשאר — היא נשמרה לפני הסגירה.
  const sheetStep =
    rsvpClosed && rsvpStep !== RSVP_STEP_SUCCESS ? null : rsvpStep;
  const contactUrl = contactWhatsAppUrl(
    design_config?.contact_phone,
    magicGuest?.guest_name,
  );

  const renderTemplate = () => {
    if (template === "elegant") {
      return (
        <div
          className="min-h-screen flex flex-col items-center p-6 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-center relative overflow-hidden bg-clay-gradient"
          dir="rtl"
        >
          {/* אנימציית רקע - חלקיקים מרחפים */}
          <div className="absolute inset-0 pointer-events-none z-0">
            {[...Array(6)].map((_, i) => (
              <div
                key={i}
                className="elegant-particle absolute rounded-full opacity-20 blur-[2px]"
                style={{
                  backgroundColor: primaryColor,
                  // גדלים קבועים: Math.random() בזמן רינדור הגריל גודל חדש
                  // בכל רינדור (כל הקלדה בטופס ה-RSVP) והחלקיקים "קפצו".
                  width: `${PARTICLE_SIZES[i]}px`,
                  height: `${PARTICLE_SIZES[i]}px`,
                  top: `${[10, 20, 70, 80, 40, 60][i]}%`,
                  left: `${[10, 80, 20, 90, 50, 70][i]}%`,
                }}
              ></div>
            ))}
          </div>

          <div className="w-full max-w-md mx-auto pt-8 pb-20 relative z-10">
            <h1
              className="fade-up-item text-4xl md:text-5xl font-serif font-bold mb-2"
              style={{ color: accentOn(primaryColor) }}
            >
              {name}
            </h1>
            <p className="fade-up-item text-clay-muted font-medium uppercase tracking-widest text-sm mb-10">
              מתרגשים להזמין אתכם
            </p>
            <div className="fade-up-item relative w-64 h-64 mx-auto mb-12">
              <div
                className="pulse-ring absolute inset-[-8px] rounded-full opacity-20"
                style={{ backgroundColor: primaryColor }}
              ></div>
              <div
                className="absolute inset-0 rounded-full border-[6px]"
                style={{ borderColor: primaryColor }}
              ></div>
              {inviteImage ? (
                <img
                  src={inviteImage}
                  className="w-full h-full object-cover rounded-full p-1 relative z-10 bg-clay-page shadow-clay"
                  alt="Event Cover"
                />
              ) : (
                <div className="w-full h-full rounded-full flex items-center justify-center p-1 relative z-10 bg-clay-well shadow-clay-inset-deep">
                  <CalendarHeart size={48} className="text-slate-300" />
                </div>
              )}
            </div>
            <InviteCountdown
              eventDate={event_date}
              startTime={startTime}
              variant="elegant"
              primaryColor={primaryColor}
            />
            <p
              className={`fade-up-item text-clay-muted font-medium ${
                location ? "mb-2" : "mb-8"
              }`}
            >
              ב- {new Date(event_date).toLocaleDateString("he-IL")}
            </p>
            <LocationLine
              location={location}
              primaryColor={primaryColor}
              className="fade-up-item mb-8"
            />
            <EventSchedule
              items={schedule}
              primaryColor={primaryColor}
              className="fade-up-item mb-8"
            />
            <ActionButtons
              theme="light"
              active_modules={active_modules}
              id={id}
              location={location}
              primaryColor={primaryColor}
              onOpenRsvp={openRsvp}
              isMagic={Boolean(magicGuest)}
              rsvpClosed={rsvpClosed}
              navigate={navigate}
              bitGift={bitGift}
              onOpenGift={() => setGiftOpen(true)}
            />
          </div>
        </div>
      );
    }

    if (template === "corporate") {
      return (
        <div
          className="min-h-screen flex flex-col items-center p-6 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-center relative overflow-hidden bg-clay-gradient"
          dir="rtl"
        >
          <div
            ref={bgDecor1}
            className="absolute -top-40 -left-40 w-96 h-96 rounded-[40%] opacity-5 pointer-events-none"
            style={{ border: `10px solid ${primaryColor}` }}
          ></div>
          <div className="w-full max-w-md mx-auto mt-12 relative z-10 pb-20">
            <div className="fade-up-item h-24 flex items-center justify-center mb-8">
              {inviteImage ? (
                <img
                  src={inviteImage}
                  className="max-h-full max-w-full object-contain"
                  alt="Company Logo"
                />
              ) : (
                <div className="w-16 h-16 rounded-clay-field flex items-center justify-center bg-clay-well shadow-clay-inset-deep">
                  <Briefcase className="text-clay-muted" size={32} />
                </div>
              )}
            </div>
            <div
              className={`fade-up-item rounded-t-[2.25rem] pt-8 pb-16 px-6 ${CLAY_RAISED}`}
              style={{ borderTop: `4px solid ${primaryColor}` }}
            >
              <p className="text-clay-muted text-sm font-bold uppercase tracking-widest mb-2">
                Countdown Until
              </p>
              <h1 className="text-3xl font-black text-slate-800 mb-2">
                {name}
              </h1>
              <p className="text-clay-muted font-medium text-sm flex justify-center items-center gap-2">
                <Clock size={16} />{" "}
                {new Date(event_date).toLocaleDateString("he-IL")}
              </p>
              <LocationLine
                location={location}
                primaryColor={primaryColor}
                size="sm"
                className="mt-2"
              />
              <EventSchedule
                items={schedule}
                primaryColor={primaryColor}
                className="mt-5"
              />
            </div>
            <div
              className="fade-up-item rounded-[2rem] -mt-8 mx-4 p-6 relative z-20"
              style={{
                ...clayHeroStyle(primaryColor),
                boxShadow:
                  "9px 9px 24px rgba(0,0,0,0.16), -7px -7px 18px rgba(255,255,255,0.55), inset 2px 2px 5px rgba(255,255,255,0.25), inset -2px -2px 5px rgba(0,0,0,0.12)",
              }}
            >
              <InviteCountdown
                eventDate={event_date}
                startTime={startTime}
                variant="corporate"
                primaryColor={primaryColor}
              />
            </div>
            <div
              className={`fade-up-item mt-8 p-6 rounded-clay relative z-30 ${CLAY_RAISED}`}
            >
              <ActionButtons
                theme="light"
                active_modules={active_modules}
                id={id}
                location={location}
                primaryColor={primaryColor}
                onOpenRsvp={openRsvp}
                isMagic={Boolean(magicGuest)}
                rsvpClosed={rsvpClosed}
                bitGift={bitGift}
                onOpenGift={() => setGiftOpen(true)}
                navigate={navigate}
              />
            </div>
          </div>
        </div>
      );
    }

    // --- תבנית מודרנית / מסיבה ---
    // המשטח החימר קבוע ובהיר; הצבע הדינמי של האירוע נשמר לאלמנטים
    const headerTextColor = "text-slate-700";
    const subTextColor = "text-clay-muted";

    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center p-6 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] relative overflow-hidden text-center bg-clay-gradient"
        dir="rtl"
      >
        {/* Blobs חיים וזזים - משתמשים בצבע ה-Primary (עדינים על משטח החימר) */}
        <div
          ref={bgDecor1}
          className="absolute top-[-10%] left-[-10%] w-96 h-96 blur-[120px] rounded-full pointer-events-none opacity-20"
          style={{ backgroundColor: primaryColor }}
        ></div>
        <div
          ref={bgDecor2}
          className="absolute bottom-[-10%] right-[-10%] w-80 h-80 blur-[100px] rounded-full pointer-events-none opacity-15"
          style={{ backgroundColor: primaryColor }}
        ></div>

        <div className="relative z-10 w-full max-w-lg mx-auto pb-20">
          <div className="fade-up-item mx-auto w-[132px] h-[132px] rounded-full flex items-center justify-center mb-8 bg-clay-page shadow-clay">
            {inviteImage ? (
              <img
                src={inviteImage}
                className="w-[104px] h-[104px] object-cover rounded-full shadow-[inset_4px_4px_9px_rgba(0,0,0,0.12)]"
                alt="Event Cover"
              />
            ) : (
              <div
                className="w-[104px] h-[104px] rounded-full flex items-center justify-center shadow-[inset_4px_4px_9px_rgba(0,0,0,0.12),inset_-4px_-4px_9px_rgba(255,255,255,0.35)]"
                style={clayHeroStyle(primaryColor)}
              >
                <PartyPopper size={40} />
              </div>
            )}
          </div>

          <div
            className={`fade-up-item mb-2 font-bold tracking-widest uppercase text-sm`}
            style={{ color: accentOn(primaryColor) }}
          >
            Save The Date
          </div>
          <h1
            className={`fade-up-item text-5xl md:text-6xl font-black ${headerTextColor} mb-6 leading-tight`}
          >
            {name}
          </h1>
          <p
            className={`fade-up-item text-xl ${subTextColor} ${
              location ? "mb-3" : schedule.length ? "mb-6" : "mb-12"
            } font-medium flex items-center justify-center gap-2`}
          >
            <Clock size={20} />{" "}
            {new Date(event_date).toLocaleDateString("he-IL")}
          </p>
          <LocationLine
            location={location}
            primaryColor={primaryColor}
            className={`fade-up-item ${schedule.length ? "mb-6" : "mb-12"}`}
          />
          <EventSchedule
            items={schedule}
            primaryColor={primaryColor}
            className="fade-up-item mb-12"
          />

          <InviteCountdown
            eventDate={event_date}
            variant="modern"
            primaryColor={primaryColor}
          />

          <ActionButtons
            theme="light"
            active_modules={active_modules}
            id={id}
            location={location}
            primaryColor={primaryColor}
            onOpenRsvp={openRsvp}
            isMagic={Boolean(magicGuest)}
            rsvpClosed={rsvpClosed}
            navigate={navigate}
            bitGift={bitGift}
            onOpenGift={() => setGiftOpen(true)}
          />
        </div>
      </div>
    );
  };

  return (
    <>
      {renderTemplate()}

      {/* פופ-אפ אישורי הגעה רב שלבי */}
      {showRsvp && (
        <div
          className="fixed inset-0 bg-[rgba(74,82,89,0.28)] z-[100] flex items-end md:items-center justify-center pt-[max(1rem,env(safe-area-inset-top))] md:pb-[max(1rem,env(safe-area-inset-bottom))] animate-in fade-in"
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label="אישור הגעה"
          onClick={(e) => {
            if (e.target === e.currentTarget) requestCloseRsvp();
          }}
        >
          <div className="bg-clay-sheet w-full max-w-lg md:rounded-clay-lg rounded-t-[38px] p-6 md:p-8 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-[0_-14px_40px_rgba(0,0,0,0.16)] relative max-h-full overflow-y-auto clay-scroll">
            {/* ✕ נשאר גלוי בגלילה (sticky, בגובה 0 כדי לא להזיז את התוכן). */}
            <div className="sticky top-0 z-20 h-0 flex justify-end">
              <button
                type="button"
                onClick={requestCloseRsvp}
                aria-label="סגירה"
                className="-mt-2 md:-mt-4 -ml-2 md:-ml-4 w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-clay-muted bg-clay-sheet shadow-clay-md hover:text-slate-700 active:shadow-clay-pressed transition-all"
              >
                <X size={20} />
              </button>
            </div>
            {/* Grab handle */}
            <div className="w-[52px] h-1.5 rounded-full bg-[#cfcabc] mx-auto mb-2 shadow-[inset_1px_1px_2px_rgba(0,0,0,0.12)]" />

            {sheetStep === null && (
              <RsvpClosedCard
                guest={magicGuest}
                party={magicSavedCompanions}
                deadline={rsvpDeadline}
                contactUrl={contactUrl}
                primaryColor={primaryColor}
                onClose={requestCloseRsvp}
                bitGift={bitGift}
                onOpenGift={() => setGiftOpen(true)}
              />
            )}

            {sheetStep === RSVP_STEP_GUEST && magicGuest && (
              <div className="step-anim pt-4">
                <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 bg-clay-well shadow-clay-inset-deep">
                  {magicGuest.status === "canceled" ? (
                    <X size={32} className="text-clay-muted" />
                  ) : (
                    <CheckCircle2
                      size={32}
                      style={{ color: accentOn(primaryColor) }}
                    />
                  )}
                </div>
                <h2
                  className={`text-2xl font-black text-slate-700 text-center ${
                    magicGuest.status === "confirmed" ? "mb-6" : "mb-1"
                  }`}
                >
                  היי {magicGuest.guest_name},
                </h2>
                {magicGuest.status !== "confirmed" && (
                  <p className="text-clay-muted font-medium text-center mb-6 text-sm">
                    {magicGuest.status === "canceled"
                      ? "תודה על העדכון, תחסרו לנו מאוד! ניפגש בשמחות."
                      : "נשמח לדעת אם תגיעו"}
                  </p>
                )}

                {/* הגיליון מכסה את עמוד ההזמנה, אז השעות חוזרות כאן בקטן */}
                <EventSchedule
                  items={schedule}
                  primaryColor={primaryColor}
                  variant="compact"
                  className="mb-6"
                />

                <div className="flex gap-3 mb-6">
                  {[
                    { value: "confirmed", label: "מגיע/ה" },
                    { value: "canceled", label: "לא אגיע" },
                  ].map((option) => {
                    const active = magicStatus === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={active}
                        disabled={magicSaving}
                        onClick={() => setMagicStatus(option.value)}
                        className={`flex-1 font-bold py-4 rounded-full transition-all disabled:opacity-50 ${
                          active
                            ? "text-white active:scale-[0.97]"
                            : "text-slate-600 bg-clay-chip shadow-clay-md"
                        }`}
                        style={
                          active ? clayButtonStyle(primaryColor) : undefined
                        }
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>

                {magicConfirmed && (
                  <>
                    {/* ההעדפה שלך — השורה שהקישור שייך לה */}
                    <div className="rounded-clay-field p-4 mb-4 bg-clay-well shadow-clay-inset">
                      <p className="text-xs font-bold text-clay-muted mb-3">
                        העדפת התזונה שלך
                      </p>
                      <DietaryPicker
                        options={
                          magicDietary === UNDER_5_DIETARY
                            ? DIETARY_OPTIONS
                            : PRIMARY_DIETARY_OPTIONS
                        }
                        value={magicDietary}
                        onChange={setMagicDietary}
                        primaryColor={primaryColor}
                        disabled={magicSaving}
                        compact
                      />
                    </div>

                    {/* כל מי שמגיע איתך הוא שורה נפרדת עם העדפה משלו */}
                    <div className="rounded-clay-field p-4 mb-4 bg-clay-well shadow-clay-inset">
                      <p className="text-xs font-bold text-clay-muted mb-3">
                        מי מגיע איתך?
                      </p>

                      <div className="space-y-3">
                        {magicCompanions.map((companion) => (
                          <div
                            key={companion.key}
                            className="rounded-[1.2rem] bg-clay-surface p-3 shadow-[4px_4px_10px_rgba(0,0,0,0.06),-4px_-4px_10px_rgba(255,255,255,0.9)]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-700">
                                {companion.guest_name}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  requestRemoveCompanion(companion)
                                }
                                disabled={magicSaving}
                                aria-label={`הסרת ${companion.guest_name}`}
                                className="w-11 h-11 -m-1.5 shrink-0 flex items-center justify-center rounded-full text-clay-muted transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                              >
                                <X size={16} />
                              </button>
                            </div>
                            <div className="mt-2">
                              <DietaryPicker
                                value={companion.dietary}
                                onChange={(value) =>
                                  changeCompanionDietary(companion, value)
                                }
                                primaryColor={primaryColor}
                                disabled={magicSaving}
                                compact
                              />
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* "הוסף אורח" פותח טופס משנה לאדם אחד: שם + העדפת
                          תזונה. השמירה יוצרת לו שורה משלו באותה חבורה. */}
                      {companionDraftOpen ? (
                        <div className="rsvp-card-in mt-3 rounded-[1.2rem] bg-clay-surface p-3 shadow-clay-inset">
                          <input
                            type="text"
                            autoFocus
                            value={newCompanionName}
                            onChange={(e) =>
                              setNewCompanionName(e.target.value)
                            }
                            maxLength={100}
                            placeholder="שם מלא של האורח/ת"
                            aria-label="שם מלא של האורח/ת"
                            className={`${CLAY_FIELD} bg-clay-well mb-2`}
                          />
                          <DietaryPicker
                            value={newCompanionDietary}
                            onChange={setNewCompanionDietary}
                            primaryColor={primaryColor}
                            disabled={magicSaving}
                            compact
                          />
                          <div className="mt-3 flex gap-2">
                            <button
                              type="button"
                              onClick={closeCompanionDraft}
                              disabled={magicSaving}
                              className="flex-1 rounded-full py-3 font-bold text-slate-600 bg-clay-chip shadow-clay-md active:shadow-clay-pressed transition-all disabled:opacity-40"
                            >
                              ביטול
                            </button>
                            <button
                              type="button"
                              onClick={addCompanion}
                              disabled={magicSaving || !newCompanionName.trim()}
                              className="flex-1 rounded-full py-3 font-bold text-white transition-all active:scale-[0.97] disabled:opacity-40"
                              style={clayButtonStyle(primaryColor)}
                            >
                              הוספה
                            </button>
                          </div>
                        </div>
                      ) : (
                        magicCompanions.length + 1 < MAX_PARTY && (
                          <button
                            type="button"
                            onClick={() => setCompanionDraftOpen(true)}
                            disabled={magicSaving}
                            className={`${ADD_GUEST_BUTTON} mt-3`}
                          >
                            <UserPlus size={18} /> הוסף אורח
                          </button>
                        )
                      )}
                    </div>

                    {/* הערה כללית אחת לכל החבורה — תמיד אחרונה בטופס */}
                    <label
                      htmlFor="magic-notes"
                      className="block text-xs font-bold text-clay-muted pr-2 mb-1"
                    >
                      הערות כלליות (לכל החבורה)
                    </label>
                    <textarea
                      id="magic-notes"
                      value={magicNotes}
                      onChange={(e) => setMagicNotes(e.target.value)}
                      maxLength={500}
                      rows={2}
                      placeholder="הערות (אלרגיות, הסעה...)"
                      className={`${CLAY_FIELD} resize-none mb-2`}
                    />
                  </>
                )}

                <button
                  type="button"
                  onClick={handleMagicSave}
                  disabled={!MAGIC_STATUSES.includes(magicStatus)}
                  aria-busy={magicSaving}
                  className="mt-4 w-full text-white font-black text-lg py-4 rounded-full flex justify-center items-center gap-2 active:scale-[0.97] transition-all disabled:opacity-50"
                  style={clayButtonStyle(primaryColor)}
                >
                  {/* שני האייקונים תמיד ב-DOM ורק מוחלפים בנראות, כך שהאלמנט
                      שנלחץ לא נעלם באמצע הלחיצה. */}
                  <Loader2
                    aria-hidden="true"
                    className={`animate-spin ${magicSaving ? "" : "hidden"}`}
                    size={20}
                  />
                  <Save
                    aria-hidden="true"
                    className={magicSaving ? "hidden" : ""}
                    size={20}
                  />
                  שמור
                </button>
                {!MAGIC_STATUSES.includes(magicStatus) && (
                  <p className="mt-2 text-center text-xs font-bold text-clay-muted">
                    בחרו "מגיע/ה" או "לא אגיע" כדי לשמור
                  </p>
                )}
                {bitGift && (
                  <BitGiftButton
                    gifts={bitGift}
                    onClick={() => setGiftOpen(true)}
                    className="mt-4"
                  />
                )}
              </div>
            )}

            {sheetStep === RSVP_STEP_MAGIC_DONE && magicGuest && (
              <div className="step-anim py-10 text-center" role="status">
                <div className="w-24 h-24 rounded-full flex items-center justify-center mx-auto mb-6 bg-clay-well shadow-clay-inset-deep">
                  {magicGuest.status === "confirmed" ? (
                    <CheckCircle2 size={48} className="text-[#7d9a86]" />
                  ) : (
                    <CalendarHeart
                      size={44}
                      style={{ color: accentOn(primaryColor) }}
                    />
                  )}
                </div>
                <h2 className="text-3xl font-black text-slate-700 mb-2">
                  {magicGuest.status === "confirmed"
                    ? "נתראה בחתונה!"
                    : "לא נורא, נתראה בשמחות"}
                </h2>
                <p className="text-clay-muted font-medium mb-8">
                  התשובה נשמרה. אפשר לעדכן אותה בכל שלב דרך אותו קישור.
                </p>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setRsvpStep(RSVP_STEP_GUEST)}
                    className="flex-1 text-slate-600 font-bold py-4 rounded-full transition-all bg-clay-chip shadow-clay-md active:shadow-clay-pressed"
                  >
                    עריכה
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRsvp(false)}
                    className="flex-1 text-white font-bold py-4 rounded-full transition-all active:scale-[0.97]"
                    style={clayButtonStyle(primaryColor)}
                  >
                    סגירה
                  </button>
                </div>
                {bitGift && (
                  <BitGiftButton
                    gifts={bitGift}
                    onClick={() => setGiftOpen(true)}
                    className="mt-4"
                  />
                )}
              </div>
            )}

            {sheetStep === RSVP_STEP_FORM && (
              <form
                onSubmit={handleVerifyBeforeSubmit}
                className="step-anim pt-4"
              >
                <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 bg-clay-well shadow-clay-inset-deep">
                  {rsvpDeclining ? (
                    <X size={32} className="text-clay-muted" />
                  ) : (
                    <Users
                      size={32}
                      style={{ color: accentOn(primaryColor) }}
                    />
                  )}
                </div>
                <h2 className="text-2xl font-black text-slate-700 mb-2 text-center">
                  {rsvpDeclining ? "לא תוכלו להגיע?" : "אישור הגעה"}
                </h2>
                <p className="text-clay-muted font-medium text-center mb-6 text-sm">
                  {rsvpDeclining
                    ? "חבל שלא תהיו איתנו — רק כמה פרטים ונעדכן ברשימה"
                    : "נשמח לדעת מי מגיע"}
                </p>

                {/* המצב נקבע לפי הכפתור שנלחץ במסך הראשון; כאן אפשר לתקן
                    מי שלחץ בטעות. */}
                <div
                  className="flex gap-3 mb-6"
                  role="radiogroup"
                  aria-label="האם תגיעו?"
                >
                  {[
                    { declining: false, label: "מגיע/ה ✅" },
                    { declining: true, label: "לא אוכל להגיע ❌" },
                  ].map((option) => {
                    const active = rsvpDeclining === option.declining;
                    return (
                      <button
                        key={option.label}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={isSubmitting}
                        onClick={() => setRsvpDeclining(option.declining)}
                        className={`flex-1 min-w-0 font-bold py-4 px-2 rounded-full leading-tight transition-all disabled:opacity-50 ${
                          active
                            ? "text-white active:scale-[0.97]"
                            : "text-slate-600 bg-clay-chip shadow-clay-md"
                        }`}
                        style={
                          active ? clayButtonStyle(primaryColor) : undefined
                        }
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-4 mb-8">
                  {rsvpDeclining ? (
                    <>
                      <div className="space-y-1">
                        <label
                          htmlFor="rsvp-decline-name"
                          className="text-xs font-bold text-clay-muted pr-2"
                        >
                          שם מלא
                        </label>
                        <input
                          id="rsvp-decline-name"
                          type="text"
                          required
                          maxLength={100}
                          placeholder="שם מלא"
                          aria-describedby="rsvp-decline-name-hint"
                          value={guests[0].name}
                          onChange={(e) =>
                            updateGuest(guests[0].key, { name: e.target.value })
                          }
                          className={CLAY_FIELD}
                        />
                        <p
                          id="rsvp-decline-name-hint"
                          className="text-xs text-clay-muted pr-2"
                        >
                          אנא הזינו שם מלא, כפי שהוזמנתם
                        </p>
                      </div>
                      {/* לא חובה: בעזרתו (יחד עם השם) המערכת מעדכנת את הרשומה
                        הקיימת ברשימת המוזמנים במקום להוסיף שורה חדשה. */}
                      <div className="space-y-1">
                        <label
                          htmlFor="rsvp-decline-phone"
                          className="text-xs font-bold text-clay-muted pr-2"
                        >
                          טלפון
                        </label>
                        <input
                          id="rsvp-decline-phone"
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          placeholder="050-0000000"
                          dir="ltr"
                          aria-describedby="rsvp-decline-phone-hint"
                          value={submitterPhone}
                          onChange={(e) => setSubmitterPhone(e.target.value)}
                          className={`${CLAY_FIELD} text-left`}
                        />
                        <p
                          id="rsvp-decline-phone-hint"
                          className="text-xs text-clay-muted pr-2"
                        >
                          כדי שנעדכן אתכם ברשימת המוזמנים
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="space-y-1">
                        <label
                          htmlFor="rsvp-phone"
                          className="text-xs font-bold text-clay-muted pr-2"
                        >
                          טלפון
                        </label>
                        <input
                          id="rsvp-phone"
                          type="tel"
                          required
                          placeholder="050-0000000"
                          dir="ltr"
                          value={submitterPhone}
                          onChange={(e) => setSubmitterPhone(e.target.value)}
                          className={`${CLAY_FIELD} text-left`}
                        />
                      </div>

                      {/* כרטיס לכל אדם: שם + העדפת תזונה. הראשון הוא הנרשם עצמו;
                      כל לחיצה על "הוסף אורח" מוסיפה כרטיס נוסף — גם לתינוק,
                      שנבחרת לו ההעדפה "ילדים מתחת לגיל 5 (ללא מנה)". */}
                      <div className="space-y-3">
                        {guests.map((guest, index) => {
                          const title =
                            index === 0 ? "הפרטים שלך" : `אורח נוסף ${index}`;
                          return (
                            <div
                              key={guest.key}
                              className={`rounded-clay-field bg-clay-well p-3 shadow-clay-inset ${
                                index > 0 ? "rsvp-card-in" : ""
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 mb-2 min-h-8">
                                <span className="text-xs font-bold text-clay-muted pr-1">
                                  {title}
                                </span>
                                {index > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => removeGuest(guest.key)}
                                    aria-label={`הסרת ${guest.name.trim() || title}`}
                                    className="w-11 h-11 -m-1.5 shrink-0 flex items-center justify-center rounded-full text-clay-muted transition-colors hover:bg-rose-50 hover:text-rose-700"
                                  >
                                    <X size={16} />
                                  </button>
                                )}
                              </div>
                              <input
                                type="text"
                                required
                                maxLength={100}
                                // כרטיס שנוסף זה עתה מקבל פוקוס, כדי שאפשר יהיה
                                // להקליד שם מיד אחרי הלחיצה על "הוסף אורח".
                                autoFocus={index > 0}
                                // שמות פרטיים בלבד מבלבלים בסידור הישיבה.
                                placeholder={
                                  index === 0 ? "שם מלא" : "שם מלא של האורח/ת"
                                }
                                aria-label={index === 0 ? "השם שלך" : title}
                                aria-describedby={
                                  index === 0 ? "rsvp-name-hint" : undefined
                                }
                                value={guest.name}
                                onChange={(e) =>
                                  updateGuest(guest.key, {
                                    name: e.target.value,
                                  })
                                }
                                className={`${CLAY_FIELD} bg-clay-surface`}
                              />
                              {index === 0 && (
                                <p
                                  id="rsvp-name-hint"
                                  className="text-xs text-clay-muted pr-1 mt-1"
                                >
                                  אנא הזינו שם מלא
                                </p>
                              )}
                              <div className="mt-3">
                                <DietaryPicker
                                  options={
                                    index === 0
                                      ? PRIMARY_DIETARY_OPTIONS
                                      : DIETARY_OPTIONS
                                  }
                                  value={guest.dietary}
                                  onChange={(value) =>
                                    updateGuest(guest.key, { dietary: value })
                                  }
                                  primaryColor={primaryColor}
                                  compact
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {guests.length < MAX_PARTY && (
                        <button
                          type="button"
                          onClick={addGuest}
                          className={ADD_GUEST_BUTTON}
                        >
                          <UserPlus size={18} /> הוסף אורח
                        </button>
                      )}
                    </>
                  )}

                  {/* הערה כללית אחת לכל החבורה — תמיד אחרונה בטופס */}
                  <div className="space-y-1">
                    <label
                      htmlFor="rsvp-notes"
                      className="text-xs font-bold text-clay-muted pr-2"
                    >
                      {rsvpDeclining
                        ? "ברכה או הערה קצרה (לא חובה)"
                        : "הערות כלליות (לכל החבורה)"}
                    </label>
                    <textarea
                      id="rsvp-notes"
                      value={rsvpNotes}
                      onChange={(e) => setRsvpNotes(e.target.value)}
                      maxLength={500}
                      rows={2}
                      placeholder={
                        rsvpDeclining
                          ? "רוצים להשאיר ברכה לזוג?"
                          : "אלרגיות, הסעה, כל דבר שחשוב שנדע..."
                      }
                      className={`${CLAY_FIELD} resize-none`}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full text-white font-bold py-4 rounded-full flex justify-center items-center gap-2 active:scale-[0.97] transition-all disabled:opacity-50"
                  style={clayButtonStyle(primaryColor)}
                >
                  {isSubmitting ? (
                    <Loader2 className="animate-spin" size={24} />
                  ) : rsvpDeclining ? (
                    <>
                      <Send size={20} /> עדכון שלא אוכל להגיע
                    </>
                  ) : (
                    <>
                      <Send size={20} /> שלח אישור הגעה
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowRsvp(false)}
                  className="w-full mt-3 py-2 text-sm font-bold text-clay-muted underline underline-offset-4"
                >
                  ביטול
                </button>
              </form>
            )}

            {sheetStep === RSVP_STEP_DUPLICATES && (
              <div className="step-anim pt-4 text-center">
                <div className="w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6 bg-clay-well shadow-clay-inset-deep">
                  <AlertTriangle size={40} className="text-amber-800" />
                </div>
                <h2 className="text-2xl font-black text-slate-700 mb-2">
                  שימו לב!
                </h2>
                <p className="text-slate-600 text-sm font-medium mb-6 leading-snug">
                  {rsvpDeclining
                    ? "השם שהזנתם כבר רשום באירוע:"
                    : "המערכת זיהתה שחלק מהשמות שהזנתם כבר אישרו הגעה בעבר:"}
                </p>
                <div className="rounded-clay-field p-4 mb-8 text-right space-y-2 bg-clay-well shadow-clay-inset">
                  {duplicateWarnings.map((dup, idx) => (
                    <p
                      key={idx}
                      className="text-sm font-bold text-amber-800 flex items-center gap-2"
                    >
                      <span className="w-1.5 h-1.5 bg-amber-400 rounded-full shrink-0"></span>
                      השם "{dup.guest_name || ""}" כבר רשום באירוע
                    </p>
                  ))}
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={() => setRsvpStep(RSVP_STEP_FORM)}
                    className="flex-1 text-slate-600 font-bold py-4 rounded-full transition-all bg-clay-chip shadow-clay-md active:shadow-clay-pressed"
                  >
                    חזור לתיקון
                  </button>
                  <button
                    onClick={executeSubmit}
                    disabled={isSubmitting}
                    className="flex-1 text-white font-bold py-4 rounded-full transition-all active:scale-[0.97] flex justify-center items-center"
                    style={clayButtonStyle(primaryColor)}
                  >
                    {isSubmitting ? (
                      <Loader2 className="animate-spin" size={20} />
                    ) : (
                      "המשך בכל זאת"
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRsvp(false)}
                  disabled={isSubmitting}
                  className="w-full mt-3 py-2 text-sm font-bold text-clay-muted underline underline-offset-4 disabled:opacity-50"
                >
                  ביטול
                </button>
              </div>
            )}

            {sheetStep === RSVP_STEP_SUCCESS && (
              <div className="step-anim py-12 text-center">
                <div className="w-24 h-24 rounded-full flex items-center justify-center mx-auto mb-6 bg-clay-well shadow-clay-inset-deep">
                  {rsvpDeclining ? (
                    <Heart
                      size={44}
                      style={{ color: accentOn(primaryColor) }}
                    />
                  ) : (
                    <CheckCircle2 size={48} className="text-[#7d9a86]" />
                  )}
                </div>
                <h2 className="text-3xl font-black text-slate-700 mb-2">
                  {rsvpDeclining
                    ? `תודה${guests[0].name.trim() ? ` ${guests[0].name.trim().split(/\s+/)[0]}` : ""} על העדכון 💛`
                    : "נתראה בחתונה!"}
                </h2>
                <p className="text-clay-muted font-medium text-lg">
                  {rsvpDeclining
                    ? "תחסרו לנו מאוד! תודה שהודעתם, ניפגש בשמחות."
                    : "אישור ההגעה נקלט בהצלחה."}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* אחרון ב-DOM, כדי שייפתח מעל גיליון ה-RSVP (אותו z-index) */}
      <BitGiftModal
        open={giftOpen}
        onClose={() => setGiftOpen(false)}
        gifts={bitGift}
      />
      <ConfirmDialog
        dialog={confirmDialog}
        onClose={() => setConfirmDialog(null)}
        primaryColor={primaryColor}
      />
    </>
  );
};

export default Invite;
