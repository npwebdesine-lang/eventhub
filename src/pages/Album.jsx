import { useEffect, useState, useRef, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import {
  Loader2,
  X,
  ChevronRight,
  ChevronLeft,
  Heart,
  Sparkles,
  Image as ImageIcon,
  MessageCircle,
  Quote,
  UploadCloud,
  Plus,
  PenLine,
} from "lucide-react";
import { useToast } from "../components/Toast";
import { safeGetItem, safeSetItem } from "../lib/safeStorage";
import { getOrCreateDeviceId, isValidUUIDv4 } from "../utils/deviceId";
import {
  MAX_PHOTOS_PER_GUEST,
  countMyPhotos,
  isPhotoLimitError,
  isUploadablePhoto,
  uploadGuestPhoto,
} from "../lib/photoUpload";
import gsap from "gsap";
import { useModalBehavior } from "../components/Modal";
import VideoTile from "../components/VideoTile";
import { appendUnique, olderThan, orderNewestFirst } from "../lib/pagination";
import { DEFAULT_PRIMARY, clayButtonStyle, clayHeroStyle } from "../lib/clay";
import { accentOn } from "../lib/colors";
import { useEventBackdrop } from "../lib/useEventBackdrop";
import { isVideoMedia } from "../lib/videoUtils";

const PAGE_SIZE = 24;

// הקישור היחיד לגלריה מוביל אורח חדש בשלושה שלבים: העלאת תמונות → ברכה →
// הגלריה המלאה. מי שסיים או דילג על שלב הברכה מסומן כאן (לפי אירוע), וחוזר
// בפעם הבאה ישר לגלריה. כפתורי ההעלאה והברכה נשארים בכותרת הגלריה.
const FUNNEL_UPLOAD = "upload";
const FUNNEL_BLESSING = "blessing";
const funnelDoneKey = (eventId) => `album_funnel_done_${eventId}`;
// שם להעלאה למי שלא נרשם באפליקציה. מפתח נפרד בכוונה: guest_name מסמן ב-Home
// אורח רשום, וכתיבה אליו מכאן הייתה מדלגת לו על ההרשמה.
const UPLOADER_NAME_KEY = "album_uploader_name";

const Album = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [eventData, setEventData] = useState(null);
  useEventBackdrop(eventData?.design_config?.colors?.background);
  const [photos, setPhotos] = useState([]);
  const [blessings, setBlessings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedIndex, setSelectedIndex] = useState(null);
  const [activeTab, setActiveTab] = useState("photos"); // 'photos' | 'blessings'

  const [photosHasMore, setPhotosHasMore] = useState(true);
  const [blessingsHasMore, setBlessingsHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  // לכל לשונית דגל כישלון משלה: אחרי כישלון הטעינה האוטומטית נעצרת עד
  // "נסו שוב", אחרת ה-sentinel הגלוי מריץ אותה בלולאה.
  const [loadFailed, setLoadFailed] = useState({
    photos: false,
    blessings: false,
  });
  const photosCursor = useRef(null);
  const blessingsCursor = useRef(null);

  // null = הגלריה המלאה; FUNNEL_UPLOAD / FUNNEL_BLESSING = שלבי הפתיחה.
  const [funnelStep, setFunnelStep] = useState(null);
  const [justUploaded, setJustUploaded] = useState(false);
  // null כשאין העלאה; { done, total } בזמן העלאה.
  const [uploadProgress, setUploadProgress] = useState(null);
  const [myPhotoCount, setMyPhotoCount] = useState(0);
  const registeredName = safeGetItem("guest_name") || "";
  const [uploaderName, setUploaderName] = useState(
    () => registeredName || safeGetItem(UPLOADER_NAME_KEY) || "",
  );

  const headerRef = useRef(null);
  const gridRef = useRef(null);
  const decorationsRef = useRef([]);
  const sentinelRef = useRef(null);

  // שתי הפונקציות מחזירות true בהצלחה ו-false בכישלון.
  const fetchPhotos = useCallback(
    async ({ reset = false } = {}) => {
      const query = orderNewestFirst(
        supabase
          .from("photos")
          .select("id, image_url, guest_name, created_at, media_type")
          .eq("event_id", id),
      ).limit(PAGE_SIZE);
      const { data, error } = await (reset
        ? query
        : olderThan(query, photosCursor.current));
      if (error) {
        console.error(error);
        return false;
      }
      const rows = data || [];
      if (rows.length < PAGE_SIZE) setPhotosHasMore(false);
      if (rows.length > 0) photosCursor.current = rows[rows.length - 1];
      setPhotos((prev) => (reset ? rows : appendUnique(prev, rows)));
      return true;
    },
    [id],
  );

  const fetchBlessings = useCallback(
    async ({ reset = false } = {}) => {
      const query = orderNewestFirst(
        supabase
          .from("blessings")
          .select("id, guest_name, message, image_url, created_at")
          .eq("event_id", id)
          .eq("is_approved", true),
      ).limit(PAGE_SIZE);
      const { data, error } = await (reset
        ? query
        : olderThan(query, blessingsCursor.current));
      if (error) {
        console.error(error);
        return false;
      }
      const rows = data || [];
      if (rows.length < PAGE_SIZE) setBlessingsHasMore(false);
      if (rows.length > 0) blessingsCursor.current = rows[rows.length - 1];
      setBlessings((prev) => (reset ? rows : appendUnique(prev, rows)));
      return true;
    },
    [id],
  );

  // Initial load — first page only; the rest streams in on scroll
  useEffect(() => {
    let isMounted = true;
    const fetchAlbumData = async () => {
      try {
        const { data: event, error: eventError } = await supabase
          .from("events")
          .select("id, name, design_config, active_modules")
          .eq("id", id)
          .single();
        if (eventError) throw eventError;
        if (!isMounted) return;
        setEventData(event);

        // שלבי הפתיחה רק למי שעוד לא סיים אותם, ורק עם המודולים הפעילים:
        // בלי "כל אחד צלם" מתחילים בברכה, ובלי שניהם — ישר לגלריה.
        const photoOn = Boolean(event.active_modules?.photo);
        const blessingsOn = Boolean(event.active_modules?.blessings);
        if (safeGetItem(funnelDoneKey(id)) !== "1") {
          setFunnelStep(
            photoOn ? FUNNEL_UPLOAD : blessingsOn ? FUNNEL_BLESSING : null,
          );
        }
        const deviceId = getOrCreateDeviceId();
        if (photoOn && isValidUUIDv4(deviceId)) {
          countMyPhotos(id, deviceId)
            .then((count) => isMounted && setMyPhotoCount(count))
            .catch((error) => console.error(error));
        }

        const photosLoaded = await fetchPhotos({ reset: true });
        const blessingsLoaded = event.active_modules?.blessings
          ? await fetchBlessings({ reset: true })
          : true;
        if (!event.active_modules?.blessings) setBlessingsHasMore(false);
        if (isMounted && (!photosLoaded || !blessingsLoaded)) {
          setLoadFailed({
            photos: !photosLoaded,
            blessings: !blessingsLoaded,
          });
        }
      } catch (error) {
        console.error("Error fetching album:", error);
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    fetchAlbumData();
    return () => {
      isMounted = false;
    };
  }, [id, fetchPhotos, fetchBlessings]);

  // Infinite scroll for whichever tab is active
  useEffect(() => {
    const hasMore = activeTab === "photos" ? photosHasMore : blessingsHasMore;
    if (!sentinelRef.current || !hasMore || loadFailed[activeTab]) return;
    const tab = activeTab;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !loadingMore && hasMore) {
          setLoadingMore(true);
          const loader = tab === "photos" ? fetchPhotos() : fetchBlessings();
          loader
            .then((loaded) => {
              if (!loaded) setLoadFailed((prev) => ({ ...prev, [tab]: true }));
            })
            .finally(() => setLoadingMore(false));
        }
      },
      { rootMargin: "300px" },
    );
    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
    // funnelStep: ה-sentinel קיים רק בגלריה המלאה, ולכן מתחברים מחדש כשהיא
    // נחשפת אחרי שלבי הפתיחה.
  }, [
    funnelStep,
    activeTab,
    photosHasMore,
    blessingsHasMore,
    loadingMore,
    loadFailed,
    fetchPhotos,
    fetchBlessings,
  ]);

  // Header entrance + floating decorations. The decoration tweens loop forever
  // (repeat: -1), so they are captured and killed on cleanup to avoid leaking
  // into GSAP's global ticker after unmount.
  useEffect(() => {
    if (loading || !eventData) return;
    const tweens = [
      gsap.fromTo(
        headerRef.current,
        { y: -80, opacity: 0 },
        { y: 0, opacity: 1, duration: 1.2, ease: "power3.out" },
      ),
    ];
    decorationsRef.current.forEach((el, index) => {
      if (el) {
        tweens.push(
          gsap.to(el, {
            y: "random(-30, 30)",
            x: "random(-30, 30)",
            rotation: "random(-20, 20)",
            duration: "random(3, 6)",
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
            delay: index * 0.2,
          }),
        );
      }
    });
    return () => tweens.forEach((t) => t.kill());
  }, [loading, eventData]);

  useEffect(() => {
    if (!loading && (photos.length > 0 || blessings.length > 0)) {
      const tween = gsap.fromTo(
        ".media-card",
        { scale: 0.8, opacity: 0, y: 50 },
        {
          scale: 1,
          opacity: 1,
          y: 0,
          duration: 0.6,
          stagger: 0.05,
          ease: "back.out(1.2)",
          clearProps: "all",
        },
      );
      return () => tween.kill();
    }
  }, [loading, funnelStep, activeTab, photos.length, blessings.length]);

  // Lightbox keyboard: Escape closes; arrows step through photos (this screen
  // lays the "next" control on the right, so ArrowRight advances).
  useModalBehavior({
    open: selectedIndex !== null && activeTab === "photos",
    onClose: () => setSelectedIndex(null),
    onArrowRight: () =>
      setSelectedIndex((p) =>
        p === null ? p : p === photos.length - 1 ? 0 : p + 1,
      ),
    onArrowLeft: () =>
      setSelectedIndex((p) =>
        p === null ? p : p === 0 ? photos.length - 1 : p - 1,
      ),
  });

  if (loading)
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-clay-gradient">
        <div className="relative">
          <Loader2 className="animate-spin text-clay-muted mb-6" size={56} />
          <div
            className="absolute inset-0 rounded-full animate-pulse opacity-20 bg-slate-400"
            style={{ width: "72px", height: "72px", left: "-8px", top: "-8px" }}
          />
        </div>
        <p className="text-slate-600 font-black text-lg animate-pulse">
          מכין את הרגעים שלכם...
        </p>
      </div>
    );
  if (!eventData)
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-700 text-2xl font-black bg-clay-gradient">
        האירוע לא נמצא 💔
      </div>
    );

  const handleNext = (e) => {
    e?.stopPropagation();
    setSelectedIndex((prev) => (prev === photos.length - 1 ? 0 : prev + 1));
  };
  const handlePrev = (e) => {
    e?.stopPropagation();
    setSelectedIndex((prev) => (prev === 0 ? photos.length - 1 : prev - 1));
  };

  // משיכת צבע המיתוג מהאירוע (המשטח קבוע בסגנון חימר)
  const primaryColor =
    eventData.design_config?.colors?.primary || DEFAULT_PRIMARY;
  const photoOn = Boolean(eventData.active_modules?.photo);
  const blessingsOn = Boolean(eventData.active_modules?.blessings);
  const atPhotoLimit = myPhotoCount >= MAX_PHOTOS_PER_GUEST;

  const finishFunnel = () => {
    safeSetItem(funnelDoneKey(id), "1");
    setFunnelStep(null);
    setActiveTab("photos");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // גם "כן, לכתוב ברכה" מסמן את הפתיחה כגמורה: עמוד הברכה מחזיר לכאן
  // (from=album), ואז נפתחת ישר הגלריה המלאה.
  const goToBlessing = () => {
    safeSetItem(funnelDoneKey(id), "1");
    navigate(`/blessing?event=${id}&from=album`);
  };

  // העלאה מרובה, תמונה אחרי תמונה (כל אחת נדחסת בדפדפן — במקביל זה היה מעמיס
  // על טלפון חלש). קובץ שנכשל מדולג; מכסת 10 התמונות נאכפת גם כאן וגם בשרת.
  // מחזיר כמה תמונות עלו.
  const uploadFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length || uploadProgress) return 0;

    const valid = files.filter(isUploadablePhoto);
    const invalidCount = files.length - valid.length;
    const remaining = MAX_PHOTOS_PER_GUEST - myPhotoCount;
    if (remaining <= 0) {
      showToast(`הגעתם למגבלת ${MAX_PHOTOS_PER_GUEST} תמונות`, "warning");
      return 0;
    }
    const batch = valid.slice(0, remaining);
    if (!batch.length) {
      showToast("יש לבחור תמונות (JPG, PNG, WEBP) עד 15MB", "error");
      return 0;
    }

    const name = uploaderName.trim();
    if (!registeredName && name) safeSetItem(UPLOADER_NAME_KEY, name);
    const guestId = getOrCreateDeviceId();

    const added = [];
    let failed = 0;
    let limitHit = valid.length > batch.length;
    setUploadProgress({ done: 0, total: batch.length });
    for (let i = 0; i < batch.length; i++) {
      try {
        added.push(
          await uploadGuestPhoto({
            eventId: id,
            guestId,
            guestName: name,
            file: batch[i],
          }),
        );
      } catch (error) {
        console.error(error);
        if (isPhotoLimitError(error)) {
          limitHit = true;
          break;
        }
        failed += 1;
      }
      setUploadProgress({ done: i + 1, total: batch.length });
    }
    setUploadProgress(null);

    if (added.length) {
      const ids = new Set(added.map((row) => row.id));
      // החדשה ביותר ראשונה, כמו סדר הגלריה.
      setPhotos((prev) => [
        ...[...added].reverse(),
        ...prev.filter((p) => !ids.has(p.id)),
      ]);
      setMyPhotoCount((count) => count + added.length);
    }

    const notes = [];
    if (failed) notes.push(`${failed} לא הועלו`);
    if (invalidCount) notes.push(`${invalidCount} אינם תמונה נתמכת`);
    if (limitHit) notes.push(`הגעתם למגבלת ${MAX_PHOTOS_PER_GUEST} תמונות`);
    if (added.length) {
      showToast(
        `${added.length === 1 ? "התמונה הועלתה" : `${added.length} תמונות הועלו`} ✓${
          notes.length ? ` · ${notes.join(" · ")}` : ""
        }`,
        notes.length ? "warning" : "success",
      );
    } else {
      showToast(
        notes.length ? `ההעלאה נכשלה · ${notes.join(" · ")}` : "ההעלאה נכשלה",
        "error",
      );
    }
    return added.length;
  };

  const handleUploadInput = async (e, { fromFunnel = false } = {}) => {
    const input = e.target;
    const files = Array.from(input.files || []);
    input.value = "";
    const uploaded = await uploadFiles(files);
    if (fromFunnel && uploaded > 0) {
      if (blessingsOn) {
        setJustUploaded(true);
        setFunnelStep(FUNNEL_BLESSING);
      } else {
        finishFunnel();
      }
    }
  };

  const skipUpload = () =>
    blessingsOn ? setFunnelStep(FUNNEL_BLESSING) : finishFunnel();

  const uploadLabel = uploadProgress
    ? `מעלה ${uploadProgress.done} מתוך ${uploadProgress.total}...`
    : null;

  return (
    <div
      className="min-h-screen overflow-x-hidden relative font-sans bg-clay-gradient"
      dir="rtl"
    >
      {/* עיטורים מרחפים ברקע */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div
          ref={(el) => (decorationsRef.current[0] = el)}
          className="absolute -top-20 -right-20 w-96 h-96 rounded-full blur-[100px] opacity-10"
          style={{ backgroundColor: primaryColor }}
        ></div>
        <div
          ref={(el) => (decorationsRef.current[1] = el)}
          className="absolute top-1/2 -left-32 w-[30rem] h-[30rem] rounded-full blur-[120px] opacity-[0.05]"
          style={{ backgroundColor: primaryColor }}
        ></div>
        <div
          ref={(el) => (decorationsRef.current[2] = el)}
          className="absolute -bottom-40 right-1/4 w-80 h-80 rounded-full blur-[90px] opacity-10"
          style={{ backgroundColor: primaryColor }}
        ></div>
        <Heart
          ref={(el) => (decorationsRef.current[3] = el)}
          className="absolute top-32 left-10 opacity-20"
          style={{ color: accentOn(primaryColor) }}
          size={64}
        />
        <Sparkles
          ref={(el) => (decorationsRef.current[4] = el)}
          className="absolute bottom-1/3 right-10 opacity-20"
          style={{ color: accentOn(primaryColor) }}
          size={48}
        />
      </div>

      {/* Header עם gradient ואנימציות */}
      <div
        ref={headerRef}
        className="rounded-b-[2.5rem] pt-[calc(5rem+env(safe-area-inset-top))] pb-28 px-6 relative z-10 flex flex-col items-center text-center overflow-hidden"
        style={{
          ...clayHeroStyle(primaryColor),
          boxShadow:
            "9px 9px 24px rgba(0,0,0,0.16), inset 2px 2px 5px rgba(255,255,255,0.25), inset -2px -2px 5px rgba(0,0,0,0.12)",
        }}
      >
        {/* Decorative floating elements */}
        <div className="absolute top-10 right-12 w-24 h-24 rounded-full opacity-10 bg-white float-effect" />
        <div className="absolute bottom-8 left-8 w-32 h-32 rounded-full opacity-10 bg-white float-delayed" />

        <div className="relative z-10">
          <div className="w-20 h-20 rounded-full flex items-center justify-center mb-6 bg-white/20 shadow-[inset_2px_2px_5px_rgba(255,255,255,0.35),inset_-2px_-2px_5px_rgba(0,0,0,0.12)] hover:scale-110 transition-transform mx-auto">
            <ImageIcon size={32} />
          </div>
          <p className="font-bold text-xs uppercase tracking-widest mb-2">
            האלבום הדיגיטלי של
          </p>
          <h1
            className="text-4xl md:text-5xl font-black leading-tight drop-shadow-lg"
            style={{ fontFamily: "'Assistant', sans-serif" }}
          >
            {eventData.name}
          </h1>
        </div>

        {/* שלב 3: העלאה וברכה נשארים זמינים גם אחרי שלבי הפתיחה */}
        {!funnelStep && (photoOn || blessingsOn) && (
          <div className="relative z-10 flex flex-wrap justify-center gap-2 mt-7">
            {photoOn && (
              <label
                className={`min-h-11 flex items-center gap-1.5 px-5 rounded-full font-bold text-sm bg-white/20 shadow-[inset_2px_2px_5px_rgba(255,255,255,0.3),inset_-2px_-2px_5px_rgba(0,0,0,0.1)] transition-all ${
                  uploadProgress || atPhotoLimit
                    ? "opacity-70 cursor-default"
                    : "cursor-pointer active:scale-95 hover:bg-white/30"
                }`}
                title={
                  atPhotoLimit
                    ? `הגעתם למגבלת ${MAX_PHOTOS_PER_GUEST} תמונות`
                    : undefined
                }
              >
                {uploadProgress ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Plus size={16} />
                )}
                <span role={uploadProgress ? "status" : undefined}>
                  {uploadLabel || "העלאת תמונות"}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={Boolean(uploadProgress) || atPhotoLimit}
                  onChange={(e) => handleUploadInput(e)}
                  className="sr-only"
                />
              </label>
            )}
            {blessingsOn && (
              <button
                type="button"
                onClick={goToBlessing}
                className="min-h-11 flex items-center gap-1.5 px-5 rounded-full font-bold text-sm bg-white/20 shadow-[inset_2px_2px_5px_rgba(255,255,255,0.3),inset_-2px_-2px_5px_rgba(0,0,0,0.1)] hover:bg-white/30 active:scale-95 transition-all"
              >
                <PenLine size={16} /> הוספת ברכה
              </button>
            )}
          </div>
        )}

        {/* טאבים עם אנימציות חלקות */}
        {!funnelStep && blessingsOn && (
          <div className="flex bg-[var(--hero-chip)] p-2 rounded-full mt-10 shadow-[inset_2px_2px_5px_rgba(0,0,0,0.14),inset_-2px_-2px_5px_rgba(255,255,255,0.15)] gap-2">
            <button
              onClick={() => setActiveTab("photos")}
              className={`flex items-center gap-2 px-7 py-3 rounded-full font-bold text-sm transition-all duration-300 button-pulse ${
                activeTab === "photos"
                  ? "bg-white shadow-[4px_4px_10px_rgba(0,0,0,0.14)] scale-105"
                  : "hover:bg-[var(--hero-chip)]"
              }`}
              style={
                activeTab === "photos" ? { color: accentOn(primaryColor) } : {}
              }
            >
              <ImageIcon size={18} /> תמונות
            </button>
            <button
              onClick={() => setActiveTab("blessings")}
              className={`flex items-center gap-2 px-7 py-3 rounded-full font-bold text-sm transition-all duration-300 button-pulse ${
                activeTab === "blessings"
                  ? "bg-white shadow-[4px_4px_10px_rgba(0,0,0,0.14)] scale-105"
                  : "hover:bg-[var(--hero-chip)]"
              }`}
              style={
                activeTab === "blessings"
                  ? { color: accentOn(primaryColor) }
                  : {}
              }
            >
              <MessageCircle size={18} /> ברכות
            </button>
          </div>
        )}
      </div>

      <div className="relative z-20 px-4 md:px-8 -mt-10 pb-32 max-w-[1800px] mx-auto">
        {/* שלבים 1-2: העלאה → ברכה, לפני הגלריה המלאה */}
        {funnelStep && (
          <div
            className="max-w-md mx-auto rounded-clay-lg p-7 text-center bg-clay-surface shadow-clay-lg"
            style={{
              animation: "bounce-in 0.6s cubic-bezier(0.34, 1.56, 0.64, 1)",
            }}
          >
            {/* מחוון שלבים: שתי נקודות כשיש גם העלאה וגם ברכה */}
            {photoOn && blessingsOn && (
              <div
                className="flex justify-center gap-2 mb-5"
                aria-label={`שלב ${funnelStep === FUNNEL_UPLOAD ? 1 : 2} מתוך 2`}
              >
                {[FUNNEL_UPLOAD, FUNNEL_BLESSING].map((step) => (
                  <span
                    key={step}
                    className={`h-2 rounded-full transition-all ${
                      step === funnelStep ? "w-7" : "w-2 bg-clay-well-deep"
                    }`}
                    style={
                      step === funnelStep
                        ? { backgroundColor: accentOn(primaryColor) }
                        : undefined
                    }
                  />
                ))}
              </div>
            )}

            <div className="w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-5 bg-clay-well shadow-clay-inset-deep">
              {funnelStep === FUNNEL_UPLOAD ? (
                <UploadCloud size={36} style={{ color: accentOn(primaryColor) }} />
              ) : (
                <MessageCircle
                  size={34}
                  style={{ color: accentOn(primaryColor) }}
                />
              )}
            </div>

            {funnelStep === FUNNEL_UPLOAD ? (
              <>
                <h2
                  className="text-2xl font-black text-slate-700 leading-snug mb-1"
                  style={{ fontFamily: "'Assistant', sans-serif" }}
                >
                  תודה שחגגתם איתנו!
                </h2>
                <p className="text-slate-600 font-medium mb-6">
                  יש לכם תמונות או סרטונים מהאירוע?
                </p>

                {!registeredName && (
                  <div className="mb-4 text-right">
                    <label
                      htmlFor="album-uploader-name"
                      className="block text-xs font-bold text-clay-muted pr-2 mb-1"
                    >
                      השם שלכם (יופיע ליד התמונות)
                    </label>
                    <input
                      id="album-uploader-name"
                      type="text"
                      value={uploaderName}
                      onChange={(e) => setUploaderName(e.target.value)}
                      maxLength={60}
                      placeholder="לא חובה"
                      disabled={Boolean(uploadProgress)}
                      className="w-full p-4 rounded-clay-field bg-clay-well shadow-clay-inset outline-none focus:ring-2 focus:ring-clay-ink/30 font-medium text-slate-700"
                    />
                  </div>
                )}

                {uploadProgress && (
                  <div className="mb-4" role="status">
                    <p className="text-sm font-bold text-slate-600 mb-2 tabular-nums">
                      {uploadLabel}
                    </p>
                    <div className="h-2.5 rounded-full bg-clay-well shadow-clay-inset overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(
                            8,
                            (uploadProgress.done / uploadProgress.total) * 100,
                          )}%`,
                          backgroundColor: accentOn(primaryColor),
                        }}
                      />
                    </div>
                  </div>
                )}

                <label
                  className={`w-full min-h-14 flex items-center justify-center gap-2 font-black text-lg rounded-full transition-all ${
                    uploadProgress || atPhotoLimit
                      ? "opacity-60 cursor-default"
                      : "cursor-pointer active:scale-[0.97]"
                  }`}
                  style={clayButtonStyle(primaryColor)}
                >
                  {uploadProgress ? (
                    <Loader2 size={22} className="animate-spin" />
                  ) : (
                    <UploadCloud size={22} />
                  )}
                  העלאת תמונות
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={Boolean(uploadProgress) || atPhotoLimit}
                    onChange={(e) => handleUploadInput(e, { fromFunnel: true })}
                    className="sr-only"
                  />
                </label>
                <p className="mt-2 text-xs font-bold text-clay-muted">
                  {atPhotoLimit
                    ? `הגעתם למגבלת ${MAX_PHOTOS_PER_GUEST} תמונות`
                    : `אפשר לבחור כמה תמונות יחד · עד ${MAX_PHOTOS_PER_GUEST} לאורח`}
                </p>

                <button
                  type="button"
                  onClick={skipUpload}
                  disabled={Boolean(uploadProgress)}
                  className="mt-4 w-full min-h-12 rounded-full font-bold text-slate-600 bg-clay-chip shadow-clay-md active:shadow-clay-pressed transition-all disabled:opacity-50"
                >
                  {atPhotoLimit ? "המשך" : "אין לי תמונות להעלות"}
                </button>
              </>
            ) : (
              <>
                <h2
                  className="text-2xl font-black text-slate-700 leading-snug mb-6"
                  style={{ fontFamily: "'Assistant', sans-serif" }}
                >
                  {justUploaded
                    ? "תודה על התמונות! תרצו להשאיר לנו גם ברכה?"
                    : "תרצו להשאיר לנו ברכה?"}
                </h2>
                <button
                  type="button"
                  onClick={goToBlessing}
                  className="w-full min-h-14 flex items-center justify-center gap-2 font-black text-lg rounded-full active:scale-[0.97] transition-all"
                  style={clayButtonStyle(primaryColor)}
                >
                  <PenLine size={20} /> כן, לכתוב ברכה
                </button>
                <button
                  type="button"
                  onClick={finishFunnel}
                  className="mt-4 w-full min-h-12 rounded-full font-bold text-slate-600 bg-clay-chip shadow-clay-md active:shadow-clay-pressed transition-all"
                >
                  לא עכשיו, לגלריה המלאה
                </button>
              </>
            )}
          </div>
        )}

        {/* תצוגת תמונות */}
        {!funnelStep && activeTab === "photos" &&
          (photos.length === 0 && !loadFailed.photos ? (
            <div className="text-center py-20 bg-clay-surface rounded-clay shadow-clay max-w-lg mx-auto">
              <ImageIcon
                size={48}
                className="mx-auto mb-4 opacity-20"
                style={{ color: accentOn(primaryColor) }}
              />
              <p className="text-2xl font-black text-slate-800">
                האלבום עדיין ריק.
              </p>
              <p className="font-medium mt-2 text-clay-muted text-sm">
                היו הראשונים להוסיף רגעים מיוחדים!
              </p>
            </div>
          ) : (
            <div
              ref={gridRef}
              className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 gap-4 md:gap-6 space-y-4 md:gap-6"
            >
              {photos.map((photo, index) => (
                <div
                  key={photo.id}
                  onClick={() => setSelectedIndex(index)}
                  className="media-card relative break-inside-avoid rounded-[24px] overflow-hidden cursor-pointer group p-[7px] bg-clay-surface shadow-clay-md transform-gpu card-hover"
                >
                  {isVideoMedia(photo) ? (
                    <VideoTile
                      src={photo.image_url}
                      className="w-full h-auto object-cover bg-clay-well rounded-[18px]"
                      onExpand={() => setSelectedIndex(index)}
                    />
                  ) : (
                    <>
                      <img
                        src={photo.image_url}
                        alt={`Photo by ${photo.guest_name}`}
                        className="w-full h-auto object-cover transition-all duration-700 group-hover:scale-[1.03] bg-clay-well rounded-[18px] shadow-[inset_2px_2px_6px_rgba(0,0,0,0.2)]"
                        loading="lazy"
                        decoding="async"
                      />
                      <div className="absolute inset-[7px] rounded-[18px] bg-gradient-to-t from-slate-950/95 via-slate-900/30 to-transparent opacity-0 group-hover:opacity-100 transition-all duration-500 flex flex-col justify-end p-6">
                        <div className="transform translate-y-4 group-hover:translate-y-0 transition-transform duration-500">
                          <p className="text-white/70 text-[11px] font-bold uppercase tracking-widest mb-2 flex items-center gap-2">
                            <Heart
                              size={12}
                              className="fill-rose-500"
                              style={{ color: accentOn(primaryColor) }}
                            />{" "}
                            צולם ע"י
                          </p>
                          <p
                            className="text-white text-lg font-black tracking-tight"
                            style={{ fontFamily: "'Assistant', sans-serif" }}
                          >
                            {photo.guest_name}
                          </p>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          ))}

        {/* תצוגת ברכות */}
        {!funnelStep && activeTab === "blessings" &&
          (blessings.length === 0 && !loadFailed.blessings ? (
            <div className="text-center py-20 bg-clay-surface rounded-clay shadow-clay max-w-lg mx-auto">
              <MessageCircle
                size={48}
                className="mx-auto mb-4 opacity-20"
                style={{ color: accentOn(primaryColor) }}
              />
              <p className="text-2xl font-black text-slate-800">
                אין ברכות עדיין.
              </p>
              <p className="font-medium mt-2 text-clay-muted text-sm">
                שתפו את הקישור כדי שהאורחים יתחילו לברך!
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {blessings.map((blessing) => (
                <div
                  key={blessing.id}
                  className="media-card relative break-inside-avoid rounded-clay overflow-hidden p-7 flex flex-col h-full transform-gpu card-hover bg-clay-surface shadow-clay"
                >
                  {/* Background quote decoration */}
                  <Quote
                    size={42}
                    className="absolute top-4 right-4 opacity-10"
                    style={{ color: accentOn(primaryColor) }}
                  />

                  {blessing.image_url && (
                    <div className="w-full h-52 mb-6 rounded-clay-field overflow-hidden bg-clay-well shadow-clay-inset-deep p-[5px]">
                      <img
                        src={blessing.image_url}
                        alt="Selfie"
                        className="w-full h-full object-cover hover:scale-105 transition-transform duration-700 rounded-[1.1rem]"
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                  )}

                  <div className="flex-grow mt-3">
                    <p className="text-slate-700 text-base leading-relaxed whitespace-pre-wrap relative z-10 font-medium italic">
                      "{blessing.message}"
                    </p>
                  </div>

                  <div className="mt-8 pt-6 border-t border-clay-line">
                    <p className="text-clay-muted text-[11px] font-bold uppercase tracking-widest mb-2">
                      באהבה מ:
                    </p>
                    <p
                      className="text-lg font-black"
                      style={{
                        color: accentOn(primaryColor),
                        fontFamily: "'Assistant', sans-serif",
                      }}
                    >
                      {blessing.guest_name}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ))}

        {/* Infinite-scroll sentinel for the active tab */}
        {!funnelStep &&
          ((activeTab === "photos" && photosHasMore) ||
            (activeTab === "blessings" && blessingsHasMore)) &&
          (loadFailed[activeTab] ? (
            <div className="flex flex-col items-center gap-3 py-10">
              <p className="text-clay-muted font-bold text-sm">
                לא הצלחנו לטעון את התוכן
              </p>
              <button
                type="button"
                onClick={() =>
                  setLoadFailed((prev) => ({ ...prev, [activeTab]: false }))
                }
                className="font-bold py-3 px-6 rounded-full text-sm active:scale-[0.97] transition-all"
                style={clayButtonStyle(primaryColor)}
              >
                נסו שוב
              </button>
            </div>
          ) : (
            <div ref={sentinelRef} className="flex justify-center py-10">
              {loadingMore && (
                <Loader2 className="animate-spin text-clay-muted" size={28} />
              )}
            </div>
          ))}
      </div>

      {/* Lightbox - אלגנטי עם אנימציות חלקות */}
      {selectedIndex !== null && activeTab === "photos" && (
        <div
          className="fixed inset-0 z-[200] bg-slate-950/95 flex items-center justify-center animate-in fade-in duration-300"
          onClick={() => setSelectedIndex(null)}
          role="dialog"
          aria-modal="true"
          aria-label="תצוגת תמונה"
        >
          {/* Info bar */}
          <div className="absolute top-0 left-0 right-0 p-8 pt-[calc(2rem+env(safe-area-inset-top))] flex justify-between items-center z-50 bg-gradient-to-b from-black/70 via-black/40 to-transparent pointer-events-none">
            <div className="pointer-events-auto">
              <p className="text-white/60 text-xs font-bold uppercase tracking-widest mb-1">
                צלם/ת הרגע
              </p>
              <p
                className="text-white text-2xl font-black"
                style={{ fontFamily: "'Assistant', sans-serif" }}
              >
                {photos[selectedIndex].guest_name}
              </p>
            </div>
            <button
              onClick={() => setSelectedIndex(null)}
              className="pointer-events-auto text-white/50 hover:text-white bg-white/15 hover:bg-white/25 p-3 rounded-full transition-all button-pulse"
              aria-label="סגור תצוגה"
            >
              <X size={26} />
            </button>
          </div>

          {/* Counter */}
          <div className="absolute bottom-[calc(2rem+env(safe-area-inset-bottom))] left-1/2 transform -translate-x-1/2 z-50 text-white/60 text-sm font-bold bg-black/40 px-5 py-2.5 rounded-full">
            {selectedIndex + 1} / {photos.length}
          </div>

          <div
            className="relative w-full h-full flex items-center justify-center p-6 md:p-16"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={handleNext}
              className="absolute right-[max(1.5rem,env(safe-area-inset-right))] md:right-12 z-50 text-white/40 hover:text-white bg-white/10 hover:bg-white/20 p-5 rounded-[1.5rem] transition-all group button-pulse"
              aria-label="התמונה הבאה"
            >
              <ChevronRight
                size={32}
                className="group-hover:scale-125 transition-transform"
              />
            </button>
            {isVideoMedia(photos[selectedIndex]) ? (
              <video
                key={selectedIndex}
                src={photos[selectedIndex].image_url}
                className="max-w-full max-h-[85%] object-contain rounded-[2rem] shadow-[0_0_80px_rgba(0,0,0,0.7)] animate-in zoom-in-95 duration-300"
                controls
                playsInline
                preload="metadata"
              />
            ) : (
              <img
                key={selectedIndex}
                src={photos[selectedIndex].image_url}
                className="max-w-full max-h-[85%] object-contain rounded-[2rem] shadow-[0_0_80px_rgba(0,0,0,0.7)] animate-in zoom-in-95 duration-300"
                alt="Enlarged moment"
              />
            )}
            <button
              onClick={handlePrev}
              className="absolute left-[max(1.5rem,env(safe-area-inset-left))] md:left-12 z-50 text-white/40 hover:text-white bg-white/10 hover:bg-white/20 p-5 rounded-[1.5rem] transition-all group button-pulse"
              aria-label="התמונה הקודמת"
            >
              <ChevronLeft
                size={32}
                className="group-hover:scale-125 transition-transform"
              />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Album;
