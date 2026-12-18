import { useCallback, useEffect, useState, useRef } from "react";
import { supabase } from "../lib/supabase";
import Modal, { useModalBehavior } from "../components/Modal";
import QrCodeView from "../components/QrCodeView";
import { downloadQrPng } from "../lib/qrImage";
import {
  GIFT_PROVIDERS,
  buildGiftLink,
  isValidBitPhone,
  isGiftEnabled,
  isValidGiftUrl,
  readGiftPair,
} from "../lib/bitGift";
import GiftModuleSettings from "../components/GiftModuleSettings";
import { useToast } from "../components/Toast";
import GuestListManager from "../components/GuestListManager";
import VideoTile from "../components/VideoTile";
import { isVideoMedia } from "../lib/videoUtils";
import { removeAllEventFiles } from "../lib/eventFiles";
import { parseSeatingFile, isValidSeatingRow } from "../lib/seatingImport";
import { parseSeatingPaste, planSeatingAssignments } from "../lib/seatingMatch";
import {
  Settings,
  Plus,
  Calendar,
  LogOut,
  Loader2,
  X,
  Save,
  Image as ImageIcon,
  Trash2,
  DownloadCloud,
  Share2,
  Check,
  Users,
  QrCode,
  Heart,
  ChevronRight,
  Camera,
  User,
  Sparkles,
  Edit2,
  Zap,
  Target,
  ListPlus,
  Wine,
  Briefcase,
  Music,
  PartyPopper,
  Gem,
  Link,
  UploadCloud,
  Car,
  CheckCircle2,
  Download,
  Info,
  Palette,
  ShieldAlert,
  MessageCircle,
  Trophy,
  Baby,
  Copy,
  Lock,
  LockOpen,
} from "lucide-react";
import RsvpStatusBadge from "../components/RsvpStatusBadge";
import {
  formatRsvpDeadline,
  fromIsraelInputValue,
  isRsvpClosed,
  toIsraelInputValue,
} from "../lib/rsvpDeadline";
import { normalizeIsraeliPhone } from "../lib/phone";

// סכומי האישורים לאולם: מנות בתשלום (מגיל 5 ומעלה) ותינוקות/ילדים עד גיל 5
// (ללא מנה). PostgREST מחזיר עד 1000 שורות בבקשה, ולכן הקריאה בעמודים —
// אחרת אירוע גדול היה מציג סכום חתוך בלי שום שגיאה.
const GUEST_TOTALS_PAGE = 1000;
const fetchConfirmedGuestTotals = async (eventId) => {
  const totals = { meals: 0, under5: 0 };
  for (let from = 0; ; from += GUEST_TOTALS_PAGE) {
    const { data, error } = await supabase
      .from("event_guests")
      .select("guests_count, under_5_count")
      .eq("event_id", eventId)
      .eq("status", "confirmed")
      .order("id", { ascending: true })
      .range(from, from + GUEST_TOTALS_PAGE - 1);
    if (error) {
      console.error(error);
      return totals;
    }
    (data || []).forEach((row) => {
      totals.meals += row.guests_count || 0;
      totals.under5 += row.under_5_count || 0;
    });
    if (!data || data.length < GUEST_TOTALS_PAGE) return totals;
  }
};
import { countGalleryMedia, downloadGalleryZip } from "../lib/galleryZip";
import AdminQRGenerator from "./AdminQRGenerator";
import {
  CLAY_CARD,
  CLAY_INK_BUTTON,
  CLAY_INSET,
  DEFAULT_PRIMARY,
} from "../lib/clay";
import { CLAY_PAGE_HEX } from "../lib/colors";
import { isAllowedImageType } from "../lib/imageUtils";
import { buildAlbumLink, buildInviteLink } from "../lib/rsvpLink";
import {
  buildGalleryThankYouMessage,
  buildGeneralInviteMessage,
  buildWhatsAppSendUrl,
} from "../lib/rsvpMessage";
import {
  SCHEDULE_FIELDS,
  getScheduleTime,
  setScheduleTime,
} from "../lib/eventSchedule";

const GALLERY_PAGE_SIZE = 60;

const MISSION_PRESETS = {
  wedding_young: [
    "שוט טקילה ביחד! תוכיחו בתמונה",
    "תצטלמו רוקדים על שולחן (או כיסא)",
    "סלפי עם החתן/כלה",
    "תעשו פרצוף הכי מכוער שלכם",
    "סלפי מצחיק בשירותים",
    "שוט כפול עם מישהו שרוקד כמו משוגע",
  ],
  corporate: [
    'סלפי עם המנכ"ל',
    "תמונה עם מישהו ממחלקת HR",
    "תעשו הרמת כוסית עם מישהו ממחלקה אחרת",
    "צלמו מישהו מדבר על עבודה",
    "סלפי עם מתכנת/ת",
    "תמונה של שניכם בפוזה של 'עובדי החודש'",
  ],
};

const COLOR_PRESETS = [
  { name: "קפוצ'ינו", primary: "#4e342e", background: "#fff8e7" },
  { name: "מי ים", primary: "#003f5c", background: "#a8d8c8" },
  { name: "יונה מדברית", primary: "#7a2e00", background: "#ffdcc2" },
  { name: "היער הקסום", primary: "#1e4d2b", background: "#d0f0c0" },
  { name: "לוליפופ", primary: "#7a0050", background: "#ffd1e8" },
  { name: "קרמל מלוח", primary: "#2e1f26", background: "#c87740" },
];

// supabase-js לא זורק — השגיאה חוזרת בתוך התוצאה. ובנוסף, עדכון או מחיקה
// שנחסמו ב-RLS חוזרים בלי שגיאה בכלל ועם 0 שורות. בלי הבדיקה הזו ה-UI מציג
// "נמחק" בזמן שהשורה עדיין קיימת. select("id") מחזיר את השורות שנגעו בהן.
const NOT_APPLIED_MESSAGE =
  "הפעולה לא בוצעה — הפריט לא נמצא או שאין לך הרשאה אליו.";

const mustAffectRows = async (query) => {
  const { data, error } = await query.select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new Error(NOT_APPLIED_MESSAGE);
  return data;
};

// לשאילתות שבהן 0 שורות הוא מצב תקין (למשל מחיקת כל התמונות של אירוע ריק).
const throwIfError = async (query) => {
  const { error } = await query;
  if (error) throw error;
};

// מועד סגירת אישורי ההגעה (events.rsvp_deadline) וטלפון לפניות של הרגע
// האחרון (design_config.contact_phone). השדה נשמר עם "שמירה" כמו שאר הטופס;
// "נעל עכשיו" / "פתח מחדש" נשמרים מיד (onApplyNow). השעה היא שעון ישראל.
const RsvpDeadlineSettings = ({
  deadline,
  savedDeadline,
  onDeadlineChange,
  onApplyNow,
  busy,
  contactPhone,
  onContactPhoneChange,
}) => {
  const closed = isRsvpClosed(deadline);
  const unsaved = (deadline || null) !== (savedDeadline || null);
  const phoneInvalid =
    Boolean((contactPhone || "").trim()) &&
    !normalizeIsraeliPhone(contactPhone);
  return (
    <div className="mt-4 p-4 bg-clay-surface rounded-xl border border-blue-100 space-y-4">
      <div className="space-y-2">
        <label
          htmlFor="rsvp-deadline"
          className="text-sm font-bold text-slate-800 block"
        >
          מועד סגירת אישורי הגעה
        </label>
        <p className="text-xs text-clay-muted">
          אחרי המועד האורחים יראו את התשובה השמורה שלהם ולא יוכלו לשנות אותה
          מהקישור. שעון ישראל. השאירו ריק ללא הגבלה.
        </p>
        <input
          id="rsvp-deadline"
          type="datetime-local"
          value={toIsraelInputValue(deadline)}
          onChange={(e) => onDeadlineChange(fromIsraelInputValue(e.target.value))}
          disabled={busy}
          className="w-full p-3 bg-clay-well shadow-clay-inset rounded-xl focus:ring-2 focus:ring-clay-ink/40 outline-none text-sm font-bold disabled:opacity-60"
          dir="ltr"
        />
        <p
          className={`text-xs font-bold ${closed ? "text-rose-700" : "text-emerald-800"}`}
        >
          {deadline
            ? `${closed ? "נסגר ב" : "ייסגר ב"}${formatRsvpDeadline(deadline)}`
            : "ללא מועד סגירה — האורחים יכולים לעדכן בכל עת"}
          {unsaved && (
            <span className="text-amber-700"> · יישמר בלחיצה על "שמירה"</span>
          )}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onApplyNow(new Date().toISOString())}
          disabled={busy || (closed && !unsaved)}
          className="flex-1 min-h-11 px-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100 transition-colors disabled:opacity-50"
        >
          {busy ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <Lock size={16} />
          )}
          נעל אישורי הגעה עכשיו
        </button>
        <button
          type="button"
          onClick={() => onApplyNow(null)}
          disabled={busy || (!deadline && !savedDeadline)}
          className="flex-1 min-h-11 px-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-colors disabled:opacity-50"
        >
          <LockOpen size={16} />
          פתח מחדש / ללא הגבלה
        </button>
      </div>

      <div className="space-y-2">
        <label
          htmlFor="contact-phone"
          className="text-sm font-bold text-slate-800 block"
        >
          טלפון לפניות של הרגע האחרון (וואטסאפ)
        </label>
        <p className="text-xs text-clay-muted">
          אחרי סגירת האישורים האורחים יקבלו כפתור וואטסאפ למספר הזה.
        </p>
        <input
          id="contact-phone"
          type="tel"
          inputMode="tel"
          value={contactPhone || ""}
          onChange={(e) => onContactPhoneChange(e.target.value)}
          placeholder="050-1234567"
          aria-invalid={phoneInvalid}
          className="w-full p-3 bg-clay-well shadow-clay-inset rounded-xl focus:ring-2 focus:ring-clay-ink/40 outline-none text-sm font-bold"
          dir="ltr"
        />
        {phoneInvalid && (
          <p className="text-xs font-bold text-rose-700">
            מספר הטלפון אינו תקין
          </p>
        )}
      </div>
    </div>
  );
};

// ה-DB שומר את ה-URL הציבורי של הקובץ, אבל storage.remove() צריך את הנתיב
// בתוך ה-bucket (למשל proofs/<event_id>/<match_id>_<ts>.jpg).
const ICEBREAKER_BUCKET = "icebreaker-uploads";
const EVENT_ASSETS_BUCKET = "event-assets";
const storagePathFromUrl = (bucket, publicUrl) => {
  const prefix = `/storage/v1/object/public/${bucket}/`;
  const start = publicUrl?.indexOf(prefix) ?? -1;
  if (start < 0) return null;
  return decodeURIComponent(
    publicUrl.slice(start + prefix.length).split("?")[0],
  );
};

// כתובת הקובץ נכתבת על ידי האורח, ולכן לא סומכים עליה כנתיב למחיקה.
const isEventPhotoPath = (path, eventId) =>
  new RegExp(`^photos/(photo|video)_${eventId}_[^/]+$`).test(path);
const isEventProofPath = (path, eventId) =>
  new RegExp(`^proofs/${eventId}/[^/]+$`).test(path);

const INVITE_IMAGE_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
};

