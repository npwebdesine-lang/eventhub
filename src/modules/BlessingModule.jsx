import React, { useState, useRef, useEffect } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import gsap from "gsap";
import { compressImage, isAllowedImageType } from "../lib/imageUtils";
import { safeGetItem } from "../lib/safeStorage";
import { getLastEventId, rememberEvent } from "../lib/lastEvent";
import { isValidUUIDv4 } from "../utils/deviceId";
import { useToast } from "../components/Toast";
import {
  Send,
  Image as ImageIcon,
  X,
  Loader2,
  CheckCircle2,
  MessageCircle,
  User,
  ChevronRight,
  UploadCloud,
  AlertCircle,
} from "lucide-react";
import { CLAY_FIELD, DEFAULT_PRIMARY, clayButtonStyle } from "../lib/clay";
import { accentOn } from "../lib/colors";
import { useEventBackdrop } from "../lib/useEventBackdrop";

// טיוטת הברכה נשמרת ב-sessionStorage: דפדפן בטלפון טוען לפעמים מחדש את
// הלשונית אחרי צילום סלפי, ובלי זה כל מה שהאורח הקליד נמחק. sessionStorage
// ולא localStorage — הטיוטה שייכת ללשונית הזו בלבד ולא לאורח הבא במכשיר.
const draftKey = (eventId) => `blessing_draft_${eventId}`;
const readDraft = (eventId) => {
  try {
    return JSON.parse(sessionStorage.getItem(draftKey(eventId))) || {};
  } catch {
    return {};
  }
};
const writeDraft = (eventId, draft) => {
  try {
    if (draft.message || draft.guestName) {
      sessionStorage.setItem(draftKey(eventId), JSON.stringify(draft));
    } else {
      sessionStorage.removeItem(draftKey(eventId));
    }
  } catch {
    // sessionStorage חסום או מלא — הטיוטה פשוט לא תשרוד רענון.
  }
};

// /blessing בלי ?event= (רענון שאיבד את הכתובת, קישור ישן): חוזרים לאירוע
// האחרון שהאורח פתח, ואם אין כזה — לעמוד הסריקה. בעבר הדף נשאר בספינר לנצח.
const BlessingModule = () => {
  const [searchParams] = useSearchParams();
  const param = searchParams.get("event");
  if (param && isValidUUIDv4(param)) {
    // from=album: הגיעו מהגלריה הדיגיטלית (/album/:id), ולשם גם חוזרים.
    return (
      <BlessingForm
        key={param}
        eventId={param}
        fromAlbum={searchParams.get("from") === "album"}
      />
    );
  }
  const lastEventId = getLastEventId();
  return (
    <Navigate
      to={lastEventId ? `/blessing?event=${lastEventId}` : "/"}
      replace
    />
  );
};