const Admin = () => {
  const [session, setSession] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(true);
  const [loginError, setLoginError] = useState(null); // נוסף: לניהול שגיאות התחברות
  const [events, setEvents] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);

  const [selectedEvent, setSelectedEvent] = useState(null);
  // האירוע שמוצג כרגע — לבדיקה אחרי await, שהתשובה עדיין שייכת אליו.
  const activeEventIdRef = useRef(null);
  useEffect(() => {
    activeEventIdRef.current = selectedEvent?.id ?? null;
  }, [selectedEvent]);
  const [saving, setSaving] = useState(false);
  // הספק שה-QR היחיד שלו פתוח כרגע ("bit" / "paybox"), או null.
  const [giftQrProvider, setGiftQrProvider] = useState(null);
  const [formData, setFormData] = useState(null);
  const [uploadingAsset, setUploadingAsset] = useState(false);

  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [galleryPhotos, setGalleryPhotos] = useState([]);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [galleryHasMore, setGalleryHasMore] = useState(false);
  // null כשאין הורדה; { done, total } בזמן הורדת ה-ZIP.
  const [zipProgress, setZipProgress] = useState(null);
  // סה"כ התמונות והסרטונים באירוע (לא רק מה שנטען בעמוד הנוכחי של הגלריה).
  const [galleryTotal, setGalleryTotal] = useState(null);
  const [galleryLinkCopied, setGalleryLinkCopied] = useState(null);

  const [copiedEventId, setCopiedEventId] = useState(null);
  const [copiedInviteId, setCopiedInviteId] = useState(null);
  const [copiedInviteMessageId, setCopiedInviteMessageId] = useState(null);

  const { showToast } = useToast();
  const seatingFileInputRef = useRef(null);
  const [isSeatingModalOpen, setIsSeatingModalOpen] = useState(false);
  const [seatingText, setSeatingText] = useState("");
  // ייבוא מקובץ: preview הוא מצב הביניים בין פענוח לשמירה.
  const [seatingPreview, setSeatingPreview] = useState(null);
  const [seatingFileName, setSeatingFileName] = useState("");
  const [seatingParsing, setSeatingParsing] = useState(false);
  const [seatingDragOver, setSeatingDragOver] = useState(false);
  const [seatingImporting, setSeatingImporting] = useState(false);
  const [seatingLoading, setSeatingLoading] = useState(false);
  const [savedGuestsCount, setSavedGuestsCount] = useState(0);
  const [seatingGuests, setSeatingGuests] = useState([]);
  const [editingGuestId, setEditingGuestId] = useState(null);
  const [editGuestName, setEditGuestName] = useState("");
  const [editGuestTable, setEditGuestTable] = useState("");

  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [isDatingManagerOpen, setIsDatingManagerOpen] = useState(false);
  const [datingProfiles, setDatingProfiles] = useState([]);
  const [datingLoading, setDatingLoading] = useState(false);

  const [isIcebreakerModalOpen, setIsIcebreakerModalOpen] = useState(false);
  const [icebreakerMissions, setIcebreakerMissions] = useState([]);
  const [icebreakerLoading, setIcebreakerLoading] = useState(false);
  const [newMissionText, setNewMissionText] = useState("");
  const [isIcebreakerUserManagerOpen, setIsIcebreakerUserManagerOpen] =
    useState(false);
  const [icebreakerProfiles, setIcebreakerProfiles] = useState([]);
  const [icebreakerUsersLoading, setIcebreakerUsersLoading] = useState(false);

  // --- ניהול קיר התהילה (משימות שהושלמו) ---
  const [isWallOfFameOpen, setIsWallOfFameOpen] = useState(false);
  const [wallEntries, setWallEntries] = useState([]);
  const [wallLoading, setWallLoading] = useState(false);
  const [deletingWallEntryId, setDeletingWallEntryId] = useState(null);

  const [isRideshareManagerOpen, setIsRideshareManagerOpen] = useState(false);
  const [rideshareList, setRideshareList] = useState([]);
  const [rideshareLoading, setRideshareLoading] = useState(false);

  // רשימת מוזמנים מראש + קישורי קסם (event_guests) — נפרד מ-rsvps, שבו
  // האורח ממלא את פרטיו בעצמו.
  const [isGuestListOpen, setIsGuestListOpen] = useState(false);

  // --- מרכז הדיווחים והמודרציה ---
  const [isReportsModalOpen, setIsReportsModalOpen] = useState(false);
  const [reportsList, setReportsList] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(false);

  // --- ניהול ברכות ---
  const [isBlessingsManagerOpen, setIsBlessingsManagerOpen] = useState(false);
  const [blessingsList, setBlessingsList] = useState([]);
  const [blessingsLoading, setBlessingsLoading] = useState(false);
  const [editingBlessingId, setEditingBlessingId] = useState(null);
  const [editBlessingName, setEditBlessingName] = useState("");
  const [editBlessingMessage, setEditBlessingMessage] = useState("");

  // Escape-to-close + body scroll-lock for every Admin dialog. Only one is
  // open at a time, so closing them all on Escape is safe.
  const anyModalOpen =
    isGalleryOpen ||
    isSeatingModalOpen ||
    isQrModalOpen ||
    isDatingManagerOpen ||
    isIcebreakerModalOpen ||
    isIcebreakerUserManagerOpen ||
    isWallOfFameOpen ||
    isRideshareManagerOpen ||
    isGuestListOpen ||
    isReportsModalOpen ||
    isBlessingsManagerOpen;
  useModalBehavior({
    open: anyModalOpen,
    onClose: () => {
      setIsGuestListOpen(false);
      setIsGalleryOpen(false);
      setIsSeatingModalOpen(false);
      setIsQrModalOpen(false);
      setIsDatingManagerOpen(false);
      setIsIcebreakerModalOpen(false);
      setIsIcebreakerUserManagerOpen(false);
      setIsWallOfFameOpen(false);
      setIsRideshareManagerOpen(false);
      setIsReportsModalOpen(false);
      setIsBlessingsManagerOpen(false);
    },
  });

  const [eventStats, setEventStats] = useState({
    meals: 0,
    under5: 0,
    photos: 0,
    dating: 0,
    reports: 0,
    blessings: 0,
  });

  useEffect(() => {
    if (selectedEvent && !selectedEvent.isNew) {
      let isMounted = true;
      const fetchStats = async () => {
        const [guestTotals, photos, dating, reports, blessings] =
          await Promise.all([
            // event_guests הוא מקור האמת היחיד למוזמנים — גם רשימה מיובאת מראש
            // וגם הרשמות מדף ההזמנה. rsvps מכיל רק היסטוריה מלפני האיחוד.
            fetchConfirmedGuestTotals(selectedEvent.id),
            supabase
              .from("photos")
              .select("id", { count: "exact", head: true })
              .eq("event_id", selectedEvent.id),
            supabase
              .from("dating_profiles")
              .select("id", { count: "exact", head: true })
              .eq("event_id", selectedEvent.id),
            supabase
              .from("reports")
              .select("id", { count: "exact", head: true })
              .eq("event_id", selectedEvent.id)
              .eq("status", "pending"),
            supabase
              .from("blessings")
              .select("id", { count: "exact", head: true })
              .eq("event_id", selectedEvent.id),
          ]);
        // תשובה מאוחרת של האירוע הקודם לא דורסת את המונים של הנוכחי.
        if (!isMounted) return;
        setEventStats({
          meals: guestTotals.meals,
          under5: guestTotals.under5,
          photos: photos.data?.length ?? photos.count ?? 0,
          dating: dating.data?.length ?? dating.count ?? 0,
          reports: reports.data?.length ?? reports.count ?? 0,
          blessings: blessings.data?.length ?? blessings.count ?? 0,
        });
      };
      fetchStats();
      return () => {
        isMounted = false;
      };
    }
    // isGuestListOpen: עריכה במסך המוזמנים משנה את הסכומים, ולכן טוענים מחדש
    // כשהוא נסגר — אחרת המספר לאולם נשאר ישן עד רענון הדף.
  }, [selectedEvent, isGuestListOpen]);

  // events_select_public הוא using (true) כי האורחים קוראים אירוע לפי id, ולכן
  // RLS לא מסנן כאן כלום — בלי הסינון לפי owner_id כל מנהל רואה את האירועים
  // של כל המנהלים האחרים.
  // ownerId מפורש (ולא session מה-closure) כדי שהפונקציה תהיה יציבה, וה-effect
  // של ה-auth למטה לא יירשם מחדש בכל שינוי session.
  const fetchEvents = useCallback(async (ownerId) => {
    if (!ownerId) return;
    setDataLoading(true);
    try {
      const { data, error } = await supabase
        .from("events")
        .select(
          "id, name, event_date, location, short_code, active_modules, design_config, created_at, rsvp_deadline",
        )
        .eq("owner_id", ownerId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      setEvents(data);
    } catch (error) {
      console.error(error);
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setAuthLoading(false);
      if (session) fetchEvents(session.user.id);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) fetchEvents(session.user.id);
      else setEvents([]);
    });
    return () => subscription.unsubscribe();
  }, [fetchEvents]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthLoading(true);
    setLoginError(null);
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) {
      setLoginError("אימייל או סיסמה שגויים. נסה שוב.");
    }
    setAuthLoading(false);
  };

  const handleManageEvent = (event) => {
    setSelectedEvent(event);
    setFormData({
      name: event.name,
      event_date: event.event_date || "",
      location: event.location || "",
      short_code: event.short_code || "",
      rsvp_deadline: event.rsvp_deadline ?? null,
      active_modules: {
        photo: false,
        seating: false,
        dating: false,
        icebreaker: false,
        rideshare: false,
        rsvp: false,
        blessings: false,
        ...event.active_modules,
      },
      design_config: {
        // שומר מפתחות שאין להם שדה בטופס (למשל og_title) — אחרת שמירה מוחקת אותם.
        ...event.design_config,
        template: event.design_config?.template || "glass",
        colors: {
          primary: DEFAULT_PRIMARY,
          background: CLAY_PAGE_HEX,
          ...event.design_config?.colors,
        },
        invite_template: event.design_config?.invite_template || "modern",
        invite_image: event.design_config?.invite_image || "",
      },
    });
  };

  const handleCreateNew = () => {
    setSelectedEvent({ id: null, isNew: true });
    setFormData({
      name: "",
      event_date: "",
      location: "",
      short_code: "",
      rsvp_deadline: null,
      active_modules: {
        photo: false,
        seating: false,
        dating: false,
        icebreaker: false,
        rideshare: false,
        rsvp: false,
        blessings: false,
      },
      design_config: {
        template: "glass",
        colors: { primary: DEFAULT_PRIMARY, background: CLAY_PAGE_HEX },
        invite_template: "modern",
        invite_image: "",
      },
    });
  };

  // קישורי המתנה (bit / PayBox) נשמרים כזוג [חתן, כלה] — ראו lib/bitGift.js.
  const updateDesignConfig = (patch) =>
    setFormData((prev) => ({
      ...prev,
      design_config: { ...prev.design_config, ...patch },
    }));

  const handleSave = async () => {
    if (!formData.name) return alert("יש להזין שם אירוע");
    // הדגל נכתב תמיד כבוליאני מפורש (גם באירוע ישן שבו הוא נגזר מהקישורים).
    // מודול כבוי: הקישורים נשארים בדיוק כמו שהם, בלי בדיקה ובלי ניקוי, כדי
    // שהדלקה מחדש תחזיר אותם.
    const giftEnabled = isGiftEnabled(formData.design_config);
    const giftConfig = { gift_enabled: giftEnabled };
    for (const provider of giftEnabled ? Object.keys(GIFT_PROVIDERS) : []) {
      const { label } = GIFT_PROVIDERS[provider];
      const { links, phones } = readGiftPair(formData.design_config, provider);
      const cleanLinks = links.map((link) => link.trim());
      const cleanPhones = phones.map((phone) => phone.trim());
      if (cleanLinks.some((link) => link && !isValidGiftUrl(link, provider))) {
        return alert(
          `אחד מקישורי ה-${label} אינו תקין. הקישור צריך להתחיל ב-https:// ולהיות של ${label}.`,
        );
      }
      if (cleanPhones.some((phone) => phone && !isValidBitPhone(phone))) {
        return alert(`אחד ממספרי הטלפון ב-${label} אינו תקין.`);
      }
      giftConfig[`${provider}_links`] = cleanLinks;
      if (provider === "bit") giftConfig.bit_phones = cleanPhones;
    }
    // תאימות לאחור: bit_link / bit_phone = הקישור והטלפון הראשונים שמולאו.
    if (giftEnabled) {
      giftConfig.bit_link = giftConfig.bit_links.find(Boolean) || "";
      giftConfig.bit_phone = giftConfig.bit_phones.find(Boolean) || "";
    }
    // טלפון לפניות של הרגע האחרון (מוצג לאורחים אחרי סגירת האישורים).
    const contactPhone = (formData.design_config?.contact_phone || "").trim();
    if (contactPhone && !normalizeIsraeliPhone(contactPhone)) {
      return alert("מספר הטלפון ליצירת קשר אינו תקין.");
    }
    const payloadToSave = {
      ...formData,
      short_code: formData.short_code
        ? formData.short_code.trim().toUpperCase()
        : null,
      rsvp_deadline: formData.rsvp_deadline || null,
      design_config: {
        ...formData.design_config,
        ...giftConfig,
        contact_phone: contactPhone,
      },
    };

    setSaving(true);
    try {
      if (selectedEvent.id) {
        await mustAffectRows(
          supabase
            .from("events")
            .update(payloadToSave)
            .eq("id", selectedEvent.id),
        );
      } else {
        const { error } = await supabase.from("events").insert([payloadToSave]);
        if (error) throw error;
      }
      setSelectedEvent(null);
      fetchEvents(session?.user?.id);
    } catch (error) {
      if (error.code === "23505") {
        alert("הקוד הקצר הזה כבר תפוס על ידי אירוע אחר. אנא בחרו קוד אחר.");
      } else {
        alert(error.message);
      }
    } finally {
      setSaving(false);
    }
  };

  // "נעל עכשיו" / "פתח מחדש": באירוע קיים נשמרים מיד (רק העמודה הזו, בלי
  // שאר הטופס) — נעילה היא פעולה דחופה ולא אמורה לחכות ל"שמירה". באירוע חדש
  // רק מעדכנים את הטופס, והערך נשמר עם יצירת האירוע.
  const [deadlineSaving, setDeadlineSaving] = useState(false);
  const applyRsvpDeadline = async (deadline) => {
    if (!selectedEvent?.id) {
      setFormData((prev) => ({ ...prev, rsvp_deadline: deadline }));
      return;
    }
    setDeadlineSaving(true);
    try {
      await mustAffectRows(
        supabase
          .from("events")
          .update({ rsvp_deadline: deadline })
          .eq("id", selectedEvent.id),
      );
      setFormData((prev) => ({ ...prev, rsvp_deadline: deadline }));
      setSelectedEvent((prev) => ({ ...prev, rsvp_deadline: deadline }));
      setEvents((prev) =>
        prev.map((event) =>
          event.id === selectedEvent.id
            ? { ...event, rsvp_deadline: deadline }
            : event,
        ),
      );
      showToast(
        deadline ? "אישורי ההגעה ננעלו 🔒" : "אישורי ההגעה נפתחו מחדש",
        "success",
      );
    } catch (error) {
      console.error(error);
      showToast(error.message || "שגיאה בעדכון מועד הסגירה", "error");
    } finally {
      setDeadlineSaving(false);
    }
  };

  const handleDelete = async () => {
    if (
      !window.confirm(
        `האם אתה בטוח שברצונך למחוק את האירוע "${formData.name}" לחלוטין?`,
      )
    )
      return;
    setSaving(true);
    try {
      // המחיקה לא אטומית (אין טרנזקציה מהלקוח), ולכן לפחות לא ממשיכים למחוק
      // את האירוע עצמו אם אחת ממחיקות הילדים נכשלה. icebreaker_matches
      // ו-dating_likes נוספו כי בלעדיהם ה-FK חוסם את מחיקת האירוע אחרי שכל
      // שאר הנתונים כבר נמחקו.
      const childTables = [
        "photos",
        "seating",
        "dating_profiles",
        "dating_messages",
        "dating_likes",
        "icebreaker_missions",
        "icebreaker_profiles",
        "icebreaker_matches",
        "rsvps",
        "rideshares",
        "reports",
        "blessings",
      ];
      await Promise.all(
        childTables.map((table) =>
          throwIfError(
            supabase.from(table).delete().eq("event_id", selectedEvent.id),
          ),
        ),
      );
      await removeAllEventFiles(selectedEvent.id);
      await mustAffectRows(
        supabase.from("events").delete().eq("id", selectedEvent.id),
      );
      setSelectedEvent(null);
      fetchEvents(session?.user?.id);
    } catch (error) {
      console.error(error);
      alert("שגיאה במחיקה. נסו שוב.");
    } finally {
      setSaving(false);
    }
  };

  const copyEventLink = async (eventId) => {
    const url = `${window.location.origin}/event/${eventId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedEventId(eventId);
      setTimeout(() => setCopiedEventId(null), 2000);
    } catch (err) {
      alert("הקישור הוא: " + url);
    }
  };
  const copyInviteLink = async (eventId) => {
    const url = buildInviteLink(window.location.origin, eventId);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInviteId(eventId);
      setTimeout(() => setCopiedInviteId(null), 2000);
    } catch (err) {
      alert("הקישור הוא: " + url);
    }
  };
  // ההודעה המלאה (שם האירוע, פרטים, קישור ועזרה לקישור לא לחיץ) — למי שמזמין
  // ממספר שלא שמור אצל האורחים. event הוא שורת האירוע מהרשימה.
  const inviteMessageFor = (event) =>
    buildGeneralInviteMessage({ event, origin: window.location.origin });
  const copyInviteMessage = async (event) => {
    try {
      await navigator.clipboard.writeText(inviteMessageFor(event));
      setCopiedInviteMessageId(event.id);
      setTimeout(() => setCopiedInviteMessageId(null), 2000);
    } catch {
      showToast("לא ניתן להעתיק", "error");
    }
  };

  const handleInviteImageUpload = async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    // מאפשר לבחור שוב את אותו קובץ אחרי כישלון.
    input.value = "";
    if (!file) return;
    if (!isAllowedImageType(file)) {
      showToast("יש להעלות קובץ תמונה בלבד", "error");
      return;
    }
    const uploadEventId = selectedEvent.id;
    // לאירוע שלא נשמר אין מזהה, ושם הקובץ חייב להיות קשור לאירוע.
    if (!uploadEventId) return;
    setUploadingAsset(true);
    try {
      // isAllowedImageType כבר הבטיח שהסוג או הסיומת ברשימה המותרת.
      const fileExt =
        INVITE_IMAGE_EXTENSIONS[file.type] ||
        file.name.split(".").pop().toLowerCase();
      const fileName = `${uploadEventId}_${Date.now()}.${fileExt}`;
      const { error: uploadError } = await supabase.storage
        .from("event-assets")
        .upload(fileName, file);
      if (uploadError) throw uploadError;
      const {
        data: { publicUrl },
      } = supabase.storage.from("event-assets").getPublicUrl(fileName);
      // המנהל עבר לאירוע אחר בזמן ההעלאה — לא כותבים את התמונה לטופס שלו.
      if (activeEventIdRef.current !== uploadEventId) return;
      // updater פונקציונלי: formData מה-closure הוא מלפני ה-await, ושינויים
      // שהמנהל הקליד בזמן ההעלאה (שם, תאריך, צבעים) היו נדרסים.
      setFormData((prev) => ({
        ...prev,
        design_config: { ...prev.design_config, invite_image: publicUrl },
      }));
    } catch (error) {
      showToast("שגיאה בהעלאת התמונה", "error");
      console.error(error);
    } finally {
      setUploadingAsset(false);
    }
  };

  const applyColorPreset = (preset) => {
    setFormData((prev) => ({
      ...prev,
      design_config: {
        ...prev.design_config,
        colors: { primary: preset.primary, background: preset.background },
      },
    }));
  };

  // הגלריה נטענת בעמודים (cursor על created_at) ובעמודות שהיא מציגה בלבד —
  // באירוע עם מאות תמונות, select("*") של הכל בבת אחת היה איטי וכבד.
  const loadGalleryPage = async (cursor = null) => {
    const eventId = selectedEvent.id;
    setGalleryLoading(true);
    try {
      let query = supabase
        .from("photos")
        .select("id, image_url, guest_name, created_at, media_type")
        .eq("event_id", eventId)
        .order("created_at", { ascending: false })
        .limit(GALLERY_PAGE_SIZE);
      if (cursor) query = query.lt("created_at", cursor);
      const { data, error } = await query;
      if (error) throw error;
      if (activeEventIdRef.current !== eventId) return;
      const rows = data || [];
      setGalleryPhotos((prev) => (cursor ? [...prev, ...rows] : rows));
      setGalleryHasMore(rows.length === GALLERY_PAGE_SIZE);
    } catch (error) {
      console.error(error);
      showToast("לא הצלחנו לטעון את התמונות", "error");
    } finally {
      setGalleryLoading(false);
    }
  };

  const openGallery = () => {
    setIsGalleryOpen(true);
    setGalleryPhotos([]);
    setGalleryHasMore(false);
    setGalleryTotal(null);
    loadGalleryPage();
    const eventId = selectedEvent?.id;
    countGalleryMedia(eventId)
      .then((count) => {
        if (activeEventIdRef.current === eventId) setGalleryTotal(count);
      })
      .catch((error) => console.error(error));
  };

  // ה-ZIP צריך את כל התמונות, לא רק את העמודים שנטענו לגלריה. קובץ שנכשל
  // מדולג (ראו lib/galleryZip.js), והמנהל מקבל ספירה של מה שלא נכנס.
  const downloadGallery = async () => {
    if (zipProgress) return;
    setZipProgress({ done: 0, total: galleryTotal ?? 0 });
    try {
      const { total, added, failed } = await downloadGalleryZip({
        eventId: selectedEvent.id,
        eventName: formData.name,
        onProgress: setZipProgress,
      });
      setGalleryTotal(total);
      if (total === 0) {
        showToast("עדיין אין תמונות באלבום", "warning");
      } else if (added === 0) {
        showToast("לא הצלחנו להוריד אף קובץ. נסו שוב.", "error");
      } else if (failed > 0) {
        showToast(
          `הורדו ${added} קבצים. ${failed} לא הצליחו ודולגו.`,
          "warning",
        );
      } else {
        showToast(`הורדו ${added} קבצים ✓`, "success");
      }
    } catch (error) {
      console.error(error);
      showToast("שגיאה בהכנת קובץ ה-ZIP", "error");
    } finally {
      setZipProgress(null);
    }
  };

  // "link" | "message" | null — איזה משני כפתורי ההעתקה הצליח זה עתה.
  const copyGalleryText = async (kind) => {
    const origin = window.location.origin;
    const text =
      kind === "message"
        ? buildGalleryThankYouMessage({
            event: { id: selectedEvent.id, name: formData?.name },
            origin,
          })
        : buildAlbumLink(origin, selectedEvent.id);
    try {
      await navigator.clipboard.writeText(text);
      setGalleryLinkCopied(kind);
      setTimeout(() => setGalleryLinkCopied(null), 2000);
    } catch {
      showToast("לא ניתן להעתיק", "error");
    }
  };
  const handleDeletePhoto = async (photo) => {
    const label = isVideoMedia(photo) ? "הסרטון" : "התמונה";
    if (!window.confirm(`למחוק את ${label} של ${photo.guest_name}?`)) return;
    try {
      await mustAffectRows(supabase.from("photos").delete().eq("id", photo.id));
    } catch (error) {
      alert(error.message);
      return;
    }
    setGalleryPhotos((prev) => prev.filter((p) => p.id !== photo.id));
    setGalleryTotal((prev) => (prev ? prev - 1 : prev));
    setEventStats((prev) => ({
      ...prev,
      photos: Math.max(0, prev.photos - 1),
    }));

    // השורה נמחקת קודם: אם מחיקת הקובץ תיכשל נשאר רק קובץ יתום, ולא שורה
    // בגלריה שמצביעה על קובץ שאיננו.
    await removeRowFile({
      bucket: EVENT_ASSETS_BUCKET,
      table: "photos",
      column: "image_url",
      url: photo.image_url,
      isOwnPath: isEventPhotoPath,
    });
  };

  // רצה אחרי מחיקת השורה. שורה מזויפת יכולה להצביע על קובץ של אורח אחר,
  // ולכן הקובץ נמחק רק אם הוא שייך לאירוע ואף שורה אחרת לא משתמשת בו.
  // מחזיר false רק כשקובץ שהיה צריך להימחק נשאר באחסון.
  const removeRowFile = async ({ bucket, table, column, url, isOwnPath }) => {
    const path = storagePathFromUrl(bucket, url);
    if (!path || !isOwnPath(path, selectedEvent.id)) return true;
    // כתובת לא קנונית (query, קידוד) מובילה לאותו קובץ אבל לא נספרת למטה.
    if (supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl !== url)
      return true;
    const { count, error: countError } = await supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq(column, url);
    if (!countError && count > 0) return true;
    // מחיקה שנחסמה מחזירה מערך ריק בלי שגיאה.
    const { data: removed, error: removeError } = countError
      ? { error: countError }
      : await supabase.storage.from(bucket).remove([path]);
    if (removeError || !removed?.length) {
      console.error("File not removed:", removeError || path);
      showToast("התוכן הוסר, אך הקובץ לא נמחק מהאחסון", "warning");
      return false;
    }
    return true;
  };

  const openSeatingManager = async () => {
    setSeatingText("");
    setIsSeatingModalOpen(true);
    setSeatingLoading(true);
    const eventId = selectedEvent.id;
    try {
      const { data, count, error } = await supabase
        .from("seating")
        .select("id, guest_name, table_number", { count: "exact" })
        .eq("event_id", eventId)
        .order("guest_name", { ascending: true });
      if (error) throw error;
      // הרשימה הזו מזינה את ה-diff של ייבוא הקובץ: רשימה של אירוע קודם הייתה
      // מעדכנת שורות שלו במקום להוסיף לאירוע הנוכחי.
      if (activeEventIdRef.current !== eventId) return;
      setSeatingGuests(data || []);
      setSavedGuestsCount(count || 0);
    } catch (error) {
      console.error(error);
    } finally {
      setSeatingLoading(false);
    }
  };
  // הדבקה וייבוא מקובץ עוברים באותו תכנון (lib/seatingMatch.js): שם שכבר
  // ברשימה מתעדכן, וכל שורה קיימת נתפסת פעם אחת לכל היותר — כך שתי שורות
  // "הילה אביעד" מתחלקות בין שתי ההילות במקום לדרוס את אותה שורה פעמיים.
  // seatingGuests היא הרשימה של האירוע הנוכחי (openSeatingManager).
  const applySeatingRows = async (rows) => {
    const plan = planSeatingAssignments(seatingGuests, rows);
    if (plan.toInsert.length > 0) {
      await throwIfError(
        supabase
          .from("seating")
          .insert(
            plan.toInsert.map((row) => ({ event_id: selectedEvent.id, ...row })),
          ),
      );
    }
    for (const row of plan.toUpdate) {
      await mustAffectRows(
        supabase
          .from("seating")
          .update({ table_number: row.table_number })
          .eq("id", row.id),
      );
    }
    return plan;
  };
  const seatingResultMessage = (plan) =>
    `נוספו ${plan.toInsert.length}, עודכנו ${plan.toUpdate.length}` +
    (plan.unchanged ? `, ללא שינוי ${plan.unchanged}` : "");

  const handleSaveSeating = async () => {
    if (!seatingText.trim()) return alert("אנא הדבק רשימה");
    const rows = parseSeatingPaste(seatingText);
    if (rows.length === 0) return alert("לא זיהינו שמות בפורמט תקין");
    setSeatingLoading(true);
    try {
      const plan = await applySeatingRows(rows);
      await openSeatingManager();
      showToast(seatingResultMessage(plan), "success");
    } catch (error) {
      console.error(error);
      showToast("שמירת ההושבה נכשלה", "error");
      // חלק מהשורות אולי נשמר — טוענים מחדש כדי שהרשימה תשקף את ה-DB.
      await openSeatingManager();
    } finally {
      setSeatingLoading(false);
    }
  };
  // --- ייבוא הושבה מקובץ (xlsx / csv / Google Sheets) ---
  const resetSeatingImport = () => {
    setSeatingPreview(null);
    setSeatingFileName("");
    setSeatingParsing(false);
  };

  const handleSeatingFile = async (file) => {
    if (!file) return;
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      showToast("קובץ לא נתמך — יש להעלות xlsx או csv", "warning");
      return;
    }
    setSeatingParsing(true);
    setSeatingFileName(file.name);
    try {
      const result = await parseSeatingFile(file);
      if (result.rows.length === 0) {
        showToast("לא נמצאו שורות בקובץ", "warning");
        resetSeatingImport();
        return;
      }
      setSeatingPreview(result);
    } catch (error) {
      console.error(error);
      showToast("לא הצלחנו לקרוא את הקובץ", "error");
      resetSeatingImport();
    } finally {
      setSeatingParsing(false);
    }
  };

  // אין unique constraint על (event_id, guest_name) — ובכוונה, כי שני אורחים
  // באותו שם הם מצב תקין. לכן במקום upsert: applySeatingRows. כך ייבוא חוזר
  // של אותו קובץ לא מכפיל את הרשימה.
  const confirmSeatingImport = async () => {
    if (!seatingPreview) return;
    const valid = seatingPreview.rows.filter(isValidSeatingRow);
    if (valid.length === 0) {
      showToast("אין שורות תקינות לייבוא", "warning");
      return;
    }
    setSeatingImporting(true);
    try {
      const plan = await applySeatingRows(valid);
      resetSeatingImport();
      await openSeatingManager();
      showToast(seatingResultMessage(plan), "success");
    } catch (error) {
      console.error(error);
      showToast("הייבוא נכשל", "error");
      await openSeatingManager();
    } finally {
      setSeatingImporting(false);
    }
  };

  const handleDeleteGuest = async (guestId, name) => {
    if (!window.confirm(`למחוק את ${name}?`)) return;
    try {
      await mustAffectRows(supabase.from("seating").delete().eq("id", guestId));
      setSeatingGuests((prev) => prev.filter((g) => g.id !== guestId));
      setSavedGuestsCount((prev) => prev - 1);
    } catch (error) {
      console.error(error);
      alert("שגיאה במחיקת האורח");
    }
  };
  const startEditingGuest = (guest) => {
    setEditingGuestId(guest.id);
    setEditGuestName(guest.guest_name);
    setEditGuestTable(guest.table_number);
  };
  const saveGuestEdit = async (guestId) => {
    if (!editGuestName.trim() || !editGuestTable.trim())
      return alert("שדות חסרים");
    try {
      const { error } = await supabase
        .from("seating")
        .update({ guest_name: editGuestName, table_number: editGuestTable })
        .eq("id", guestId);
      if (error) throw error;
      setSeatingGuests((prev) =>
        prev.map((g) =>
          g.id === guestId
            ? { ...g, guest_name: editGuestName, table_number: editGuestTable }
            : g,
        ),
      );
      setEditingGuestId(null);
    } catch (error) {
      alert("שגיאה בעדכון");
    }
  };

  const openDatingManager = async () => {
    setIsDatingManagerOpen(true);
    setDatingLoading(true);
    const eventId = selectedEvent.id;
    try {
      const { data } = await supabase
        .from("dating_profiles")
        .select("id, name, age, connection, location, bio, photo_url, seeking")
        .eq("event_id", eventId)
        .order("created_at", { ascending: false });
      if (activeEventIdRef.current !== eventId) return;
      setDatingProfiles(data || []);
    } catch (error) {
      console.error(error);
    } finally {
      setDatingLoading(false);
    }
  };
  const handleDeleteDatingProfile = async (profileId, name) => {
    if (!window.confirm(`למחוק את הפרופיל של ${name}?`)) return;
    try {
      await mustAffectRows(
        supabase.from("dating_profiles").delete().eq("id", profileId),
      );
      setDatingProfiles((prev) => prev.filter((p) => p.id !== profileId));
      setEventStats((prev) => ({
        ...prev,
        dating: Math.max(0, prev.dating - 1),
      }));
    } catch (error) {
      console.error(error);
      alert("תקלה במחיקה");
    }
  };

  const openRideshareManager = async () => {
    setIsRideshareManagerOpen(true);
    setRideshareLoading(true);
    const eventId = selectedEvent.id;
    try {
      const { data } = await supabase
        .from("rideshares")
        .select(
          "id, guest_name, phone, role, direction, from_location, to_location",
        )
        .eq("event_id", eventId)
        .order("created_at", { ascending: false });
      if (activeEventIdRef.current !== eventId) return;
      setRideshareList(data || []);
    } catch (error) {
      console.error(error);
    } finally {
      setRideshareLoading(false);
    }
  };

  const handleDeleteRideshare = async (id, name) => {
    if (!window.confirm(`למחוק את המודעה של ${name}?`)) return;
    try {
      await mustAffectRows(supabase.from("rideshares").delete().eq("id", id));
      setRideshareList((prev) => prev.filter((r) => r.id !== id));
    } catch (error) {
      console.error(error);
      alert("תקלה במחיקה");
    }
  };

  const openIcebreakerManager = async () => {
    setIsIcebreakerModalOpen(true);
    setIcebreakerLoading(true);
    const eventId = selectedEvent.id;
    try {
      const { data } = await supabase
        .from("icebreaker_missions")
        .select("id, content")
        .eq("event_id", eventId)
        .order("created_at", { ascending: false });
      if (activeEventIdRef.current !== eventId) return;
      setIcebreakerMissions(data || []);
    } catch (error) {
      console.error(error);
    } finally {
      setIcebreakerLoading(false);
    }
  };
  const handleAddMission = async () => {
    if (!newMissionText.trim()) return;
    setIcebreakerLoading(true);
    try {
      const { data, error } = await supabase
        .from("icebreaker_missions")
        .insert([
          { event_id: selectedEvent.id, content: newMissionText.trim() },
        ])
        .select("id, content");
      if (error) throw error;
      setIcebreakerMissions((prev) => [data[0], ...prev]);
      setNewMissionText("");
    } catch (error) {
      alert("שגיאה בהוספת משימה");
    } finally {
      setIcebreakerLoading(false);
    }
  };
  const handleDeleteMission = async (missionId) => {
    if (!window.confirm("בטוח שרוצים למחוק משימה זו?")) return;
    try {
      await mustAffectRows(
        supabase.from("icebreaker_missions").delete().eq("id", missionId),
      );
      setIcebreakerMissions((prev) => prev.filter((m) => m.id !== missionId));
    } catch (error) {
      console.error(error);
      alert("תקלה במחיקה");
    }
  };
  const loadPreset = async (presetType) => {
    const missionsToAdd = MISSION_PRESETS[presetType];
    if (!missionsToAdd) return;
    if (!window.confirm(`להוסיף משימות מוכנות לבנק?`)) return;
    setIcebreakerLoading(true);
    try {
      const inserts = missionsToAdd.map((content) => ({
        event_id: selectedEvent.id,
        content,
      }));
      const { data, error } = await supabase
        .from("icebreaker_missions")
        .insert(inserts)
        .select("id, content");
      if (error) throw error;
      setIcebreakerMissions((prev) => [...data, ...prev]);
      alert("החבילה נטענה!");
    } catch (error) {
      alert("שגיאה בטעינת החבילה");
    } finally {
      setIcebreakerLoading(false);
    }
  };
  const openIcebreakerUserManager = async () => {
    setIsIcebreakerUserManagerOpen(true);
    setIcebreakerUsersLoading(true);
    const eventId = selectedEvent.id;
    try {
      const { data } = await supabase
        .from("icebreaker_profiles")
        .select("id, name")
        .eq("event_id", eventId)
        .order("created_at", { ascending: false });
      if (activeEventIdRef.current !== eventId) return;
      setIcebreakerProfiles(data || []);
    } catch (error) {
      console.error(error);
    } finally {
      setIcebreakerUsersLoading(false);
    }
  };
  const handleDeleteIcebreakerProfile = async (profileId, name) => {
    if (!window.confirm(`למחוק את ${name} מהמשחק?`)) return;
    try {
      await mustAffectRows(
        supabase.from("icebreaker_profiles").delete().eq("id", profileId),
      );
      setIcebreakerProfiles((prev) => prev.filter((p) => p.id !== profileId));
    } catch (error) {
      console.error(error);
      alert("תקלה במחיקה");
    }
  };

  // קיר התהילה הציבורי מציג כל התאמה עם status = 'completed' (ראו fetchFeed
  // ב-Icebreaker.jsx), ולכן זה גם מה שנטען כאן — בלי ה-limit של הפיד.
  const openWallOfFameManager = async () => {
    setIsWallOfFameOpen(true);
    setWallLoading(true);
    const eventId = selectedEvent.id;
    try {
      const [matchesRes, profilesRes] = await Promise.all([
        supabase
          .from("icebreaker_matches")
          .select(
            "id, guest1_id, guest2_id, mission_text, photo_url, completed_at",
          )
          .eq("event_id", eventId)
          .eq("status", "completed")
          .order("completed_at", { ascending: false }),
        supabase
          .from("icebreaker_profiles")
          .select("guest_id, name")
          .eq("event_id", eventId),
      ]);
      if (activeEventIdRef.current !== eventId) return;
      if (matchesRes.error) throw matchesRes.error;
      if (profilesRes.error) throw profilesRes.error;
      // אורח שפרש מהמשחק כבר לא ב-icebreaker_profiles, אבל ההוכחה שלו נשארת.
      const names = new Map(
        (profilesRes.data || []).map((p) => [p.guest_id, p.name]),
      );
      setWallEntries(
        (matchesRes.data || []).map((m) => ({
          ...m,
          guest1_name: names.get(m.guest1_id) || "אורח/ת שפרש/ה",
          guest2_name: names.get(m.guest2_id) || "אורח/ת שפרש/ה",
        })),
      );
    } catch (error) {
      console.error(error);
      showToast("לא הצלחנו לטעון את קיר התהילה", "error");
    } finally {
      setWallLoading(false);
    }
  };

  // מוחקים את שורת ההתאמה ולא מאפסים אותה: למנהל יש רק DELETE על
  // icebreaker_matches (UPDATE שמור למשתתפים), ואיפוס ל-pending היה מחזיר
  // לשני האורחים "משימה פעילה" שכבר ביצעו. השורה נמחקת קודם — אם מחיקת
  // הקובץ תיכשל אחריה, הקיר כבר נקי ונשאר רק קובץ יתום באחסון.
  const handleDeleteWallEntry = async (entry) => {
    if (
      !window.confirm(
        `להסיר את המשימה של ${entry.guest1_name} ו-${entry.guest2_name} מקיר התהילה? התמונה תימחק לצמיתות.`,
      )
    )
      return;
    setDeletingWallEntryId(entry.id);
    try {
      await mustAffectRows(
        supabase.from("icebreaker_matches").delete().eq("id", entry.id),
      );
    } catch (error) {
      console.error(error);
      showToast(
        error.message === NOT_APPLIED_MESSAGE
          ? NOT_APPLIED_MESSAGE
          : "המחיקה נכשלה, נסו שוב",
        "error",
      );
      setDeletingWallEntryId(null);
      return;
    }
    setWallEntries((prev) => prev.filter((e) => e.id !== entry.id));

    const fileRemoved = await removeRowFile({
      bucket: ICEBREAKER_BUCKET,
      table: "icebreaker_matches",
      column: "photo_url",
      url: entry.photo_url,
      isOwnPath: isEventProofPath,
    });
    if (fileRemoved) showToast("המשימה הוסרה מקיר התהילה", "success");
    setDeletingWallEntryId(null);
  };

  // פונקציות המודרציה
  const openReportsManager = async () => {
    setIsReportsModalOpen(true);
    setReportsLoading(true);
    const eventId = selectedEvent.id;
    try {
      const { data, error } = await supabase
        .from("reports")
        .select("id, item_type, reported_item_id, created_at")
        .eq("event_id", eventId)
        .eq("status", "pending")
        .order("created_at", { ascending: false });
      if (error) throw error;
      if (activeEventIdRef.current !== eventId) return;
      setReportsList(data || []);
    } catch (error) {
      console.error(error);
    } finally {
      setReportsLoading(false);
    }
  };

  const handleResolveReport = async (reportId, action, itemType, itemId) => {
    try {
      if (action === "delete_item") {
        if (
          !window.confirm(
            "פעולה בלתי הפיכה! האם למחוק את התוכן שדווח מהמערכת לחלוטין?",
          )
        )
          return;

        // 0 שורות כאן הוא מצב תקין: התוכן כבר נמחק (למשל האורח הסיר את
        // התמונה בעצמו). שגיאה אמיתית עוצרת לפני סגירת הדיווח, כדי שדיווח לא
        // יסומן "טופל" בזמן שהתוכן הפוגעני עדיין באוויר.
        const table =
          itemType === "photo"
            ? "photos"
            : itemType === "icebreaker"
              ? "icebreaker_matches"
              : null;
        if (table) {
          const { data: deleted, error: deleteError } = await supabase
            .from(table)
            .delete()
            .eq("id", itemId)
            .select(itemType === "photo" ? "id, image_url" : "id, photo_url");
          if (deleteError) throw deleteError;
          alert(
            deleted?.length
              ? "התוכן הפוגעני נמחק בהצלחה."
              : "התוכן כבר לא קיים במערכת — הדיווח ייסגר.",
          );
          if (deleted?.length) {
            await removeRowFile(
              itemType === "photo"
                ? {
                    bucket: EVENT_ASSETS_BUCKET,
                    table,
                    column: "image_url",
                    url: deleted[0].image_url,
                    isOwnPath: isEventPhotoPath,
                  }
                : {
                    bucket: ICEBREAKER_BUCKET,
                    table,
                    column: "photo_url",
                    url: deleted[0].photo_url,
                    isOwnPath: isEventProofPath,
                  },
            );
          }
        }
      }

      await mustAffectRows(
        supabase
          .from("reports")
          // ה-check constraint reports_status מתיר רק pending / reviewed /
          // dismissed. "resolved" נדחה ב-23514, והדיווח נשאר פתוח לתמיד.
          .update({
            status: action === "delete_item" ? "reviewed" : "dismissed",
          })
          .eq("id", reportId),
      );
      setReportsList((prev) => prev.filter((r) => r.id !== reportId));
      setEventStats((prev) => ({
        ...prev,
        reports: Math.max(0, prev.reports - 1),
      }));
    } catch (error) {
      console.error(error);
      alert("שגיאה בטיפול בדיווח");
    }
  };

  // פונקציות ניהול ברכות (Blessings)
  const openBlessingsManager = async () => {
    setIsBlessingsManagerOpen(true);
    setBlessingsLoading(true);
    const eventId = selectedEvent.id;
    try {
      const { data, error } = await supabase
        .from("blessings")
        .select("id, guest_name, message, image_url, created_at")
        .eq("event_id", eventId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      if (activeEventIdRef.current !== eventId) return;
      setBlessingsList(data || []);
    } catch (error) {
      console.error(error);
    } finally {
      setBlessingsLoading(false);
    }
  };

  const handleDeleteBlessing = async (blessingId, name) => {
    if (!window.confirm(`האם אתה בטוח שברצונך למחוק את הברכה של ${name}?`))
      return;
    try {
      await mustAffectRows(
        supabase.from("blessings").delete().eq("id", blessingId),
      );
      setBlessingsList((prev) => prev.filter((b) => b.id !== blessingId));
      setEventStats((prev) => ({
        ...prev,
        blessings: Math.max(0, prev.blessings - 1),
      }));
    } catch (error) {
      console.error(error);
      alert("שגיאה במחיקת הברכה");
    }
  };

  const startEditingBlessing = (blessing) => {
    setEditingBlessingId(blessing.id);
    setEditBlessingName(blessing.guest_name);
    setEditBlessingMessage(blessing.message);
  };

  const saveBlessingEdit = async (blessingId) => {
    if (!editBlessingName.trim() || !editBlessingMessage.trim())
      return alert("חובה להזין שם ותוכן ברכה");
    try {
      await mustAffectRows(
        supabase
          .from("blessings")
          .update({
            guest_name: editBlessingName,
            message: editBlessingMessage,
          })
          .eq("id", blessingId),
      );

      setBlessingsList((prev) =>
        prev.map((b) =>
          b.id === blessingId
            ? {
                ...b,
                guest_name: editBlessingName,
                message: editBlessingMessage,
              }
            : b,
        ),
      );
      setEditingBlessingId(null);
    } catch (error) {
      alert("שגיאה בעדכון הברכה");
    }
  };

  if (authLoading)
    return (
      <div className="min-h-screen flex items-center justify-center bg-clay-page">
        <Loader2 className="animate-spin text-clay-ink" size={48} />
      </div>
    );
  if (!session) {
    return (
      <div
        className="min-h-screen bg-clay-page-end flex items-center justify-center p-4"
        dir="rtl"
      >
        <form
          onSubmit={handleLogin}
          className="bg-clay-surface p-10 rounded-clay-lg shadow-clay-lg w-full max-w-md"
        >
          <div className="text-center mb-8">
            <h1 className="text-3xl font-black text-slate-800">
              Event Manager
            </h1>
            <p className="text-clay-muted mt-2">ניהול מערכת האירועים שלך</p>
          </div>
          <div className="space-y-4">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="אימייל"
              className="w-full p-4 bg-clay-well shadow-clay-inset rounded-2xl outline-none focus:ring-2 focus:ring-clay-ink/40 transition-all"
              dir="ltr"
              required
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="סיסמה"
              className="w-full p-4 bg-clay-well shadow-clay-inset rounded-2xl outline-none focus:ring-2 focus:ring-clay-ink/40 transition-all"
              dir="ltr"
              required
            />
            {loginError && (
              <p className="text-rose-700 text-sm font-bold text-center mt-2 animate-in fade-in">
                {loginError}
              </p>
            )}
            <button
              type="submit"
              className="w-full bg-clay-ink hover:bg-clay-ink-hover text-white shadow-clay-btn font-bold py-4 rounded-full transition-all mt-2"
            >
              התחבר למערכת
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-clay-page p-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] md:p-8"
      dir="rtl"
    >
      {!selectedEvent && (
        <div className="max-w-6xl mx-auto space-y-8 animate-in fade-in">
          <div className="flex flex-col md:flex-row justify-between items-center bg-clay-surface p-8 rounded-[2rem] shadow-clay-sm gap-6">
            <div>
              <h1 className="text-4xl font-black text-slate-900">לוח בקרה</h1>
              <p className="text-clay-muted font-medium text-lg mt-1">
                מערכת ה-SaaS שלך לניהול חוויות
              </p>
            </div>
            <div className="flex gap-4 w-full md:w-auto">
              <button
                onClick={handleCreateNew}
                className="flex-1 md:flex-none bg-clay-ink hover:bg-clay-ink-hover text-white shadow-clay-btn px-8 py-4 rounded-full flex items-center justify-center gap-2 font-bold transition-all"
              >
                <Plus size={22} /> אירוע חדש
              </button>
              <button
                onClick={() => supabase.auth.signOut()}
                className="bg-clay-chip p-4 rounded-2xl text-slate-600 hover:bg-slate-200 transition-colors"
                title="התנתק"
              >
                <LogOut size={22} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {dataLoading ? (
              <Loader2
                className="animate-spin text-clay-ink mx-auto col-span-full"
                size={48}
              />
            ) : (
              events.map((event) => (
                <div
                  key={event.id}
                  className="bg-clay-surface p-8 rounded-[2rem] shadow-clay-sm flex flex-col group hover:shadow-clay-lg transition-all relative overflow-hidden"
                >
                  <div className="absolute top-0 right-0 w-32 h-32 bg-clay-well rounded-bl-full -z-10 transition-transform group-hover:scale-110"></div>
                  <div className="flex items-center gap-4 mb-6">
                    <div className="bg-clay-well shadow-clay-inset p-4 rounded-2xl text-clay-ink">
                      <Calendar size={28} />
                    </div>
                    <div>
                      <h3 className="font-black text-2xl text-slate-800 line-clamp-1">
                        {event.name}
                      </h3>
                      <p className="text-clay-muted font-medium">
                        {new Date(event.event_date).toLocaleDateString("he-IL")}
                      </p>
                    </div>
                  </div>
                  {event.short_code && (
                    <div className="bg-clay-well border border-clay-well-deep rounded-xl p-3 mb-4 text-center">
                      <span className="text-xs text-clay-muted font-bold block mb-1">
                        קוד לאורחים:
                      </span>
                      <span className="font-mono text-xl font-black text-clay-ink tracking-widest">
                        {event.short_code}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 mt-auto">
                    <button
                      onClick={() => handleManageEvent(event)}
                      className="col-span-2 text-white py-3 rounded-full font-bold bg-clay-ink hover:bg-clay-ink-hover shadow-clay-btn transition-all flex justify-center items-center gap-2"
                    >
                      <Settings size={18} /> ניהול אירוע
                    </button>
                    <button
                      onClick={() => copyEventLink(event.id)}
                      className={`min-h-11 py-2 rounded-xl transition-all border flex justify-center items-center gap-2 text-sm font-bold ${copiedEventId === event.id ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-clay-surface border-clay-line text-slate-600 hover:border-clay-ink hover:text-clay-ink"}`}
                      title="העתק קישור לאפליקציה"
                    >
                      {copiedEventId === event.id ? (
                        <Check size={16} />
                      ) : (
                        <Share2 size={16} />
                      )}{" "}
                      אפליקציה
                    </button>
                    <button
                      onClick={() => copyInviteLink(event.id)}
                      className={`min-h-11 py-2 rounded-xl transition-all border flex justify-center items-center gap-2 text-sm font-bold ${copiedInviteId === event.id ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-clay-chip border-clay-line text-slate-700 hover:border-clay-ink hover:text-clay-ink"}`}
                      title="העתק קישור לדף ההזמנה"
                    >
                      {copiedInviteId === event.id ? (
                        <Check size={16} />
                      ) : (
                        <Link size={16} />
                      )}{" "}
                      הזמנה
                    </button>
                    <button
                      onClick={() => copyInviteMessage(event)}
                      className={`min-h-11 py-2 rounded-xl transition-all border flex justify-center items-center gap-2 text-sm font-bold ${copiedInviteMessageId === event.id ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-clay-surface border-clay-line text-slate-600 hover:border-clay-ink hover:text-clay-ink"}`}
                      title="העתק הודעת הזמנה מלאה לשליחה"
                    >
                      {copiedInviteMessageId === event.id ? (
                        <Check size={16} />
                      ) : (
                        <Copy size={16} />
                      )}{" "}
                      הודעה
                    </button>
                    <a
                      href={buildWhatsAppSendUrl(null, inviteMessageFor(event))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-11 py-2 rounded-xl transition-all flex justify-center items-center gap-2 text-sm font-bold bg-emerald-700 text-white hover:bg-emerald-800"
                      title="שליחת הודעת ההזמנה בוואטסאפ"
                    >
                      <MessageCircle size={16} /> וואטסאפ
                    </a>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {selectedEvent && (
        <div className="max-w-5xl mx-auto animate-in slide-in-from-bottom-8 duration-500">
          <button
            onClick={() => setSelectedEvent(null)}
            className="flex items-center gap-2 min-h-11 text-clay-muted hover:text-slate-900 font-bold mb-4 transition-colors"
          >
            <ChevronRight size={20} /> חזרה לכל האירועים
          </button>

          <div className="bg-clay-surface rounded-clay-lg shadow-clay overflow-hidden mb-8">
            <div className="p-8 md:p-10 border-b border-clay-well-deep bg-clay-well flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
              <div>
                <h2 className="text-3xl font-black text-slate-900">
                  {selectedEvent.isNew
                    ? "יצירת אירוע חדש"
                    : `ניהול: ${formData.name}`}
                </h2>
                <p className="text-clay-muted mt-2">
                  הגדרות כלליות, עיצוב ומודולים
                </p>
              </div>
              <div className="flex gap-3 w-full md:w-auto">
                {!selectedEvent.isNew && (
                  <button
                    onClick={handleDelete}
                    disabled={saving}
                    className="p-4 bg-rose-50 text-rose-700 rounded-2xl hover:bg-rose-100 transition-all border border-rose-100"
                    title="מחק אירוע לחלוטין"
                  >
                    <Trash2 size={22} />
                  </button>
                )}
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="flex-1 md:flex-none bg-clay-ink hover:bg-clay-ink-hover text-white shadow-clay-btn px-8 py-4 rounded-full font-black flex justify-center items-center gap-2 transition-all"
                >
                  {saving ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <>
                      <Save size={22} /> שמור שינויים
                    </>
                  )}
                </button>
              </div>
            </div>

            {!selectedEvent.isNew && (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 p-8 md:p-10 pb-0">
                {/* המספר לאולם: מנות בתשלום בלבד, בלי ילדים עד גיל 5 */}
                <div className="bg-clay-surface shadow-clay-sm p-4 rounded-2xl flex items-center gap-4 hover:shadow-clay-md transition-shadow">
                  <div className="bg-blue-500 text-white p-3 rounded-xl">
                    <Users size={20} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-clay-muted">
                      סה״כ מנות (מעל גיל 5)
                    </p>
                    <p className="text-2xl font-black text-blue-700">
                      {eventStats.meals}
                    </p>
                  </div>
                </div>
                <div className="bg-clay-surface shadow-clay-sm p-4 rounded-2xl flex items-center gap-4 hover:shadow-clay-md transition-shadow">
                  <div className="bg-amber-500 text-white p-3 rounded-xl">
                    <Baby size={20} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-clay-muted">
                      תינוקות (ללא מנה)
                    </p>
                    <p className="text-2xl font-black text-amber-700">
                      {eventStats.under5}
                    </p>
                  </div>
                </div>
                <div className="bg-clay-surface shadow-clay-sm p-4 rounded-2xl flex items-center gap-4 hover:shadow-clay-md transition-shadow">
                  <div className="bg-orange-500 text-white p-3 rounded-xl">
                    <ImageIcon size={20} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-clay-muted">
                      תמונות באלבום
                    </p>
                    <p className="text-2xl font-black text-orange-700">
                      {eventStats.photos}
                    </p>
                  </div>
                </div>
                <div className="bg-clay-surface shadow-clay-sm p-4 rounded-2xl flex items-center gap-4 hover:shadow-clay-md transition-shadow">
                  <div className="bg-purple-500 text-white p-3 rounded-xl">
                    <MessageCircle size={20} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-clay-muted">
                      ברכות באלבום
                    </p>
                    <p className="text-2xl font-black text-purple-700">
                      {eventStats.blessings}
                    </p>
                  </div>
                </div>
                <div className="bg-clay-surface shadow-clay-sm p-4 rounded-2xl flex items-center gap-4 hover:shadow-clay-md transition-shadow">
                  <div className="bg-rose-500 text-white p-3 rounded-xl">
                    <Heart size={20} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-clay-muted">
                      משתמשי דייטליין
                    </p>
                    <p className="text-2xl font-black text-rose-700">
                      {eventStats.dating}
                    </p>
                  </div>
                </div>
                <div className="bg-clay-surface shadow-clay-sm p-4 rounded-2xl flex items-center gap-4 hover:shadow-clay-md transition-shadow">
                  <div className="bg-slate-700 text-white p-3 rounded-xl">
                    <ShieldAlert size={20} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-clay-muted">
                      דיווחים פתוחים
                    </p>
                    <p className="text-2xl font-black text-slate-700">
                      {eventStats.reports}
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="p-8 md:p-10 grid grid-cols-1 lg:grid-cols-3 gap-12">
              <div className="lg:col-span-1 space-y-6">
                <h3 className="text-xl font-black text-slate-800 border-b pb-4">
                  הגדרות ועיצוב
                </h3>

                <div className="space-y-2">
                  <label className="text-sm font-bold text-slate-700">
                    שם האירוע
                  </label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) =>
                      setFormData({ ...formData, name: e.target.value })
                    }
                    className="w-full p-4 bg-clay-well shadow-clay-inset rounded-2xl focus:ring-2 focus:ring-clay-ink/40 outline-none"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-bold text-slate-700">
                    תאריך
                  </label>
                  <input
                    type="date"
                    value={formData.event_date}
                    onChange={(e) =>
                      setFormData({ ...formData, event_date: e.target.value })
                    }
                    className="w-full p-4 bg-clay-well shadow-clay-inset rounded-2xl focus:ring-2 focus:ring-clay-ink/40 outline-none"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-bold text-slate-700">
                    מיקום / כתובת האולם (לניווט ב-Waze)
                  </label>
                  <input
                    type="text"
                    value={formData.location || ""}
                    onChange={(e) =>
                      setFormData({ ...formData, location: e.target.value })
                    }
                    placeholder="לדוגמה: אולמי שושנים, תל אביב"
                    className="w-full p-4 bg-clay-well shadow-clay-inset rounded-2xl focus:ring-2 focus:ring-clay-ink/40 outline-none text-sm"
                  />
                </div>

                {/* לוח זמנים: נשמר ב-design_config.schedule. שדה ריק מסיר את
                    השלב, ובלי שעות בכלל ההזמנה מוצגת כמו קודם. */}
                <div className="space-y-2 bg-clay-well shadow-clay-inset p-4 rounded-2xl">
                  <label className="text-sm font-bold text-slate-800 block">
                    לוח זמנים (אופציונלי)
                  </label>
                  <p className="text-xs text-clay-muted mb-3">
                    השעות יוצגו בהזמנה, בקישורי הקסם ובתצוגה המקדימה בוואטסאפ.
                    השאירו ריק כדי לא להציג.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    {SCHEDULE_FIELDS.map((field) => {
                      const inputId = `schedule-${field.label}`;
                      const value = getScheduleTime(
                        formData.design_config?.schedule,
                        field.label,
                      );
                      const setTime = (time) =>
                        setFormData((prev) => ({
                          ...prev,
                          design_config: {
                            ...prev.design_config,
                            schedule: setScheduleTime(
                              prev.design_config?.schedule,
                              field.label,
                              time,
                            ),
                          },
                        }));
                      return (
                        <div key={field.label} className="space-y-1 min-w-0">
                          <div className="flex items-center justify-between gap-2 min-h-6">
                            <label
                              htmlFor={inputId}
                              className="text-xs font-bold text-slate-700"
                            >
                              {field.label}
                            </label>
                            {/* בחלק מהדפדפנים (iOS) אין דרך נוחה לרוקן שדה שעה */}
                            {value && (
                              <button
                                type="button"
                                onClick={() => setTime("")}
                                className="text-xs font-bold text-clay-muted underline underline-offset-2"
                                aria-label={`ניקוי שעת ${field.label}`}
                              >
                                ניקוי
                              </button>
                            )}
                          </div>
                          <input
                            id={inputId}
                            type="time"
                            value={value}
                            onChange={(e) => setTime(e.target.value)}
                            className="w-full p-3 bg-clay-surface shadow-clay-inset rounded-xl focus:ring-2 focus:ring-clay-ink/40 outline-none text-sm font-black text-center"
                            dir="ltr"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2 bg-clay-well shadow-clay-inset p-4 rounded-2xl">
                  <label className="text-sm font-bold text-slate-800 block">
                    קוד כניסה לאורחים (אופציונלי)
                  </label>
                  <p className="text-xs text-clay-muted mb-3">
                    יאפשר לאורחים להיכנס לאפליקציה על ידי הקלדת קוד במקום סריקת
                    QR.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={formData.short_code || ""}
                      onChange={(e) =>
                        setFormData({ ...formData, short_code: e.target.value })
                      }
                      placeholder="למשל: DANI26 או 123456"
                      className="w-full p-4 bg-clay-surface shadow-clay-inset rounded-xl focus:ring-2 focus:ring-clay-ink/40 outline-none text-sm font-black tracking-widest text-center uppercase"
                      dir="ltr"
                      maxLength={10}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setFormData({
                          ...formData,
                          short_code: Math.floor(
                            100000 + Math.random() * 900000,
                          ).toString(),
                        })
                      }
                      className="bg-clay-ink hover:bg-clay-ink-hover text-white shadow-clay-btn px-4 rounded-xl font-bold transition-colors"
                    >
                      הגרל
                    </button>
                  </div>
                </div>

                {/* מתנה לזוג: תוסף שמודלק לכל אירוע (design_config.gift_enabled).
                    לכל ספק זוג קישורים (חתן, כלה) ו-QR יחיד מודפס שמחלק את
                    הסריקות ביניהם (lib/bitGift.js). כיבוי מסתיר הכל — בדשבורד,
                    בהזמנה וב-/g/ — אבל לא מוחק את הקישורים. */}
                <GiftModuleSettings
                  designConfig={formData.design_config}
                  onChange={updateDesignConfig}
                  canShowQr={Boolean(selectedEvent?.id)}
                  onOpenQr={setGiftQrProvider}
                />

                {giftQrProvider &&
                  selectedEvent?.id &&
                  isGiftEnabled(formData.design_config) && (
                    <Modal
                      open
                      onClose={() => setGiftQrProvider(null)}
                      title={`QR יחיד ל-${GIFT_PROVIDERS[giftQrProvider].label}`}
                      size="sm"
                    >
                      {(() => {
                        const { label } = GIFT_PROVIDERS[giftQrProvider];
                        const giftUrl = buildGiftLink(
                          window.location.origin,
                          giftQrProvider,
                          selectedEvent.id,
                        );
                        return (
                          <div className="flex flex-col items-center gap-4 text-center">
                            <QrCodeView
                              data={giftUrl}
                              size={260}
                              label={`קוד QR יחיד לתשלום ב-${label}`}
                            />
                            <p
                              className="text-xs text-clay-muted font-mono break-all"
                              dir="ltr"
                            >
                              {giftUrl}
                            </p>
                            <p className="text-xs text-clay-muted font-medium leading-relaxed">
                              להדפסה לשולחנות או לכניסה. כל סריקה פותחת לסירוגין
                              את הקישור של החתן ואת של הכלה. שינוי קישורים נכנס
                              לתוקף אחרי "שמירה" — בלי להדפיס מחדש.
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                downloadQrPng(
                                  giftUrl,
                                  `${giftQrProvider}-gift-qr`,
                                ).catch(() =>
                                  alert("הורדת הקוד נכשלה, נסו שוב"),
                                )
                              }
                              className="w-full flex items-center justify-center gap-2 bg-clay-ink hover:bg-clay-ink-hover text-white shadow-clay-btn py-3.5 rounded-xl font-bold transition-colors"
                            >
                              <Download size={18} /> הורדת PNG להדפסה
                            </button>
                          </div>
                        );
                      })()}
                    </Modal>
                  )}

                <div className="space-y-4 pt-2">
                  <div className="space-y-2">
                    <label className="text-sm font-bold text-slate-700 block">
                      צבע מיתוג עיקרי (Primary)
                    </label>
                    <div className="flex items-center gap-3">
                      <div
                        className="relative w-12 h-12 rounded-xl overflow-hidden border-2 border-clay-line shrink-0 shadow-clay-sm transition-colors"
                        style={{
                          backgroundColor:
                            formData.design_config.colors.primary,
                        }}
                      >
                        <input
                          type="color"
                          value={
                            /^#[0-9A-F]{6}$/i.test(
                              formData.design_config.colors.primary,
                            )
                              ? formData.design_config.colors.primary
                              : DEFAULT_PRIMARY
                          }
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              design_config: {
                                ...formData.design_config,
                                colors: {
                                  ...formData.design_config.colors,
                                  primary: e.target.value,
                                },
                              },
                            })
                          }
                          className="opacity-0 w-full h-full cursor-pointer absolute inset-0"
                          title="בחר צבע"
                        />
                      </div>
                      <input
                        type="text"
                        value={formData.design_config.colors.primary}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            design_config: {
                              ...formData.design_config,
                              colors: {
                                ...formData.design_config.colors,
                                primary: e.target.value,
                              },
                            },
                          })
                        }
                        placeholder="למשל: #8fa7b8 / rgb()"
                        className="w-full p-3 bg-clay-well shadow-clay-inset rounded-xl outline-none focus:ring-2 focus:ring-clay-ink/40 font-mono text-left text-sm"
                        dir="ltr"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-bold text-slate-700 block">
                      צבע רקע (Background)
                    </label>
                    <p className="text-xs text-clay-muted">
                      צובע את רקע דפי האורחים. צבע כהה מוחל כגוון בהיר יותר, כדי
                      שהטקסט יישאר קריא.
                    </p>
                    <div className="flex items-center gap-3">
                      <div
                        className="relative w-12 h-12 rounded-xl overflow-hidden border-2 border-clay-line shrink-0 shadow-clay-sm transition-colors"
                        style={{
                          backgroundColor:
                            formData.design_config.colors.background,
                        }}
                      >
                        <input
                          type="color"
                          value={
                            /^#[0-9A-F]{6}$/i.test(
                              formData.design_config.colors.background,
                            )
                              ? formData.design_config.colors.background
                              : CLAY_PAGE_HEX
                          }
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              design_config: {
                                ...formData.design_config,
                                colors: {
                                  ...formData.design_config.colors,
                                  background: e.target.value,
                                },
                              },
                            })
                          }
                          className="opacity-0 w-full h-full cursor-pointer absolute inset-0"
                          title="בחר צבע"
                        />
                      </div>
                      <input
                        type="text"
                        value={formData.design_config.colors.background}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            design_config: {
                              ...formData.design_config,
                              colors: {
                                ...formData.design_config.colors,
                                background: e.target.value,
                              },
                            },
                          })
                        }
                        placeholder="למשל: #fff8e7 / rgb()"
                        className="w-full p-3 bg-clay-well shadow-clay-inset rounded-xl outline-none focus:ring-2 focus:ring-clay-ink/40 font-mono text-left text-sm"
                        dir="ltr"
                      />
                    </div>
                  </div>

                  <div className="pt-4 border-t border-clay-well-deep">
                    <label className="text-sm font-bold text-slate-700 flex items-center gap-2 mb-3">
                      <Palette size={16} className="text-clay-ink" /> ערכות
                      צבעים מוכנות
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {COLOR_PRESETS.map((preset) => (
                        <button
                          key={preset.name}
                          type="button"
                          onClick={() => applyColorPreset(preset)}
                          className="flex items-center gap-2 p-2.5 rounded-xl shadow-clay-sm hover:shadow-clay-md hover:bg-clay-chip transition-all bg-clay-surface text-right group"
                        >
                          <div className="w-8 h-8 rounded-full flex overflow-hidden shrink-0 group-hover:scale-105 transition-transform shadow-clay-sm">
                            <div
                              className="w-1/2 h-full"
                              style={{ backgroundColor: preset.primary }}
                            ></div>
                            <div
                              className="w-1/2 h-full"
                              style={{ backgroundColor: preset.background }}
                            ></div>
                          </div>
                          <span className="text-xs font-bold text-slate-700 leading-tight">
                            {preset.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-clay-well-deep space-y-4">
                  <label className="text-sm font-bold text-slate-700 block">
                    עיצוב ההזמנה הדיגיטלית
                  </label>
                  <select
                    value={formData.design_config.invite_template || "modern"}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        design_config: {
                          ...formData.design_config,
                          invite_template: e.target.value,
                        },
                      })
                    }
                    className="w-full p-4 bg-clay-well shadow-clay-inset rounded-2xl focus:ring-2 focus:ring-clay-ink/40 outline-none font-medium text-slate-700"
                  >
                    <option value="modern">
                      מודרני / מסיבה (טקסט מוגדל ורקע צבעוני)
                    </option>
                    <option value="elegant">
                      אלגנטי (מתאים לחתונות ובר/בת מצווה)
                    </option>
                    <option value="corporate">
                      משרדי / כנסים (קלאסי ונקי)
                    </option>
                  </select>

                  {(formData.design_config.invite_template === "elegant" ||
                    formData.design_config.invite_template === "corporate") && (
                    <div className="bg-clay-well shadow-clay-inset p-4 rounded-2xl">
                      <label className="text-sm font-bold text-slate-800 block mb-2">
                        תמונה / לוגו להזמנה
                      </label>
                      {selectedEvent.isNew ? (
                        <p className="text-sm font-medium text-clay-muted">
                          אפשר להעלות תמונה אחרי שמירת האירוע. שמרו אותו ופתחו
                          אותו שוב דרך "ניהול אירוע".
                        </p>
                      ) : (
                        <div className="flex items-center gap-3">
                          <label className="flex-1 cursor-pointer bg-clay-surface shadow-clay-sm hover:bg-clay-chip text-slate-700 font-bold py-3 px-4 rounded-xl transition-colors flex justify-center items-center gap-2">
                            {uploadingAsset ? (
                              <Loader2 className="animate-spin" size={18} />
                            ) : (
                              <>
                                <UploadCloud size={18} /> בחר קובץ
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleInviteImageUpload}
                              disabled={uploadingAsset}
                              className="hidden"
                            />
                          </label>
                        </div>
                      )}
                      {formData.design_config.invite_image && (
                        <div className="mt-3 relative w-full h-32 bg-clay-chip rounded-xl overflow-hidden shadow-clay-inset">
                          <img
                            src={formData.design_config.invite_image}
                            alt="Cover"
                            className="w-full h-full object-contain"
                          />
                          <button
                            onClick={() =>
                              setFormData({
                                ...formData,
                                design_config: {
                                  ...formData.design_config,
                                  invite_image: "",
                                },
                              })
                            }
                            type="button"
                            aria-label="הסרת התמונה"
                            className="absolute top-1 right-1 w-11 h-11 flex items-center justify-center bg-red-500 text-white rounded-lg"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {!selectedEvent.isNew && (
                  <div className="pt-4 border-t border-clay-well-deep space-y-3">
                    <button
                      onClick={() => setIsQrModalOpen(true)}
                      className="w-full text-white py-4 rounded-full font-bold flex items-center justify-center gap-2 bg-clay-ink hover:bg-clay-ink-hover shadow-clay-btn transition-all"
                    >
                      <QrCode size={20} /> הפק שילוט QR לאירוע
                    </button>

                    {/* כפתור מרכז הדיווחים */}
                    <button
                      onClick={openReportsManager}
                      className="w-full bg-rose-50 text-rose-700 border border-rose-200 py-4 rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-rose-100 transition-all relative"
                    >
                      <ShieldAlert size={20} /> מרכז דיווחים (UGC)
                      {eventStats.reports > 0 && (
                        <span className="absolute top-0 right-0 -mt-2 -mr-2 bg-rose-700 text-white text-xs px-2 py-1 rounded-full shadow-clay-sm animate-pulse">
                          {eventStats.reports} חדשים
                        </span>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* מודולים */}
              <div className="lg:col-span-2 space-y-8">
                <h3 className="text-xl font-black text-slate-800 border-b pb-4">
                  מודולים ופיצ'רים
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* מודול אישורי הגעה */}
                  <div
                    className={`border-2 rounded-3xl p-6 transition-all md:col-span-2 ${formData.active_modules.rsvp ? "border-blue-500 bg-blue-50/30" : "border-clay-well-deep opacity-60 grayscale"}`}
                  >
                    <div className="flex justify-between items-start mb-6">
                      <div className="flex items-center gap-3">
                        <div
                          className={`p-3 rounded-xl ${formData.active_modules.rsvp ? "bg-blue-500 text-white" : "bg-slate-200 text-clay-muted"}`}
                        >
                          <CheckCircle2 size={24} />
                        </div>
                        <div>
                          <h4 className="font-black text-lg text-slate-800">
                            אישורי הגעה (RSVP)
                          </h4>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full">
                              מערכת קצה לקצה
                            </span>
                            {formData.active_modules.rsvp && (
                              <RsvpStatusBadge
                                deadline={formData.rsvp_deadline}
                              />
                            )}
                          </div>
                        </div>
                      </div>
                      <label className="relative inline-flex items-center justify-center min-h-11 min-w-11 cursor-pointer">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={formData.active_modules.rsvp || false}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              active_modules: {
                                ...formData.active_modules,
                                rsvp: e.target.checked,
                              },
                            })
                          }
                        />
                        <div className="relative w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:right-[2px] after:bg-clay-surface after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-500"></div>
                      </label>
                    </div>
                    {formData.active_modules.rsvp && !selectedEvent.isNew && (
                      <div className="p-4 bg-clay-surface rounded-xl border border-blue-100 text-center animate-in fade-in space-y-3">
                        <p className="text-sm text-slate-600 font-medium mb-3">
                          כפתור לאישור הגעה יופיע כעת בדף ההזמנה הדיגיטלית.
                        </p>
                        {/* מסך ניהול אחד לכל המוזמנים — גם מיובאים מראש וגם
                            נרשמים מדף ההזמנה. ניהול ה-RSVP הנפרד הוסר. */}
                        <button
                          onClick={() => setIsGuestListOpen(true)}
                          className="w-full py-3 bg-clay-surface border border-emerald-200 text-emerald-800 font-bold rounded-xl hover:bg-emerald-50 transition-colors flex justify-center items-center gap-2 shadow-clay-sm"
                        >
                          <Users size={18} /> ניהול מוזמנים ואישורי הגעה
                        </button>
                      </div>
                    )}
                    {formData.active_modules.rsvp && (
                      <RsvpDeadlineSettings
                        deadline={formData.rsvp_deadline}
                        savedDeadline={
                          selectedEvent.isNew
                            ? formData.rsvp_deadline
                            : (selectedEvent.rsvp_deadline ?? null)
                        }
                        onDeadlineChange={(deadline) =>
                          setFormData((prev) => ({
                            ...prev,
                            rsvp_deadline: deadline,
                          }))
                        }
                        onApplyNow={applyRsvpDeadline}
                        busy={deadlineSaving}
                        contactPhone={formData.design_config?.contact_phone}
                        onContactPhoneChange={(value) =>
                          updateDesignConfig({ contact_phone: value })
                        }
                      />
                    )}
                  </div>

                  {/* מודול ברכות - חדש */}
                  <div
                    className={`border-2 rounded-3xl p-6 transition-all md:col-span-2 ${formData.active_modules.blessings ? "border-purple-500 bg-purple-50/30" : "border-clay-well-deep opacity-60 grayscale"}`}
                  >
                    <div className="flex justify-between items-start mb-6">
                      <div className="flex items-center gap-3">
                        <div
                          className={`p-3 rounded-xl ${formData.active_modules.blessings ? "bg-purple-500 text-white" : "bg-slate-200 text-clay-muted"}`}
                        >
                          <MessageCircle size={24} />
                        </div>
                        <div>
                          <h4 className="font-black text-lg text-slate-800">
                            ספר ברכות דיגיטלי
                          </h4>
                          <span className="text-xs font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full">
                            כולל העלאת תמונות
                          </span>
                        </div>
                      </div>
                      <label className="relative inline-flex items-center justify-center min-h-11 min-w-11 cursor-pointer">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={formData.active_modules.blessings || false}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              active_modules: {
                                ...formData.active_modules,
                                blessings: e.target.checked,
                              },
                            })
                          }
                        />
                        <div className="relative w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:right-[2px] after:bg-clay-surface after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-500"></div>
                      </label>
                    </div>
                    {formData.active_modules.blessings &&
                      !selectedEvent.isNew && (
                        <div className="animate-in fade-in">
                          <button
                            onClick={openBlessingsManager}
                            className="w-full py-3 bg-clay-surface border border-purple-200 text-purple-700 font-bold rounded-xl hover:bg-purple-50 transition-colors flex justify-center items-center gap-2 shadow-clay-sm"
                          >
                            <Settings size={18} /> ניהול הברכות
                          </button>
                        </div>
                      )}
                  </div>

                  {/* מודול כל אחד צלם */}
                  <div
                    className={`border-2 rounded-3xl p-6 transition-all ${formData.active_modules.photo ? "border-orange-500 bg-orange-50/30" : "border-clay-well-deep opacity-60 grayscale"}`}
                  >
                    <div className="flex justify-between items-start mb-6">
                      <div className="flex items-center gap-3">
                        <div
                          className={`p-3 rounded-xl ${formData.active_modules.photo ? "bg-orange-500 text-white" : "bg-slate-200 text-clay-muted"}`}
                        >
                          <Camera size={24} />
                        </div>
                        <h4 className="font-black text-lg text-slate-800">
                          כל אחד צלם
                        </h4>
                      </div>
                      <label className="relative inline-flex items-center justify-center min-h-11 min-w-11 cursor-pointer">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={formData.active_modules.photo}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              active_modules: {
                                ...formData.active_modules,
                                photo: e.target.checked,
                              },
                            })
                          }
                        />
                        <div className="relative w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:right-[2px] after:bg-clay-surface after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-orange-500"></div>
                      </label>
                    </div>
                    {formData.active_modules.photo && !selectedEvent.isNew && (
                      <div className="space-y-3 animate-in fade-in">
                        <button
                          onClick={openGallery}
                          className="w-full py-3 bg-clay-surface border border-orange-200 text-orange-800 font-bold rounded-xl hover:bg-orange-50 transition-colors flex justify-center items-center gap-2"
                        >
                          <ImageIcon size={18} /> ניהול תמונות (הורדת ZIP)
                        </button>
                        <button
                          onClick={() =>
                            window.open(`/album/${selectedEvent.id}`, "_blank")
                          }
                          className="w-full py-3 bg-orange-700 hover:bg-orange-800 text-white font-black rounded-xl shadow-clay-btn transition-all flex justify-center items-center gap-2"
                        >
                          <Sparkles size={18} /> צפייה באלבום הדיגיטלי
                        </button>
                      </div>
                    )}
                  </div>

                  {/* מודול סידור הושבה */}
                  <div
                    className={`border-2 rounded-3xl p-6 transition-all ${formData.active_modules.seating ? "border-emerald-500 bg-emerald-50/30" : "border-clay-well-deep opacity-60 grayscale"}`}
                  >
                    <div className="flex justify-between items-start mb-6">
                      <div className="flex items-center gap-3">
                        <div
                          className={`p-3 rounded-xl ${formData.active_modules.seating ? "bg-emerald-500 text-white" : "bg-slate-200 text-clay-muted"}`}
                        >
                          <Users size={24} />
                        </div>
                        <h4 className="font-black text-lg text-slate-800">
                          סידור הושבה
                        </h4>
                      </div>
                      <label className="relative inline-flex items-center justify-center min-h-11 min-w-11 cursor-pointer">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={formData.active_modules.seating}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              active_modules: {
                                ...formData.active_modules,
                                seating: e.target.checked,
                              },
                            })
                          }
                        />
                        <div className="relative w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:right-[2px] after:bg-clay-surface after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
                      </label>
                    </div>
                    {formData.active_modules.seating &&
                      !selectedEvent.isNew && (
                        <div className="space-y-3 animate-in fade-in">
                          <button
                            onClick={openSeatingManager}
                            className="w-full py-3 bg-clay-surface border border-emerald-200 text-emerald-800 font-bold rounded-xl hover:bg-emerald-50 transition-colors flex justify-center items-center gap-2"
                          >
                            <Settings size={18} /> ניהול רשימת הושבה
                          </button>
                        </div>
                      )}
                  </div>

                  {/* מודול דייטליין */}
                  <div
                    className={`border-2 rounded-3xl p-6 transition-all md:col-span-2 ${formData.active_modules.dating ? "border-rose-500 bg-rose-50/30" : "border-clay-well-deep opacity-60 grayscale"}`}
                  >
                    <div className="flex justify-between items-start mb-6">
                      <div className="flex items-center gap-3">
                        <div
                          className={`p-3 rounded-xl ${formData.active_modules.dating ? "bg-rose-500 text-white" : "bg-slate-200 text-clay-muted"}`}
                        >
                          <Heart size={24} />
                        </div>
                        <div>
                          <h4 className="font-black text-lg text-slate-800">
                            Daitline (דייטליין)
                          </h4>
                        </div>
                      </div>
                      <label className="relative inline-flex items-center justify-center min-h-11 min-w-11 cursor-pointer">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={formData.active_modules.dating}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              active_modules: {
                                ...formData.active_modules,
                                dating: e.target.checked,
                              },
                            })
                          }
                        />
                        <div className="relative w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:right-[2px] after:bg-clay-surface after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-rose-500"></div>
                      </label>
                    </div>
                    {formData.active_modules.dating && !selectedEvent.isNew && (
                      <div className="animate-in fade-in">
                        <button
                          onClick={openDatingManager}
                          className="w-full py-3 bg-clay-surface border border-rose-200 text-rose-700 font-bold rounded-xl hover:bg-rose-50 transition-colors flex justify-center items-center gap-2 shadow-clay-sm"
                        >
                          <Users size={18} /> ניהול משתמשי דייטליין
                        </button>
                      </div>
                    )}
                  </div>

                  {/* מודול אייסברייקר */}
                  <div
                    className={`border-2 rounded-3xl p-6 transition-all md:col-span-2 ${formData.active_modules.icebreaker ? "border-cyan-500 bg-cyan-50/30" : "border-clay-well-deep opacity-60 grayscale"}`}
                  >
                    <div className="flex justify-between items-start mb-6">
                      <div className="flex items-center gap-3">
                        <div
                          className={`p-3 rounded-xl ${formData.active_modules.icebreaker ? "bg-cyan-500 text-white" : "bg-slate-200 text-clay-muted"}`}
                        >
                          <Zap size={24} />
                        </div>
                        <div>
                          <h4 className="font-black text-lg text-slate-800">
                            שובר קרח (IceBreaker)
                          </h4>
                        </div>
                      </div>
                      <label className="relative inline-flex items-center justify-center min-h-11 min-w-11 cursor-pointer">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={formData.active_modules.icebreaker || false}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              active_modules: {
                                ...formData.active_modules,
                                icebreaker: e.target.checked,
                              },
                            })
                          }
                        />
                        <div className="relative w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:right-[2px] after:bg-clay-surface after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-cyan-500"></div>
                      </label>
                    </div>
                    {formData.active_modules.icebreaker &&
                      !selectedEvent.isNew && (
                        <div className="flex flex-col md:flex-row gap-3 animate-in fade-in">
                          <button
                            onClick={openIcebreakerManager}
                            className="flex-1 py-3 bg-clay-surface border border-cyan-200 text-cyan-800 font-bold rounded-xl hover:bg-cyan-50 transition-colors flex justify-center items-center gap-2 shadow-clay-sm"
                          >
                            <Target size={18} /> בנק המשימות
                          </button>
                          <button
                            onClick={openIcebreakerUserManager}
                            className="flex-1 py-3 bg-clay-surface border border-cyan-200 text-cyan-800 font-bold rounded-xl hover:bg-cyan-50 transition-colors flex justify-center items-center gap-2 shadow-clay-sm"
                          >
                            <Users size={18} /> משתמשים
                          </button>
                          <button
                            onClick={openWallOfFameManager}
                            className="flex-1 py-3 bg-clay-surface border border-cyan-200 text-cyan-800 font-bold rounded-xl hover:bg-cyan-50 transition-colors flex justify-center items-center gap-2 shadow-clay-sm"
                          >
                            <Trophy size={18} /> ניהול קיר התהילה
                          </button>
                        </div>
                      )}
                  </div>

                  {/* מודול טרמפים */}
                  <div
                    className={`border-2 rounded-3xl p-6 transition-all ${formData.active_modules.rideshare ? "border-amber-500 bg-amber-50/30" : "border-clay-well-deep opacity-60 grayscale"}`}
                  >
                    <div className="flex justify-between items-start mb-6">
                      <div className="flex items-center gap-3">
                        <div
                          className={`p-3 rounded-xl ${formData.active_modules.rideshare ? "bg-amber-500 text-white" : "bg-slate-200 text-clay-muted"}`}
                        >
                          <Car size={24} />
                        </div>
                        <div>
                          <h4 className="font-black text-lg text-slate-800">
                            לוח טרמפים
                          </h4>
                        </div>
                      </div>
                      <label className="relative inline-flex items-center justify-center min-h-11 min-w-11 cursor-pointer">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={formData.active_modules.rideshare || false}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              active_modules: {
                                ...formData.active_modules,
                                rideshare: e.target.checked,
                              },
                            })
                          }
                        />
                        <div className="relative w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:right-[2px] after:bg-clay-surface after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
                      </label>
                    </div>
                    {formData.active_modules.rideshare &&
                      !selectedEvent.isNew && (
                        <div className="animate-in fade-in">
                          <button
                            onClick={openRideshareManager}
                            className="w-full py-3 bg-clay-surface border border-amber-200 text-amber-800 font-bold rounded-xl hover:bg-amber-50 transition-colors flex justify-center items-center gap-2 shadow-clay-sm"
                          >
                            <Car size={18} /> ניהול לוח טרמפים
                          </button>
                        </div>
                      )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- פופ-אפ מרכז הדיווחים --- */}
      {isReportsModalOpen && (
        <div className="fixed inset-0 bg-clay-scrim flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] z-[200]">
          <div className="bg-clay-surface w-full max-w-2xl rounded-clay-lg shadow-clay-modal flex flex-col overflow-hidden animate-in zoom-in-95 max-h-full">
            <div className="p-6 md:p-8 border-b border-clay-well-deep flex justify-between items-center bg-rose-50/50 shrink-0">
              <div>
                <h2 className="text-2xl font-black text-slate-800 flex items-center gap-2">
                  <ShieldAlert className="text-rose-700" /> מרכז דיווחים
                </h2>
                <p className="text-rose-700 font-bold mt-1">
                  ממתינים לטיפול: {reportsList.length}
                </p>
              </div>
              <button
                onClick={() => setIsReportsModalOpen(false)}
                className="w-11 h-11 shrink-0 flex items-center justify-center hover:bg-rose-100 text-rose-700 rounded-full transition-colors"
              >
                <X size={24} />
              </button>
            </div>
            <div className="flex-1 bg-clay-well p-6 md:p-8 overflow-y-auto">
              {reportsLoading ? (
                <div className="flex justify-center py-20">
                  <Loader2 className="animate-spin text-rose-700" size={48} />
                </div>
              ) : reportsList.length === 0 ? (
                <div className="text-center py-20 text-clay-muted">
                  <CheckCircle2 size={48} className="mx-auto mb-3 opacity-20" />
                  <p className="font-medium text-lg">
                    איזה שקט... אין דיווחים לטיפול.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {reportsList.map((report) => (
                    <div
                      key={report.id}
                      className="bg-clay-surface p-5 rounded-2xl shadow-clay-sm flex flex-col gap-3"
                    >
                      <div className="flex justify-between items-start">
                        <div>
                          <span className="text-xs font-bold px-2 py-1 rounded bg-clay-chip text-slate-600 uppercase tracking-widest mb-2 inline-block">
                            סוג: {report.item_type}
                          </span>
                          <p className="text-sm font-medium text-slate-600">
                            ID פריט:{" "}
                            <span className="font-mono text-xs">
                              {report.reported_item_id}
                            </span>
                          </p>
                          <p className="text-xs text-clay-muted mt-1">
                            דווח בתאריך:{" "}
                            {new Date(report.created_at).toLocaleDateString(
                              "he-IL",
                            )}{" "}
                            {new Date(report.created_at).toLocaleTimeString(
                              "he-IL",
                            )}
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-2 mt-2 pt-3 border-t border-clay-well">
                        <button
                          onClick={() =>
                            handleResolveReport(
                              report.id,
                              "delete_item",
                              report.item_type,
                              report.reported_item_id,
                            )
                          }
                          className="flex-1 bg-rose-700 hover:bg-rose-800 text-white font-bold py-3 rounded-xl text-sm transition-colors"
                        >
                          מחק תוכן פוגעני
                        </button>
                        <button
                          onClick={() =>
                            handleResolveReport(report.id, "dismiss")
                          }
                          className="flex-1 bg-clay-chip hover:bg-slate-200 text-slate-700 font-bold py-3 rounded-xl text-sm transition-colors"
                        >
                          סגור כדיווח שווא
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- פופ-אפ ניהול ברכות (חדש) --- */}
      {isBlessingsManagerOpen && (
        <div className="fixed inset-0 bg-clay-scrim flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] z-[200]">
          <div className="bg-clay-surface w-full max-w-4xl rounded-clay-lg shadow-clay-modal flex flex-col overflow-hidden animate-in zoom-in-95 max-h-full">
            <div className="p-6 md:p-8 border-b border-clay-well-deep flex justify-between items-center bg-purple-50/50 shrink-0">
              <div>
                <h2 className="text-2xl font-black text-slate-800 flex items-center gap-2">
                  <MessageCircle className="text-purple-700" /> ספר ברכות
                </h2>
                <p className="text-purple-700 font-bold mt-1">
                  סה"כ ברכות נשלחו: {blessingsList.length}
                </p>
              </div>
              <button
                onClick={() => setIsBlessingsManagerOpen(false)}
                className="w-11 h-11 shrink-0 flex items-center justify-center hover:bg-purple-100 text-purple-700 rounded-full transition-colors"
              >
                <X size={24} />
              </button>
            </div>

            <div className="flex-1 bg-clay-well p-6 md:p-8 overflow-y-auto">
              {blessingsLoading ? (
                <div className="flex justify-center py-20">
                  <Loader2 className="animate-spin text-purple-700" size={48} />
                </div>
              ) : blessingsList.length === 0 ? (
                <div className="text-center py-20 text-clay-muted">
                  <CheckCircle2 size={48} className="mx-auto mb-3 opacity-20" />
                  <p className="font-medium text-lg">עדיין אין ברכות בספר...</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {blessingsList.map((blessing) => (
                    <div
                      key={blessing.id}
                      className={`bg-clay-surface p-5 rounded-2xl border flex flex-col shadow-clay-sm transition-all ${editingBlessingId === blessing.id ? "border-purple-300 ring-2 ring-purple-100" : "border-clay-line hover:border-purple-200"}`}
                    >
                      {editingBlessingId === blessing.id ? (
                        <div className="space-y-3 w-full">
                          <input
                            type="text"
                            value={editBlessingName}
                            onChange={(e) =>
                              setEditBlessingName(e.target.value)
                            }
                            className="w-full p-3 bg-clay-well shadow-clay-inset rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-purple-500"
                            placeholder="שם השולח"
                          />
                          <textarea
                            value={editBlessingMessage}
                            onChange={(e) =>
                              setEditBlessingMessage(e.target.value)
                            }
                            className="w-full p-3 bg-clay-well shadow-clay-inset rounded-xl text-sm outline-none focus:ring-2 focus:ring-purple-500 h-24 resize-none"
                            placeholder="תוכן הברכה"
                          />
                          <div className="flex justify-end gap-2 pt-2">
                            <button
                              onClick={() => setEditingBlessingId(null)}
                              className="px-4 min-h-11 text-clay-muted hover:bg-clay-chip rounded-xl transition-colors font-bold text-sm"
                            >
                              ביטול
                            </button>
                            <button
                              onClick={() => saveBlessingEdit(blessing.id)}
                              className="px-4 min-h-11 bg-purple-600 hover:bg-purple-700 text-white rounded-xl transition-colors font-bold text-sm flex items-center gap-1"
                            >
                              <Check size={16} /> שמור שינויים
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex justify-between items-start mb-3">
                            <h4 className="font-bold text-slate-800 text-lg flex items-center gap-2">
                              {blessing.guest_name}
                            </h4>
                            <div className="flex items-center gap-1 bg-clay-well rounded-lg p-1">
                              <button
                                onClick={() => startEditingBlessing(blessing)}
                                className="w-11 h-11 flex items-center justify-center text-clay-muted hover:text-purple-700 hover:bg-purple-50 rounded-md transition-colors"
                                title="ערוך ברכה"
                              >
                                <Edit2 size={16} />
                              </button>
                              <button
                                onClick={() =>
                                  handleDeleteBlessing(
                                    blessing.id,
                                    blessing.guest_name,
                                  )
                                }
                                className="w-11 h-11 flex items-center justify-center text-clay-muted hover:text-rose-700 hover:bg-rose-50 rounded-md transition-colors"
                                title="מחק ברכה"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </div>
                          <p className="text-slate-600 text-sm whitespace-pre-wrap mb-4 flex-1">
                            {blessing.message}
                          </p>
                          {blessing.image_url && (
                            <div className="mt-auto pt-4 border-t border-clay-well-deep">
                              <div className="flex items-center gap-2 text-xs font-bold text-clay-muted mb-2">
                                <ImageIcon size={14} /> תמונה מצורפת:
                              </div>
                              <img
                                src={blessing.image_url}
                                alt="Selfie"
                                loading="lazy"
                                decoding="async"
                                className="w-full h-32 object-cover rounded-xl border border-clay-well-deep"
                              />
                            </div>
                          )}
                          <div className="mt-auto pt-3 text-[10px] text-clay-muted font-mono">
                            נשלח:{" "}
                            {new Date(blessing.created_at).toLocaleString(
                              "he-IL",
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- ניהול טרמפים --- */}
      {isRideshareManagerOpen && (
        <div className="fixed inset-0 bg-clay-scrim flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] z-[200]">
          <div className="bg-clay-surface w-full max-w-4xl rounded-clay-lg shadow-clay-modal flex flex-col overflow-hidden animate-in zoom-in-95 max-h-full">
            <div className="p-6 md:p-8 border-b border-clay-well-deep flex justify-between items-center bg-amber-50/50 shrink-0">
              <div>
                <h2 className="text-2xl font-black text-slate-800 flex items-center gap-2">
                  <Car className="text-amber-800" /> ניהול טרמפים
                </h2>
                <p className="text-amber-800 font-bold mt-1">
                  סה"כ מודעות: {rideshareList.length}
                </p>
              </div>
              <button
                onClick={() => setIsRideshareManagerOpen(false)}
                className="w-11 h-11 shrink-0 flex items-center justify-center hover:bg-amber-100 text-amber-800 rounded-full transition-colors"
              >
                <X size={24} />
              </button>
            </div>

            <div className="flex-1 bg-clay-well p-6 md:p-8 overflow-y-auto">
              {rideshareLoading ? (
                <div className="flex justify-center py-20">
                  <Loader2 className="animate-spin text-amber-800" size={48} />
                </div>
              ) : rideshareList.length === 0 ? (
                <div className="text-center py-20 text-clay-muted">
                  <CheckCircle2 size={48} className="mx-auto mb-3 opacity-20" />
                  <p className="font-medium text-lg">אין מודעות טרמפים בלוח</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {rideshareList.map((ride) => (
                    <div
                      key={ride.id}
                      className="bg-clay-surface p-4 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between shadow-clay-sm hover:border-amber-200 transition-colors gap-4"
                    >
                      <div className="flex-1 w-full">
                        <div className="flex items-center gap-3 mb-2">
                          <span
                            className="text-[10px] font-black px-2.5 py-1 rounded-md"
                            style={{
                              backgroundColor:
                                ride.role === "driver"
                                  ? "#f59e0b15"
                                  : "#3b82f615",
                              color:
                                ride.role === "driver" ? "#d97706" : "#2563eb",
                            }}
                          >
                            {ride.role === "driver"
                              ? "מציע/ה טרמפ"
                              : "מחפש/ת טרמפ"}
                          </span>
                          <h4 className="font-bold text-slate-800">
                            {ride.guest_name}
                          </h4>
                        </div>
                        <div className="text-sm text-slate-600 space-y-1">
                          <p className="font-semibold">{ride.phone}</p>
                          {ride.direction && (
                            <p className="text-xs text-clay-muted">
                              {ride.direction === "there"
                                ? "הלוך בלבד"
                                : ride.direction === "back"
                                  ? "חזור בלבד"
                                  : "הלוך וחזור"}
                            </p>
                          )}
                          {ride.from_location && (
                            <p className="text-xs text-clay-muted">
                              הלוך:{" "}
                              <span className="font-semibold">
                                {ride.from_location}
                              </span>
                            </p>
                          )}
                          {ride.to_location && (
                            <p className="text-xs text-clay-muted">
                              חזור:{" "}
                              <span className="font-semibold">
                                {ride.to_location}
                              </span>
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() =>
                          handleDeleteRideshare(ride.id, ride.guest_name)
                        }
                        className="px-4 min-h-11 bg-rose-100 hover:bg-rose-200 text-rose-700 font-bold rounded-xl transition-colors flex items-center gap-2 text-sm shrink-0"
                      >
                        <Trash2 size={16} /> מחק
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {isGuestListOpen && selectedEvent && !selectedEvent.isNew && (
        <GuestListManager
          eventId={selectedEvent.id}
          eventDetails={{
            name: formData.name,
            event_date: formData.event_date,
            location: formData.location,
            design_config: formData.design_config,
            rsvp_deadline: formData.rsvp_deadline,
          }}
          onClose={() => setIsGuestListOpen(false)}
        />
      )}

      {/* --- שאר הפופאפים... --- */}

      {isGalleryOpen && (
        <div className="fixed inset-0 z-[200] bg-slate-900/90 flex flex-col animate-in fade-in duration-300">
          {/* במובייל: כותרת + סגירה בשורה הראשונה, הפעולות ברוחב מלא בשורה
              השנייה. מ-md הכל בשורה אחת. */}
          <div className="p-6 md:p-8 pt-[calc(1.5rem+env(safe-area-inset-top))] md:pt-[calc(2rem+env(safe-area-inset-top))] flex flex-wrap items-center gap-x-4 gap-y-3 bg-clay-surface">
            <div className="min-w-0 flex-1">
              <h2 className="text-3xl font-black text-slate-800">
                גלריית האירוע
              </h2>
              {galleryTotal !== null && (
                <p className="mt-1 text-sm font-bold text-clay-muted">
                  {galleryTotal} תמונות וסרטונים
                </p>
              )}
            </div>
            <div className="order-3 flex w-full flex-wrap gap-3 md:order-2 md:w-auto">
              <button
                type="button"
                onClick={downloadGallery}
                disabled={Boolean(zipProgress) || galleryTotal === 0}
                aria-busy={Boolean(zipProgress)}
                className={`${CLAY_INK_BUTTON} flex flex-1 items-center justify-center gap-2 rounded-xl px-4 min-h-11 font-bold disabled:opacity-60 md:flex-none`}
              >
                {zipProgress ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    <span role="status" className="tabular-nums">
                      {zipProgress.total
                        ? `מוריד ${zipProgress.done} מתוך ${zipProgress.total}...`
                        : "מכין את הרשימה..."}
                    </span>
                  </>
                ) : (
                  <>
                    <DownloadCloud size={18} />
                    הורד הכל (ZIP)
                    {galleryTotal ? (
                      <span className="tabular-nums">· {galleryTotal}</span>
                    ) : null}
                  </>
                )}
              </button>
              {/* הפעולה הראשית: הודעת תודה מוכנה עם קישור הגלריה */}
              <button
                type="button"
                onClick={() => copyGalleryText("message")}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl px-4 min-h-11 font-bold text-white bg-[#1f8f4e] hover:bg-[#1a7b43] shadow-clay-btn transition-all md:flex-none"
              >
                {galleryLinkCopied === "message" ? (
                  <Check size={18} />
                ) : (
                  <MessageCircle size={18} />
                )}
                {galleryLinkCopied === "message"
                  ? "ההודעה הועתקה"
                  : "העתק הודעה לוואטסאפ"}
              </button>
              {/* משני: הקישור בלבד */}
              <button
                type="button"
                onClick={() => copyGalleryText("link")}
                title="העתק קישור לגלריה בלבד"
                className="flex items-center justify-center gap-1.5 rounded-xl px-3 min-h-11 text-sm font-bold text-slate-700 bg-clay-chip shadow-clay-md active:shadow-clay-pressed transition-all"
              >
                {galleryLinkCopied === "link" ? (
                  <Check size={16} />
                ) : (
                  <Link size={16} />
                )}
                {galleryLinkCopied === "link" ? "הועתק" : "העתק קישור"}
              </button>
            </div>
            <button
              onClick={() => setIsGalleryOpen(false)}
              aria-label="סגירת הגלריה"
              className="order-2 bg-clay-chip text-slate-600 p-3 rounded-xl md:order-3"
            >
              <X size={24} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-6 md:p-10 pb-[calc(1.5rem+env(safe-area-inset-bottom))] md:pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
            {!galleryLoading && galleryPhotos.length === 0 && (
              <p className="text-center text-white/70 font-medium text-lg py-20">
                עדיין אין תמונות באלבום
              </p>
            )}
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-6">
              {galleryPhotos.map((photo) => (
                <div
                  key={photo.id}
                  className="relative group rounded-2xl overflow-hidden aspect-square bg-slate-800"
                >
                  {isVideoMedia(photo) ? (
                    <VideoTile
                      src={photo.image_url}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <img
                      src={photo.image_url}
                      alt={`תמונה של ${photo.guest_name}`}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <button
                    onClick={() => handleDeletePhoto(photo)}
                    aria-label="מחיקת התמונה"
                    className="absolute top-2 right-2 w-11 h-11 flex items-center justify-center bg-rose-500 text-white rounded-lg transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
            {galleryLoading ? (
              <div className="flex justify-center py-10">
                <Loader2 className="animate-spin text-white" size={40} />
              </div>
            ) : (
              galleryHasMore && (
                <div className="flex justify-center pt-8">
                  <button
                    onClick={() =>
                      loadGalleryPage(
                        galleryPhotos[galleryPhotos.length - 1]?.created_at,
                      )
                    }
                    className={`${CLAY_INK_BUTTON} px-8 py-3 rounded-full font-bold`}
                  >
                    טען עוד תמונות
                  </button>
                </div>
              )
            )}
          </div>
        </div>
      )}
      {isSeatingModalOpen && (
        <div className="fixed inset-0 bg-clay-scrim flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] z-[200]">
          <div className="bg-clay-surface w-full max-w-4xl rounded-clay-lg shadow-clay-modal flex flex-col overflow-hidden animate-in zoom-in-95 max-h-full">
            <div className="p-8 border-b border-clay-well-deep flex justify-between items-center bg-emerald-50/50 shrink-0">
              <div>
                <h2 className="text-2xl font-black text-slate-800">
                  ניהול הושבה
                </h2>
                <p className="text-emerald-800 font-bold mt-1">
                  סה"כ במערכת: {savedGuestsCount} אורחים
                </p>
              </div>
              <button
                onClick={() => setIsSeatingModalOpen(false)}
                className="w-11 h-11 shrink-0 flex items-center justify-center hover:bg-emerald-100 text-emerald-800 rounded-full transition-colors"
              >
                <X size={28} />
              </button>
            </div>
            {seatingPreview ? (
              /* --- שלב התצוגה המקדימה: מחליף את אזור ההעלאה עד אישור/ביטול --- */
              <div className="flex flex-1 flex-col overflow-hidden bg-clay-surface">
                <div className="shrink-0 border-b border-clay-well-deep p-6 md:px-8">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-black text-slate-800">
                        תצוגה מקדימה — {seatingFileName}
                      </h3>
                      <p className="mt-1 text-sm font-bold text-clay-muted">
                        {seatingPreview.rows.filter(isValidSeatingRow).length}{" "}
                        שורות תקינות
                        {seatingPreview.rows.length -
                          seatingPreview.rows.filter(isValidSeatingRow).length >
                          0 && (
                          <span className="text-rose-700">
                            {" "}
                            ·{" "}
                            {seatingPreview.rows.length -
                              seatingPreview.rows.filter(isValidSeatingRow)
                                .length}{" "}
                            ידולגו
                          </span>
                        )}
                      </p>
                      {!seatingPreview.headerDetected && (
                        <p className="mt-1 text-xs font-bold text-amber-800">
                          לא זוהו כותרות — העמודה הראשונה נקראה כשם והשנייה
                          כמספר שולחן
                        </p>
                      )}
                    </div>
                    <div className="flex gap-3">
                      <button
                        onClick={resetSeatingImport}
                        disabled={seatingImporting}
                        className="rounded-2xl bg-clay-surface px-5 py-3 font-bold text-slate-600 shadow-clay-sm transition-all active:shadow-clay-pressed disabled:opacity-50"
                      >
                        ביטול
                      </button>
                      <button
                        onClick={confirmSeatingImport}
                        disabled={seatingImporting}
                        className="flex items-center gap-2 rounded-2xl bg-emerald-700 px-5 py-3 font-black text-white transition-colors hover:bg-emerald-800 disabled:opacity-50"
                      >
                        {seatingImporting ? (
                          <Loader2 size={18} className="animate-spin" />
                        ) : (
                          <Check size={18} />
                        )}
                        אישור ושמירה במערכת
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto bg-clay-well p-6 md:p-8">
                  <table className="w-full border-separate border-spacing-y-2 text-right">
                    <thead>
                      <tr className="text-xs font-bold text-clay-muted">
                        <th className="px-3 pb-1">#</th>
                        <th className="px-3 pb-1">שם האורח</th>
                        <th className="px-3 pb-1">מספר שולחן</th>
                        <th className="px-3 pb-1">סטטוס</th>
                      </tr>
                    </thead>
                    <tbody>
                      {seatingPreview.rows.map((row) => {
                        const invalid = !isValidSeatingRow(row);
                        return (
                          <tr
                            key={row.rowNumber}
                            className={
                              invalid ? "bg-rose-50" : "bg-clay-surface"
                            }
                          >
                            <td className="rounded-r-2xl px-3 py-2.5 text-xs font-bold text-clay-muted">
                              {row.rowNumber}
                            </td>
                            <td
                              className={`px-3 py-2.5 font-bold ${row.issues.includes("missing_name") ? "text-rose-700" : "text-slate-700"}`}
                            >
                              {row.name ? row.name : "— חסר שם —"}
                            </td>
                            <td
                              className={`px-3 py-2.5 font-bold ${row.issues.includes("missing_table") ? "text-rose-700" : "text-slate-700"}`}
                            >
                              {row.tableNumber
                                ? row.tableNumber
                                : "— חסר שולחן —"}
                            </td>
                            <td className="rounded-l-2xl px-3 py-2.5 text-xs font-bold">
                              {invalid ? (
                                <span className="text-rose-700">ידולג</span>
                              ) : (
                                <span className="text-emerald-800">תקין</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
                <div className="w-full md:w-1/2 p-8 border-l border-clay-well-deep flex flex-col bg-clay-surface shrink-0">
                  {/* אזור גרירה — נטען דינמית, ולכן אין עלות עד שגוררים קובץ */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setSeatingDragOver(true);
                    }}
                    onDragLeave={() => setSeatingDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setSeatingDragOver(false);
                      handleSeatingFile(e.dataTransfer.files?.[0]);
                    }}
                    onClick={() => seatingFileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        seatingFileInputRef.current?.click();
                      }
                    }}
                    className={`mb-4 cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition-all ${
                      seatingDragOver
                        ? "border-emerald-500 bg-emerald-50"
                        : "border-clay-line bg-clay-well hover:border-emerald-300"
                    }`}
                  >
                    {seatingParsing ? (
                      <Loader2
                        className="mx-auto animate-spin text-emerald-800"
                        size={28}
                      />
                    ) : (
                      <UploadCloud
                        className="mx-auto text-clay-muted"
                        size={28}
                      />
                    )}
                    <p className="mt-2 text-sm font-black text-slate-700">
                      {seatingParsing
                        ? "קורא את הקובץ..."
                        : "גררו לכאן קובץ Excel או CSV"}
                    </p>
                    <p className="mt-1 text-xs font-medium text-clay-muted">
                      או לחצו לבחירה · xlsx, csv · גם ייצוא מ-Google Sheets
                    </p>
                  </div>
                  <input
                    ref={seatingFileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => {
                      handleSeatingFile(e.target.files?.[0]);
                      e.target.value = ""; // מאפשר לבחור שוב את אותו קובץ
                    }}
                  />

                  <div className="mb-3 flex items-center gap-3">
                    <div className="h-px flex-1 bg-clay-line" />
                    <span className="text-xs font-bold text-clay-muted">
                      או הדבקה ידנית
                    </span>
                    <div className="h-px flex-1 bg-clay-line" />
                  </div>

                  <textarea
                    value={seatingText}
                    onChange={(e) => setSeatingText(e.target.value)}
                    placeholder="ישראל ישראלי 12&#10;שרה כהן - 5"
                    className="w-full flex-1 p-4 bg-clay-well shadow-clay-inset rounded-2xl min-h-[140px]"
                  />
                  <button
                    onClick={handleSaveSeating}
                    // התכנון נשען על הרשימה הקיימת; לפני שנטענה הוא היה מוסיף כפולים.
                    disabled={seatingLoading}
                    className="w-full mt-4 bg-emerald-700 text-white font-black py-4 rounded-2xl hover:bg-emerald-800 disabled:opacity-50"
                  >
                    פענח והוסף לרשימה
                  </button>
                </div>
                <div className="w-full md:w-1/2 bg-clay-well p-8 overflow-y-auto">
                  <div className="space-y-3">
                    {seatingGuests.map((guest) => (
                      <div
                        key={guest.id}
                        className="bg-clay-surface p-3 rounded-2xl flex justify-between"
                      >
                        <div className="flex items-center gap-3">
                          <div className="bg-emerald-100 text-emerald-700 w-10 h-10 flex items-center justify-center rounded-xl">
                            {guest.table_number}
                          </div>
                          <span className="font-bold text-slate-700">
                            {guest.guest_name || ""}
                          </span>
                        </div>
                        <button
                          onClick={() =>
                            handleDeleteGuest(guest.id, guest.guest_name)
                          }
                          className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {isQrModalOpen && selectedEvent && (
        <div className="fixed inset-0 bg-clay-scrim flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] z-[200]">
          <div className="bg-clay-surface w-full max-w-md rounded-clay-lg shadow-clay-modal flex flex-col overflow-hidden animate-in zoom-in-95 duration-200 max-h-full">
            <div className="p-6 flex justify-between items-center bg-clay-well shrink-0">
              <h2 className="text-2xl font-black text-slate-800">QR מעוצב</h2>
              <button
                onClick={() => setIsQrModalOpen(false)}
                aria-label="סגור"
                className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full hover:bg-clay-well-deep transition-colors"
              >
                <X size={24} />
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1 pb-8">
              <AdminQRGenerator
                key={selectedEvent.id}
                defaultUrl={`${window.location.origin}/event/${selectedEvent.id}`}
                defaultColor={
                  formData.design_config?.colors?.primary || DEFAULT_PRIMARY
                }
                eventName={formData.name}
                backgroundColor={formData.design_config?.colors?.background}
              />
            </div>
          </div>
        </div>
      )}
      {isDatingManagerOpen && (
        <div className="fixed inset-0 bg-clay-scrim flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] z-[200]">
          <div className="bg-clay-surface w-full max-w-5xl rounded-clay-lg shadow-clay-modal flex flex-col overflow-hidden animate-in zoom-in-95 max-h-full">
            <div className="p-6 md:p-8 border-b border-clay-well-deep flex justify-between items-center bg-rose-50/50 shrink-0">
              <div>
                <h2 className="text-2xl font-black text-slate-800 flex items-center gap-2">
                  <Heart className="text-rose-700" /> ניהול דייטליין (פרופילים)
                </h2>
                <p className="text-rose-700 font-bold mt-1">
                  סה"כ פרופילים: {datingProfiles.length}
                </p>
              </div>
              <button
                onClick={() => setIsDatingManagerOpen(false)}
                className="w-11 h-11 shrink-0 flex items-center justify-center hover:bg-rose-100 text-rose-700 rounded-full transition-colors"
              >
                <X size={24} />
              </button>
            </div>

            <div className="flex-1 bg-clay-well p-6 md:p-8 overflow-y-auto">
              {datingLoading ? (
                <div className="flex justify-center py-20">
                  <Loader2 className="animate-spin text-rose-700" size={48} />
                </div>
              ) : datingProfiles.length === 0 ? (
                <div className="text-center py-20 text-clay-muted">
                  <Heart size={48} className="mx-auto mb-3 opacity-20" />
                  <p className="font-medium text-lg">אין פרופילים בדייטליין</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {datingProfiles.map((profile) => (
                    <div
                      key={profile.id}
                      className="bg-clay-surface rounded-[1.5rem] overflow-hidden shadow-clay-sm border border-clay-well-deep hover:border-rose-200 hover:shadow-clay-md transition-all flex flex-col"
                    >
                      {/* Profile Image */}
                      <div className="w-full h-40 bg-gradient-to-br from-rose-100 to-pink-100 flex items-center justify-center overflow-hidden">
                        {profile.photo_url ? (
                          <img
                            src={profile.photo_url}
                            alt={profile.name}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Heart
                            size={48}
                            className="text-rose-300 opacity-50"
                          />
                        )}
                      </div>

                      {/* Profile Info */}
                      <div className="p-4 flex flex-col flex-1">
                        <div className="flex items-start justify-between mb-2">
                          <div>
                            <h3 className="font-black text-slate-800 text-lg">
                              {profile.name}
                            </h3>
                            {profile.age && (
                              <p className="text-sm text-clay-muted font-semibold">
                                {profile.age} שנים
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Connection & Location */}
                        {(profile.connection || profile.location) && (
                          <div className="text-xs text-slate-600 mb-3 space-y-1">
                            {profile.connection && (
                              <p className="font-semibold">
                                <span className="text-clay-muted">קשר:</span>{" "}
                                {profile.connection}
                              </p>
                            )}
                            {profile.location && (
                              <p className="font-semibold">
                                <span className="text-clay-muted">מיקום:</span>{" "}
                                {profile.location}
                              </p>
                            )}
                          </div>
                        )}

                        {/* Seeking Badge */}
                        {profile.seeking && (
                          <div className="mb-3">
                            <span className="inline-block bg-rose-100 text-rose-700 text-xs font-bold px-3 py-1 rounded-full">
                              מחפש/ת: {profile.seeking}
                            </span>
                          </div>
                        )}

                        {/* Bio */}
                        {profile.bio && (
                          <p className="text-sm text-slate-600 mb-4 line-clamp-2 flex-1">
                            {profile.bio}
                          </p>
                        )}

                        {/* Delete Button */}
                        <button
                          onClick={() =>
                            handleDeleteDatingProfile(profile.id, profile.name)
                          }
                          className="w-full mt-auto bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold py-3 rounded-lg transition-colors flex items-center justify-center gap-2 text-sm"
                        >
                          <Trash2 size={16} /> מחק פרופיל
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {isIcebreakerUserManagerOpen && (
        <div className="fixed inset-0 z-[200] bg-clay-page flex flex-col animate-in fade-in duration-300">
          <div className="p-6 md:p-8 pt-[calc(1.5rem+env(safe-area-inset-top))] md:pt-[calc(2rem+env(safe-area-inset-top))] flex justify-between items-center bg-clay-surface shadow-clay-sm z-10">
            <div>
              <h2 className="text-3xl font-black text-slate-800">
                משתמשי IceBreaker
              </h2>
            </div>
            <button
              onClick={() => setIsIcebreakerUserManagerOpen(false)}
              className="bg-clay-chip p-3 rounded-xl"
            >
              <X size={24} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-6 md:p-10 pb-[calc(1.5rem+env(safe-area-inset-bottom))] md:pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {icebreakerProfiles.map((profile) => (
                <div
                  key={profile.id}
                  className="bg-clay-surface rounded-[2rem] p-5 shadow-clay flex items-center gap-4"
                >
                  <h3 className="font-black">{profile.name}</h3>
                  <button
                    onClick={() =>
                      handleDeleteIcebreakerProfile(profile.id, profile.name)
                    }
                    className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* --- ניהול קיר התהילה --- */}
      {isWallOfFameOpen && (
        <div className="fixed inset-0 bg-clay-scrim flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] z-[200]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="wall-of-fame-title"
            className="bg-clay-surface w-full max-w-5xl rounded-clay-lg shadow-clay-modal flex flex-col overflow-hidden animate-in zoom-in-95 max-h-full"
          >
            <div className="p-6 md:p-8 border-b border-clay-well-deep flex justify-between items-center bg-cyan-50/50 shrink-0">
              <div>
                <h2
                  id="wall-of-fame-title"
                  className="text-2xl font-black text-slate-800 flex items-center gap-2"
                >
                  <Trophy className="text-cyan-800" /> ניהול קיר התהילה
                </h2>
                <p className="text-cyan-800 font-bold mt-1">
                  משימות שמוצגות לאורחים: {wallEntries.length}
                </p>
              </div>
              <button
                onClick={() => setIsWallOfFameOpen(false)}
                aria-label="סגור"
                className="w-11 h-11 shrink-0 flex items-center justify-center hover:bg-cyan-100 text-cyan-800 rounded-full transition-colors"
              >
                <X size={24} />
              </button>
            </div>

            <div className="flex-1 bg-clay-well p-6 md:p-8 overflow-y-auto">
              {wallLoading ? (
                <div className="flex justify-center py-20">
                  <Loader2 className="animate-spin text-cyan-800" size={48} />
                </div>
              ) : wallEntries.length === 0 ? (
                <div className="text-center py-20 text-clay-muted">
                  <Trophy size={48} className="mx-auto mb-3 opacity-20" />
                  <p className="font-medium text-lg">
                    קיר התהילה ריק — עדיין לא הושלמו משימות.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {wallEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className={`${CLAY_CARD} overflow-hidden flex flex-col`}
                    >
                      <div className="aspect-square w-full p-2">
                        {entry.photo_url ? (
                          <img
                            src={entry.photo_url}
                            alt={`הוכחת משימה של ${entry.guest1_name} ו-${entry.guest2_name}`}
                            loading="lazy"
                            className="w-full h-full object-cover rounded-clay-field"
                          />
                        ) : (
                          <div
                            className={`w-full h-full rounded-clay-field flex flex-col items-center justify-center gap-2 text-clay-muted ${CLAY_INSET}`}
                          >
                            <ImageIcon size={36} className="opacity-40" />
                            <span className="text-xs font-bold">
                              ללא תמונת הוכחה
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="p-4 pt-2 flex flex-col flex-1 gap-3">
                        <p className="font-black text-slate-800 flex items-center gap-2">
                          <Users size={16} className="text-cyan-800 shrink-0" />
                          <span className="line-clamp-1">
                            {entry.guest1_name} & {entry.guest2_name}
                          </span>
                        </p>
                        <div className={`p-3 rounded-2xl ${CLAY_INSET}`}>
                          <p className="text-[10px] font-bold text-clay-muted uppercase tracking-widest mb-1">
                            המשימה
                          </p>
                          <p className="text-sm font-bold text-slate-700 leading-snug">
                            "{entry.mission_text}"
                          </p>
                        </div>
                        {entry.completed_at && (
                          <p className="text-xs text-clay-muted font-medium">
                            הושלמה:{" "}
                            {new Date(entry.completed_at).toLocaleString(
                              "he-IL",
                            )}
                          </p>
                        )}
                        <button
                          onClick={() => handleDeleteWallEntry(entry)}
                          disabled={deletingWallEntryId === entry.id}
                          className="mt-auto w-full min-h-11 bg-rose-700 hover:bg-rose-800 text-white font-black py-3 rounded-full shadow-clay-btn transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                        >
                          {deletingWallEntryId === entry.id ? (
                            <Loader2 size={18} className="animate-spin" />
                          ) : (
                            <Trash2 size={18} />
                          )}
                          מחק
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {isIcebreakerModalOpen && (
        <div className="fixed inset-0 z-[200] bg-clay-page flex flex-col animate-in fade-in duration-300">
          <div className="p-6 md:p-8 pt-[calc(1.5rem+env(safe-area-inset-top))] md:pt-[calc(2rem+env(safe-area-inset-top))] flex justify-between items-center bg-clay-surface shadow-clay-sm z-10">
            <div>
              <h2 className="text-3xl font-black text-slate-800">
                בנק המשימות
              </h2>
            </div>
            <button
              onClick={() => setIsIcebreakerModalOpen(false)}
              className="bg-clay-chip p-3 rounded-xl"
            >
              <X size={24} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-6 md:p-10 pb-[calc(1.5rem+env(safe-area-inset-bottom))] md:pb-[calc(2.5rem+env(safe-area-inset-bottom))] max-w-4xl mx-auto w-full">
            <div className="bg-clay-surface p-6 rounded-3xl mb-6 flex">
              <input
                type="text"
                value={newMissionText}
                onChange={(e) => setNewMissionText(e.target.value)}
                placeholder="הוסף משימה..."
                className="w-full flex-1 p-4 bg-clay-well rounded-xl"
              />
              <button
                onClick={handleAddMission}
                className="bg-cyan-700 text-white font-black px-6 py-4 rounded-xl"
              >
                הוסף
              </button>
            </div>
            <div className="space-y-3">
              {icebreakerMissions.map((mission) => (
                <div
                  key={mission.id}
                  className="bg-clay-surface p-5 rounded-2xl flex justify-between"
                >
                  <p className="font-medium">{mission.content}</p>
                  <button
                    onClick={() => handleDeleteMission(mission.id)}
                    className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 size={20} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Admin;