const BlessingForm = ({ eventId, fromAlbum }) => {
  const navigate = useNavigate();
  const backPath = fromAlbum ? `/album/${eventId}` : `/event/${eventId}`;
  const { showToast } = useToast();

  const [eventData, setEventData] = useState(null);
  useEventBackdrop(eventData?.design_config?.colors?.background);
  const [loadingEvent, setLoadingEvent] = useState(true);

  const [guestName, setGuestName] = useState(
    () => readDraft(eventId).guestName || safeGetItem("guest_name") || "",
  );
  const [message, setMessage] = useState(
    () => readDraft(eventId).message || "",
  );
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [status, setStatus] = useState(null);

  const fileInputRef = useRef(null);
  const headerRef = useRef(null);
  const cardRef = useRef(null);

  useEffect(() => {
    writeDraft(eventId, { guestName, message });
  }, [eventId, guestName, message]);

  useEffect(() => {
    let isMounted = true;
    const fetchEvent = async () => {
      try {
        const { data, error } = await supabase
          .from("events")
          .select("name, design_config")
          .eq("id", eventId)
          .single();
        if (error) throw error;
        if (isMounted) setEventData(data);
        rememberEvent(eventId);
      } catch (error) {
        console.error("Error fetching event:", error);
      } finally {
        if (isMounted) setLoadingEvent(false);
      }
    };
    fetchEvent();
    return () => {
      isMounted = false;
    };
  }, [eventId]);

  // Revoke the object URL when the preview changes or the component unmounts.
  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  const handleImageChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isAllowedImageType(file)) {
      showToast("יש להעלות קובץ תמונה בלבד (JPG, PNG, WEBP)", "error");
      e.target.value = "";
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showToast("הקובץ גדול מדי (מקסימום 15MB)", "error");
      e.target.value = "";
      return;
    }
    setImageFile(file);
    setImagePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  };

  const removeImage = () => {
    setImageFile(null);
    setImagePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!guestName.trim() || !message.trim()) return;

    setIsSubmitting(true);
    setStatus(null);

    try {
      let imageUrl = null;

      if (imageFile) {
        const compressed = await compressImage(imageFile, {
          maxWidth: 1600,
          quality: 0.82,
        });
        const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}.jpg`;
        const filePath = `${eventId}/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from("blessings-uploads")
          .upload(filePath, compressed, { contentType: "image/jpeg" });

        if (uploadError) throw uploadError;

        const { data: publicUrlData } = supabase.storage
          .from("blessings-uploads")
          .getPublicUrl(filePath);

        imageUrl = publicUrlData.publicUrl;
      }

      const { error: dbError } = await supabase.from("blessings").insert([
        {
          event_id: eventId,
          guest_name: guestName.trim(),
          message: message.trim(),
          image_url: imageUrl,
        },
      ]);

      if (dbError) throw dbError;

      setStatus("success");
      setMessage("");
      writeDraft(eventId, {});
      removeImage();
    } catch (error) {
      console.error("Error submitting blessing:", error);
      setStatus("error");
    } finally {
      setIsSubmitting(false);
    }
  };

  // GSAP entry animations once event data loads
  useEffect(() => {
    if (loadingEvent || !eventData) return;
    if (headerRef.current) {
      gsap.fromTo(
        headerRef.current,
        { y: -30, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.8, ease: "power3.out" },
      );
    }
    if (cardRef.current) {
      gsap.fromTo(
        cardRef.current,
        { y: 40, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.6, delay: 0.25, ease: "back.out(1.2)" },
      );
    }
  }, [loadingEvent, eventData]);

  if (loadingEvent) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center bg-clay-gradient"
        dir="rtl"
      >
        <Loader2 className="animate-spin text-clay-muted" size={56} />
      </div>
    );
  }

  const primaryColor =
    eventData?.design_config?.colors?.primary || DEFAULT_PRIMARY;

  return (
    <div
      className="min-h-screen flex flex-col font-sans pb-16 bg-clay-gradient"
      dir="rtl"
    >
      {/* Header — clay surface */}
      <div
        ref={headerRef}
        className="pt-[calc(3.5rem+env(safe-area-inset-top))] pb-6 px-6 relative z-10 max-w-md mx-auto w-full"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-12 h-12 rounded-full flex items-center justify-center text-white shrink-0"
              style={clayButtonStyle(primaryColor)}
            >
              <MessageCircle size={24} />
            </div>
            <div>
              <h1
                className="text-3xl font-black text-slate-700 leading-tight"
                style={{ fontFamily: "'Assistant', sans-serif" }}
              >
                ספר ברכות
              </h1>
              <p className="text-clay-muted font-bold text-xs uppercase tracking-widest mt-0.5">
                כתבו ברכה לבעלי השמחה
              </p>
            </div>
          </div>
          <button
            onClick={() => navigate(backPath)}
            className="shrink-0 p-3 rounded-full text-clay-muted bg-clay-surface shadow-clay-md active:shadow-clay-pressed transition-all"
            aria-label={fromAlbum ? "חזרה לגלריה" : "חזרה לאירוע"}
          >
            <ChevronRight size={24} />
          </button>
        </div>
      </div>

      {/* Blessing form card */}
      <div className="px-5 relative z-20 w-full max-w-md mx-auto flex-1 flex flex-col gap-6">
        <div
          ref={cardRef}
          className="rounded-clay-lg p-8 text-center bg-clay-surface shadow-clay-lg"
          style={{
            animation: "bounce-in 0.7s cubic-bezier(0.34, 1.56, 0.64, 1)",
          }}
        >
          {status === "success" ? (
            <div
              className="py-8"
              style={{
                animation: "bounce-in 0.7s cubic-bezier(0.34, 1.56, 0.64, 1)",
              }}
            >
              <div className="w-24 h-24 rounded-full flex items-center justify-center mx-auto mb-6 bg-clay-surface shadow-clay-inset-deep">
                <CheckCircle2
                  size={48}
                  style={{ color: accentOn(primaryColor) }}
                />
              </div>
              <h3
                className="text-3xl font-black text-slate-700 mb-3"
                style={{ fontFamily: "'Assistant', sans-serif" }}
              >
                הברכה נשלחה! ✨
              </h3>
              <p className="text-slate-600 font-medium text-sm mb-8 px-4 leading-relaxed">
                המילים המרגשות שלך צורפו לספר הברכות של {eventData?.name || ""}.
              </p>

              <button
                onClick={() => setStatus(null)}
                className="w-full py-4 mb-3 text-slate-600 font-bold rounded-full transition-all active:scale-[0.98] bg-clay-surface shadow-clay-md active:shadow-clay-inset-deep"
              >
                כתבו ברכה נוספת
              </button>
              <button
                onClick={() => navigate(backPath)}
                className="w-full py-4 text-white font-black rounded-full transition-all active:scale-95"
                style={clayButtonStyle(primaryColor)}
              >
                {fromAlbum ? "לגלריה המלאה" : "חזרה לאירוע"}
              </button>
            </div>
          ) : (
            <>
              <div className="mb-8">
                <h2
                  className="text-2xl font-black text-slate-700"
                  style={{ fontFamily: "'Assistant', sans-serif" }}
                >
                  כתבו משהו מהלב
                </h2>
                <p className="text-clay-muted text-sm font-medium mt-2">
                  הברכה והתמונה יצורפו לאלבום הדיגיטלי של האירוע
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-5 text-right">
                <div className="relative">
                  <div className="absolute inset-y-0 right-0 pr-4 flex items-center pointer-events-none z-10">
                    <User
                      size={18}
                      style={{ color: accentOn(primaryColor), opacity: 0.7 }}
                    />
                  </div>
                  <input
                    type="text"
                    required
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    className={`${CLAY_FIELD} pr-12`}
                    placeholder="איך תרצו להופיע באלבום?"
                  />
                </div>

                <div className="relative">
                  <textarea
                    required
                    rows="5"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className={`${CLAY_FIELD} resize-none font-medium`}
                    placeholder="כתבו כאן את הברכה שלכם..."
                  />
                </div>

                <div>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageChange}
                    ref={fileInputRef}
                    className="hidden"
                  />

                  {!imagePreview ? (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full py-8 rounded-[1.6rem] flex flex-col items-center justify-center gap-3 transition-all group bg-clay-well shadow-clay-inset"
                    >
                      <div
                        className="p-4 rounded-full group-hover:scale-110 transition-transform text-white"
                        style={clayButtonStyle(primaryColor)}
                      >
                        <UploadCloud size={28} />
                      </div>
                      <div className="text-center">
                        <span className="text-sm font-bold block text-slate-700">
                          צרפו תמונת סלפי
                        </span>
                        <span className="text-xs text-clay-muted font-medium">
                          (רשות, אבל מוסיף המון! 📸)
                        </span>
                      </div>
                    </button>
                  ) : (
                    <div className="relative rounded-[1.6rem] overflow-hidden h-56 group p-2 bg-clay-surface shadow-clay-md">
                      <img
                        src={imagePreview}
                        alt="Preview"
                        className="w-full h-full object-cover rounded-[1.2rem] hover:scale-105 transition-transform duration-700"
                      />
                      {/* ההכהיה היא קישוט בלבד. כפתור ההסרה גלוי תמיד — במסך מגע
                          אין hover, ובלי זה אי אפשר היה להסיר תמונה שנבחרה. */}
                      <div className="pointer-events-none absolute inset-2 rounded-[1.2rem] bg-slate-900/30 opacity-0 group-hover:opacity-100 transition-opacity" />
                      <button
                        type="button"
                        onClick={removeImage}
                        aria-label="הסרת התמונה"
                        className="absolute top-4 left-4 w-11 h-11 flex items-center justify-center bg-clay-surface text-rose-700 rounded-full active:scale-95 transition-all shadow-[5px_5px_12px_rgba(0,0,0,0.2)]"
                      >
                        <X size={22} />
                      </button>
                    </div>
                  )}
                </div>

                {status === "error" && (
                  <div className="text-rose-700 text-sm text-center font-bold py-4 rounded-[1.2rem] flex items-center justify-center gap-2 bg-clay-surface shadow-clay-inset">
                    <AlertCircle size={18} />
                    אופס, משהו השתבש בשליחה. אנא נסו שוב.
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    isSubmitting || !guestName.trim() || !message.trim()
                  }
                  className="w-full flex items-center justify-center gap-2 py-4 mt-6 rounded-full font-black text-lg transition-all active:scale-[0.97] disabled:cursor-not-allowed"
                  style={
                    isSubmitting || !guestName.trim() || !message.trim()
                      ? {
                          color: "#a8a294",
                          backgroundColor: "#eeece5",
                          boxShadow:
                            "inset 4px 4px 9px rgba(0,0,0,0.07), inset -4px -4px 9px rgba(255,255,255,0.85)",
                        }
                      : clayButtonStyle(primaryColor)
                  }
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="animate-spin" size={24} />
                      שולח ברכה...
                    </>
                  ) : (
                    <>
                      <Send size={22} className="ml-1" />
                      שלח ברכה
                    </>
                  )}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default BlessingModule;
