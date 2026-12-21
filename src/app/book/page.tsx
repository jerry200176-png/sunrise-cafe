"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { CalendarX2 } from "lucide-react";
import Image from "next/image";
import type { Branch, Room, RentalNoteSection, MenuItem } from "@/types";
import type { DraftItemInput } from "@/lib/reservation-preorder";
import { MenuPicker } from "@/components/MenuPicker";
import { selectionProblem } from "@/lib/option-sets";
import { getDurationOptions, getDepositAmount, isWeekendDate, taipeiDateForInstant } from "@/lib/booking-utils";
import { normalizePhone } from "@/lib/phone-utils";
import { fetchWithTimeout, readJsonWithTimeout } from "@/lib/fetch-with-timeout";
import { scrollIntoViewForInteraction, scrollToTopForInteraction } from "@/lib/interaction-scroll";
import { readBookingSubmitGuards, writeBookingSubmitGuards } from "@/lib/booking-submit-guard";
import { useLocale } from "@/lib/i18n/LocaleContext";
import { CustomerShell } from "@/components/customer/CustomerShell";
import { BookingStepProgress } from "@/components/customer/BookingStepProgress";
import { StorePreview } from "@/components/customer/StorePreview";
import { EmptyState } from "@/components/customer/EmptyState";
import { PaymentModal } from "@/components/payment/PaymentModal";
import { getBranchDepositConfig } from "@/lib/constants";
import {
  taipeiDateString,
  taipeiDatePlusDays,
  taipeiDatePlusMonths,
  formatTaipeiTime,
} from "@/lib/datetime";
import {
  clearBookingDraft,
  bookingDraftFromParams,
  loadBookingDraft,
  saveBookingDraft,
  saveBookingSuccessMeta,
} from "@/lib/booking-draft";
import { formatBookingPolicyLines } from "@/lib/booking-policy";
import { resolveBranchGuestSettings } from "@/lib/branch-guest-settings";
import {
  canSelectStart,
  endIsoForDuration,
  MIN_DURATION_HOURS,
} from "@/lib/slot-grid";
import { slotPanelMode } from "@/lib/booking-slot-ui";
import { WAITLIST_OFFERED } from "@/lib/waitlist-offer";

type Step = "branch" | "room" | "date" | "slot" | "form";

const BOOKING_STEP_ORDER: Step[] = ["branch", "date", "room", "slot", "form"];

interface SlotItem {
  start: string;
  end: string;
  available: boolean;
}

interface AvailableRoom {
  roomId: string;
  roomName: string;
  roomType?: string | null;
  min_capacity?: number;
  capacity: number;
  price_weekday: number;
  price_weekend: number;
  slots: SlotItem[];
  image_url?: string | null;
}

function isSlotList(value: unknown): value is SlotItem[] {
  return Array.isArray(value) && value.every((slot) => {
    if (!slot || typeof slot !== "object" || typeof slot.start !== "string" || typeof slot.end !== "string" || typeof slot.available !== "boolean") return false;
    const start = Date.parse(slot.start);
    const end = Date.parse(slot.end);
    return Number.isFinite(start) && Number.isFinite(end) && end > start;
  });
}

export default function BookPage() {
  const { t, locale } = useLocale();
  const submittingRef = useRef(false);
  // Increment synchronously for user edits/navigation while an older submit is
  // in flight, even if the customer later changes the values back.
  const submissionRevisionRef = useRef(0);
  const [step, setStepState] = useState<Step>("branch");
  const setStep = useCallback((next: Step) => {
    if (submittingRef.current) submissionRevisionRef.current += 1;
    setStepState(next);
  }, []);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomCatalog, setRoomCatalog] = useState<Room[]>([]);
  const [branchId, setBranchId] = useState("");
  const [mealCatalog, setMealCatalog] = useState<MenuItem[]>([]);
  const [mealFeatureEnabled, setMealFeatureEnabled] = useState(false);
  const [mealItems, setMealItems] = useState<DraftItemInput[]>([]);
  const [mealNotes, setMealNotes] = useState("");
  const bookingRequestKey = useRef<{ selection: string; key: string } | null>(null);
  const [roomId, setRoomId] = useState("");
  const [previewRoomId, setPreviewRoomId] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<SlotItem[]>([]);
  /** Distinguishes slot fetch success (incl. zero slots) from failure / loading. */
  const [slotsFetchState, setSlotsFetchState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [slotsRetry, setSlotsRetry] = useState(0);
  const [roomName, setRoomName] = useState("");
  const [branchName, setBranchName] = useState("");
  const [selectedStart, setSelectedStart] = useState("");
  const [duration, setDuration] = useState(2);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [guestCount, setGuestCount] = useState<number | "">("");
  const invalidGuestCount = guestCount !== "" && (!Number.isInteger(guestCount) || guestCount < 1 || guestCount > 100);
  const [agreeToTerms, setAgreeToTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sharedRentalNotes, setSharedRentalNotes] = useState<RentalNoteSection[]>([]);
  const [sharedDepositInfo, setSharedDepositInfo] = useState<string | null>(null);
  // 分店有填就用分店的，沒填沿用全站設定
  const { rental_notes: rentalNotes, deposit_info: depositInfo } = resolveBranchGuestSettings(
    branches.find((b) => b.id === branchId),
    { rental_notes: sharedRentalNotes, deposit_info: sharedDepositInfo }
  );
  const [lineUserId, setLineUserId] = useState<string | null>(null);
  const [draftHydrated, setDraftHydrated] = useState(false);
  const [availabilityRetry, setAvailabilityRetry] = useState(0);
  const [branchRetry, setBranchRetry] = useState(0);
  const [branchLoading, setBranchLoading] = useState(true);
  const [branchLoadError, setBranchLoadError] = useState(false);
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  /** Keep every potentially submitted selection locked for this browser tab. */
  const uncertainSubmitKeysRef = useRef<Set<string>>(new Set());
  const [uncertainSubmitKeys, setUncertainSubmitKeys] = useState<Set<string>>(() => new Set());
  const [submitGuardReady, setSubmitGuardReady] = useState(false);
  const [submitGuardUnavailable, setSubmitGuardUnavailable] = useState(false);
  const currentSubmitKey = JSON.stringify([branchId, roomId, selectedStart, duration]);
  const activeSubmitKeyRef = useRef(currentSubmitKey);
  activeSubmitKeyRef.current = currentSubmitKey;
  const activeStepRef = useRef(step);
  activeStepRef.current = step;
  const mountedRef = useRef(true);
  const submitUncertain = uncertainSubmitKeys.has(currentSubmitKey);
  const hasOtherUncertainSubmit = uncertainSubmitKeys.size > 0 && !submitUncertain;
  const branchPhone = branches.find((branch) => branch.id === branchId)?.phone?.trim() ?? "";
  const telephone = branchPhone.replace(/[^+\d]/g, "");
  const contactHref = /^[+()\d\s.-]+$/.test(branchPhone) && /^\+?\d{5,15}$/.test(telephone) ? `tel:${telephone}` : null;
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const [submissionErrorScroll, setSubmissionErrorScroll] = useState(0);
  const handledSubmissionErrorScroll = useRef(0);
  const stepPanelRef = useRef<HTMLDivElement>(null);

  // ── Stripe 支付 Modal 狀態（僅當 server 報告 stripe_enabled 才開啟）──
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [pendingReservationId, setPendingReservationId] = useState("");
  const [pendingReservationCode, setPendingReservationCode] = useState("");
  const [stripeLiveEnabled, setStripeLiveEnabled] = useState(false);
  const paymentModalTriggered = useRef(false);
  const funnelEntered = useRef(false);

  // A submission error banner is conditional; scroll only after React mounts it.
  // Do not focus it: the guest may already have moved focus to another control.
  useEffect(() => {
    if (!error || submissionErrorScroll === 0 || handledSubmissionErrorScroll.current === submissionErrorScroll) return;
    handledSubmissionErrorScroll.current = submissionErrorScroll;
    const frame = requestAnimationFrame(() => scrollIntoViewForInteraction(errorBannerRef.current, { block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [error, submissionErrorScroll]);

  const focusStepPanel = useCallback(() => {
    requestAnimationFrame(() => {
      stepPanelRef.current?.focus({ preventScroll: true });
    });
  }, []);

  const scrollToField = useCallback((fieldId: string) => {
    requestAnimationFrame(() => {
      const el = document.getElementById(fieldId);
      scrollIntoViewForInteraction(el, { block: "center" });
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
        el.focus({ preventScroll: true });
      }
    });
  }, []);

  const changeStep = useCallback((next: Step) => {
    setStep(next);
    setError(null);
    setFieldErrors({});
    requestAnimationFrame(scrollToTopForInteraction);
    focusStepPanel();
  }, [focusStepPanel, setStep]);

  const clearFormErrors = useCallback(() => {
    setError(null);
    setFieldErrors({});
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    const syncGuards = () => {
      try {
        const previous = readBookingSubmitGuards(sessionStorage);
        uncertainSubmitKeysRef.current = previous;
        setUncertainSubmitKeys(new Set(previous));
      } catch {
        // Without tab-local storage we cannot reliably recover an unanswered submit.
        setSubmitGuardUnavailable(true);
      } finally {
        setSubmitGuardReady(true);
      }
    };
    // Same-tab storage writes do not emit a native storage event. An older,
    // unmounted page can still receive a definite rejection after we return.
    window.addEventListener("booking-submit-guards-changed", syncGuards);
    syncGuards();
    return () => window.removeEventListener("booking-submit-guards-changed", syncGuards);
  }, []);

  // 手機重整／返回後恢復未完成訂位草稿（6 小時內）
  useEffect(() => {
    // LINE 聊天室已選好包廂／日期／時段：存成草稿，下面照草稿還原到填資料那一步
    const fromLine = bookingDraftFromParams(new URLSearchParams(window.location.search), loadBookingDraft());
    if (fromLine) saveBookingDraft(fromLine);
    const draft = loadBookingDraft();
    if (draft) {
      if (draft.branchId) setBranchId(draft.branchId);
      if (draft.branchName) setBranchName(draft.branchName);
      if (draft.roomId) setRoomId(draft.roomId);
      if (draft.roomName) setRoomName(draft.roomName);
      if (draft.date) setDate(draft.date);
      if (draft.selectedStart) setSelectedStart(draft.selectedStart);
      if (draft.duration) setDuration(draft.duration);
      if (draft.name) setName(draft.name);
      if (draft.phone) setPhone(draft.phone);
      if (draft.email) setEmail(draft.email);
      if (draft.guestCount !== undefined) setGuestCount(draft.guestCount);
      if (draft.step && BOOKING_STEP_ORDER.includes(draft.step as Step)) {
        setStep(draft.step as Step);
      }
    }
    setDraftHydrated(true);
  }, [setStep]);

  useEffect(() => {
    setMealItems([]);
    setMealCatalog([]);
    setMealFeatureEnabled(false);
    if (!branchId) return;
    const controller = new AbortController();
    fetch(`/api/menu?branchId=${encodeURIComponent(branchId)}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("菜單載入失敗")))
      .then((data) => { setMealFeatureEnabled(Boolean(data.preorderEnabled)); setMealCatalog((data.items ?? []).filter((item: MenuItem) => item.is_available && item.preorder_eligible)); })
      .catch(() => { if (!controller.signal.aborted) { setMealCatalog([]); setMealFeatureEnabled(false); } });
    return () => controller.abort();
  }, [branchId]);

  useEffect(() => {
    if (!draftHydrated || (!branchId && step === "branch")) return;
    saveBookingDraft({
      step,
      branchId,
      branchName,
      roomId,
      roomName,
      date,
      selectedStart,
      duration,
      name,
      phone,
      email,
      guestCount,
    });
  }, [
    draftHydrated,
    step,
    branchId,
    branchName,
    roomId,
    roomName,
    date,
    selectedStart,
    duration,
    name,
    phone,
    email,
    guestCount,
  ]);

  // 這裡確保介面包含 image_url
  const [branchRoomsAvailability, setBranchRoomsAvailability] = useState<{
    rooms: AvailableRoom[];
    branchName: string;
  } | null>(null);

  // Debug: 檢查是否有拿到 image_url 等房間資料（已在開發階段使用，可視需要再打開）
  // useEffect(() => {
  //   if (branchRoomsAvailability) {
  //     console.log("Debug Rooms Data:", branchRoomsAvailability.rooms);
  //   }
  // }, [branchRoomsAvailability]);

  useEffect(() => {
    if (!draftHydrated) return;
    let current = true;
    setBranchLoading(true);
    setBranchLoadError(false);
    fetchWithTimeout("/api/branches")
      .then(async (r) => {
        if (!r.ok) throw new Error("branches unavailable");
        const data: unknown = await readJsonWithTimeout(r);
        if (!Array.isArray(data) || !data.every((item) => item && typeof item.id === "string" && typeof item.name === "string")) throw new Error("invalid branches");
        return data as Branch[];
      })
      .then((branchesData) => {
        if (!current) return;
        setBranches(branchesData);
        if (branchId && !branchesData.some((branch) => branch.id === branchId)) {
          const replacement = branchesData.length === 1 ? branchesData[0] : null;
          setBranchId(replacement?.id ?? "");
          setBranchName(replacement?.name ?? "");
          setRoomId("");
          setRoomName("");
          setSelectedStart("");
          setPreviewRoomId(null);
          changeStep(replacement ? "date" : "branch");
          setError(t("book.branch.noLongerAvailable"));
        } else if (branchesData.length === 1 && !branchId) {
          setBranchId(branchesData[0].id);
          if (step === "branch") changeStep("date");
        }
      })
      .catch(() => { if (current) { setBranches([]); setBranchLoadError(true); } })
      .finally(() => { if (current) setBranchLoading(false); });
    fetchWithTimeout("/api/settings")
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d?.rental_notes)) setSharedRentalNotes(d.rental_notes);
        if (d?.deposit_info) setSharedDepositInfo(d.deposit_info);
      })
      .catch(() => { });
    return () => { current = false; };
    // step is read only for the initial one-branch transition.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId, changeStep, branchRetry, draftHydrated]);

  useEffect(() => {
    if (funnelEntered.current) return;
    funnelEntered.current = true;
    fetchWithTimeout("/api/booking-funnel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "booking_flow_entered" }),
    }).catch(() => {});
    fetchWithTimeout("/api/payment/status")
      .then((r) => r.json())
      .then((d: { stripe_enabled?: boolean }) => {
        setStripeLiveEnabled(Boolean(d?.stripe_enabled));
      })
      .catch(() => setStripeLiveEnabled(false));
  }, []);

  useEffect(() => { setRooms([]); }, [branchId]);

  useEffect(() => {
    if (!branchId) {
      setRoomCatalog([]);
      setCatalogLoading(false);
      return;
    }
    setRoomCatalog([]);
    setCatalogLoading(true);
    let current = true;
    fetchWithTimeout(`/api/rooms?branchId=${encodeURIComponent(branchId)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error("rooms unavailable");
        const data: unknown = await readJsonWithTimeout(r);
        if (!Array.isArray(data) || !data.every((item) => item && typeof item === "object" && typeof item.id === "string" && typeof item.branch_id === "string")) throw new Error("invalid room catalog");
        return data as Room[];
      })
      .then((d) => { if (current) setRoomCatalog(d); })
      .catch(() => { if (current) setRoomCatalog([]); })
      .finally(() => { if (current) setCatalogLoading(false); });
    return () => { current = false; };
  }, [branchId, catalogRetry]);

  useEffect(() => {
    if (step !== "room" || !branchId || !date) return;
    let current = true;
    setLoading(true);
    setError(null);
    setBranchRoomsAvailability(null);
    fetchWithTimeout(
      `/api/availability?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`,
      { cache: "no-store" }
    )
      .then(async (r) => { if (!r.ok) throw new Error(t("book.error.loadAvailabilityFailed")); return readJsonWithTimeout<{ closed?: boolean; error?: string; rooms?: AvailableRoom[]; branchName?: string }>(r); })
      .then((d) => {
        if (!current) return;
        if (d.closed) {
          setError(t("book.error.closedDay"));
          setStep("date");
          return;
        }
        if (d.error) throw new Error(d.error);
        if (!Array.isArray(d.rooms) || !d.rooms.every((room) => typeof room?.roomId === "string" && typeof room.roomName === "string" && isSlotList(room.slots))) throw new Error(t("book.error.loadAvailabilityFailed"));
        setBranchRoomsAvailability({
          rooms: d.rooms ?? [],
          branchName: d.branchName ?? "",
        });
        {
          setRooms(
            d.rooms.map(
              (r: {
                roomId: string;
                roomName: string;
                roomType?: string | null;
                min_capacity?: number;
                capacity: number;
                price_weekday: number;
                price_weekend: number;
              }) => ({
                id: r.roomId,
                name: r.roomName,
                min_capacity: r.min_capacity,
                capacity: r.capacity,
                price_weekday: r.price_weekday,
                price_weekend: r.price_weekend,
                branch_id: branchId,
                type: r.roomType ?? null,
              })
            )
          );
        }
      })
      .catch((e) => {
        if (!current) return;
        setError(e instanceof Error ? e.message : t("book.error.loadAvailabilityFailed"));
        setBranchRoomsAvailability(null);
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, branchId, date, availabilityRetry]);

  useEffect(() => {
    if (step !== "slot" || !branchId || !roomId || !date) return;
    let current = true;
    setLoading(true);
    setError(null);
    setSlots([]);
    setSelectedStart("");
    setSlotsFetchState("loading");
    fetchWithTimeout(
      `/api/availability?branchId=${encodeURIComponent(branchId)}&roomId=${encodeURIComponent(roomId)}&date=${encodeURIComponent(date)}`,
      { cache: "no-store" }
    )
      .then(async (r) => { if (!r.ok) throw new Error(t("book.error.loadSlotsFailed")); return readJsonWithTimeout<{ error?: string; slots?: SlotItem[]; roomName?: string; branchName?: string }>(r); })
      .then((d) => {
        if (!current) return;
        if (d.error) throw new Error(d.error);
        if (!isSlotList(d.slots)) throw new Error(t("book.error.loadSlotsFailed"));
        setSlots(d.slots ?? []);
        setSelectedStart("");
        setRoomName(d.roomName ?? "");
        setBranchName(d.branchName ?? "");
        setSlotsFetchState("ready");
      })
      .catch((e) => {
        if (!current) return;
        setError(e instanceof Error ? e.message : t("book.error.loadSlotsFailed"));
        setSlots([]);
        setSlotsFetchState("error");
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, branchId, roomId, date, slotsRetry]);

  // LINE OAuth 回調：從 URL param 取得 user_id，並從短期草稿還原表單
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const uid = params.get("line_user_id");
    if (!uid) return;
    setLineUserId(uid);
    const saved = loadBookingDraft();
    if (saved) {
      if (saved.branchId) setBranchId(saved.branchId);
      if (saved.roomId) setRoomId(saved.roomId);
      if (saved.date) setDate(saved.date);
      if (saved.selectedStart) setSelectedStart(saved.selectedStart);
      if (saved.duration) setDuration(saved.duration);
      if (saved.name) setName(saved.name);
      if (saved.phone) setPhone(saved.phone);
      if (saved.email !== undefined) setEmail(saved.email);
      if (saved.guestCount !== undefined) setGuestCount(saved.guestCount);
      if (saved.step && BOOKING_STEP_ORDER.includes(saved.step as Step)) setStep(saved.step as Step);
    }
    window.history.replaceState({}, "", "/book");
  }, [setStep]);

  useEffect(() => {
    if (step === "form") {
      requestAnimationFrame(() => document.getElementById("booking-name")?.focus());
    } else if (step === "date") {
      requestAnimationFrame(() => document.getElementById("booking-date")?.focus());
    }
  }, [step]);

  const canSelectDuration = (slotStart: string): boolean =>
    canSelectStart(slots, slotStart, duration);

  // Overnight availability may include slots after midnight on the next Taipei day.
  const pricingDate = selectedStart ? taipeiDateForInstant(selectedStart) : date;
  const getTotalPrice = (): number | null => {
    if (branchLoading || branchLoadError || !branches.some((branch) => branch.id === branchId)) return null;
    const room = rooms.find((r) => r.id === roomId && r.branch_id === branchId) ?? roomCatalog.find((r) => r.id === roomId && r.branch_id === branchId);
    if (!room || !pricingDate) return null;
    const capacity = Number(room.capacity);
    const minimum = room.min_capacity == null ? null : Number(room.min_capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || (minimum !== null && (!Number.isInteger(minimum) || minimum < 1 || minimum > capacity))) return null;
    const pricePerHour = isWeekendDate(pricingDate)
      ? room.price_weekend
      : room.price_weekday;
    if (pricePerHour == null || String(pricePerHour).trim() === "" || !Number.isFinite(Number(pricePerHour)) || Number(pricePerHour) < 0) return null;
    return Math.round(Number(pricePerHour) * duration);
  };

  const buildWaitlistHref = (room: string, startTime?: string, endTime?: string) => {
    const params = new URLSearchParams({
      branchId,
      roomId: room,
      date,
    });
    if (startTime) {
      params.set("start", formatTaipeiTime(startTime, { hour12: false }));
    }
    if (endTime) {
      params.set("end", formatTaipeiTime(endTime, { hour12: false }));
    }
    return `/book/waitlist?${params.toString()}`;
  };

  // UX Helper: 計算選擇摘要
  const getSelectedSummary = () => {
    if (!selectedStart || !pricingDate) return null;
    const start = new Date(selectedStart);
    const end = new Date(start.getTime() + duration * 60 * 60 * 1000);

    // 簡單格式化（時段強制 Asia/Taipei，避免裝置在 UTC/海外時顯示偏移）
    const dateLabel = new Date(`${pricingDate}T12:00:00+08:00`).toLocaleDateString("zh-TW", {
      month: "numeric",
      day: "numeric",
      weekday: "short",
      timeZone: "Asia/Taipei",
    });
    const startLabel = formatTaipeiTime(start.toISOString(), { hour12: false });
    const endLabel = formatTaipeiTime(end.toISOString(), { hour12: false });

    return { dateLabel, startLabel, endLabel };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // React state updates are asynchronous; the ref also protects Enter and rapid re-entry.
    if (submittingRef.current) return;
    if (!submitGuardReady || submitGuardUnavailable) {
      setError(t("book.error.submitGuardUnavailable"));
      return;
    }
    if (uncertainSubmitKeysRef.current.has(currentSubmitKey)) {
      setError(t("book.error.submitUncertain"));
      return;
    }
    if (!selectedStart) return;
    const mealProblem = selectionProblem(mealCatalog, mealItems);
    if (mealProblem) { setError(mealProblem); return; }

    const nextFieldErrors: Record<string, string> = {};
    if (!name.trim()) {
      nextFieldErrors["booking-name"] = t("book.error.nameRequired");
    }
    if (!phone.trim()) {
      nextFieldErrors["booking-phone"] = t("book.error.phoneRequired");
    } else if (!/^09\d{8}$/.test(normalizePhone(phone))) {
      nextFieldErrors["booking-phone"] = t("book.error.phoneInvalid");
    }
    if (rentalNotes.length > 0 && !agreeToTerms) {
      nextFieldErrors["booking-agree-terms"] = t("book.error.agreeRequired");
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setError(t("book.error.formInvalid"));
      scrollToField(Object.keys(nextFieldErrors)[0]);
      return;
    }

    const start = new Date(selectedStart);
    const end = new Date(start.getTime() + duration * 60 * 60 * 1000);
    clearFormErrors();

    if (getTotalPrice() === null) {
      setError(t("book.room.priceUnavailable"));
      return;
    }

    // Validate guest count against room capacity
    if (guestCount !== "") {
      const gC = Number(guestCount);
      if (!Number.isInteger(gC) || gC < 1 || gC > 100) {
        setFieldErrors({ "booking-guest-count": t("book.room.partyInvalid") });
        setError(t("book.room.partyInvalid"));
        scrollToField("booking-guest-count");
        return;
      }
      const rm = rooms.find((r) => r.id === roomId && r.branch_id === branchId) ?? roomCatalog.find((r) => r.id === roomId && r.branch_id === branchId);
      if (rm) {
        if (rm.min_capacity && gC < rm.min_capacity) {
          setFieldErrors({ "booking-guest-count": t("book.error.minCapacity", { min: rm.min_capacity }) });
          setError(t("book.error.minCapacity", { min: rm.min_capacity }));
          scrollToField("booking-guest-count");
          return;
        }
        if (gC > rm.capacity) {
          setFieldErrors({ "booking-guest-count": t("book.error.maxCapacity", { max: rm.capacity }) });
          setError(t("book.error.maxCapacity", { max: rm.capacity }));
          scrollToField("booking-guest-count");
          return;
        }
      }
    }

    // Prepare the request before recording it: a local serialization/UUID error
    // cannot have created a booking and should not create an unknown-result lock.
    let requestBody: string;
    try {
      if (bookingRequestKey.current?.selection !== currentSubmitKey) {
        bookingRequestKey.current = { selection: currentSubmitKey, key: crypto.randomUUID() };
      }
      requestBody = JSON.stringify({
        room_id: roomId,
        customer_name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || null,
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        total_price: getTotalPrice(),
        guest_count: guestCount === "" ? null : Number(guestCount),
        notes: null,
        line_user_id: lineUserId || null,
        meal_items: mealItems,
        meal_notes: mealNotes.trim() || null,
        booking_request_key: bookingRequestKey.current.key,
      });
    } catch {
      setError(t("book.error.bookingFailed"));
      return;
    }

    // Record before dispatch so a refresh, LINE redirect or navigation during
    // the in-flight request does not silently erase the tab-local guard.
    let pending: Set<string>;
    try {
      // Another mounted/unmounted instance in this tab may have settled while
      // this one was open. Read the current guard before every change.
      pending = readBookingSubmitGuards(sessionStorage);
      if (pending.has(currentSubmitKey)) {
        uncertainSubmitKeysRef.current = pending;
        setUncertainSubmitKeys(new Set(pending));
        setError(t("book.error.submitUncertain"));
        return;
      }
      pending.add(currentSubmitKey);
      writeBookingSubmitGuards(sessionStorage, pending);
    } catch {
      setSubmitGuardUnavailable(true);
      setError(t("book.error.submitGuardUnavailable"));
      return;
    }
    uncertainSubmitKeysRef.current = pending;
    setUncertainSubmitKeys(new Set(pending));
    submittingRef.current = true;
    const submissionRevision = submissionRevisionRef.current;
    setSubmitting(true);
    let completed = false;
    const isActiveSubmission = () => mountedRef.current && activeStepRef.current === "form" &&
      activeSubmitKeyRef.current === currentSubmitKey && submissionRevisionRef.current === submissionRevision;
    const clearRejectedGuard = () => {
      try {
        // Preserve selections added by a newer page instance while this request
        // was still in flight; stale snapshots must not unlock those requests.
        const next = readBookingSubmitGuards(sessionStorage);
        next.delete(currentSubmitKey);
        writeBookingSubmitGuards(sessionStorage, next);
        window.dispatchEvent(new Event("booking-submit-guards-changed"));
        uncertainSubmitKeysRef.current = next;
        setUncertainSubmitKeys(new Set(next));
      } catch {
        // Keep the prior guard in memory/storage; do not silently unlock.
        setSubmitGuardUnavailable(true);
      }
    };
    const markUncertain = () => {
      if (isActiveSubmission()) {
        setError(t("book.error.submitUncertain"));
        setSubmissionErrorScroll((value) => value + 1);
      }
    };
    try {
      const res = await fetchWithTimeout("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: requestBody,
      }, 20000);
      const data = await readJsonWithTimeout<unknown>(res);
      if (res.status === 409) {
        clearRejectedGuard();
        if (isActiveSubmission()) {
          setError((data as { error?: string })?.error ?? t("book.error.slotTaken"));
          setSubmissionErrorScroll((value) => value + 1);
        }
        return;
      }
      // An upstream/server failure can occur after the reservation was written.
      if (res.status === 408 || res.status >= 500) {
        markUncertain();
        return;
      }
      if (!res.ok) {
        clearRejectedGuard();
        if (isActiveSubmission()) {
          setError((data as { error?: string })?.error ?? t("book.error.bookingFailed"));
          setSubmissionErrorScroll((value) => value + 1);
        }
        return;
      }
      const rawCode = (data as { booking_code?: unknown; id?: string; lookup_token?: string })?.booking_code;
      const code = typeof rawCode === "string" && rawCode.trim() ? rawCode : null;
      const reservationId = (data as { id?: string })?.id;
      const lookupToken = (data as { lookup_token?: string })?.lookup_token;

      if (code) {
        // A late success for an abandoned selection must not overwrite a newer
        // draft or navigate the customer away; the tab guard directs them to query.
        if (!isActiveSubmission()) return;
        sessionStorage.setItem("booking_success_phone", phone.trim());
        clearBookingDraft();
        const endIso =
          selectedStart && duration
            ? new Date(new Date(selectedStart).getTime() + duration * 3600_000).toISOString()
            : undefined;
        const totalPrice = getTotalPrice();
        const currentBranch = branches.find((b) => b.id === branchId);
        saveBookingSuccessMeta({
          code,
          reservationId,
          lookupToken,
          createdAt: new Date().toISOString(),
          startTime: selectedStart,
          endTime: endIso,
          totalPrice,
          depositAmount: totalPrice != null ? getDepositAmount(totalPrice) : null,
          roomName,
          branchName: currentBranch?.display_name || currentBranch?.name || branchName,
          branchAddress: currentBranch?.address ?? null,
          branchPhone: currentBranch?.phone ?? null,
          paymentInfo: currentBranch?.payment_info || depositInfo || null,
          linePayUrl: currentBranch?.line_pay_url ?? null,
          customerName: name.trim(),
        });

        // 判斷是否需要 Stripe 線上付款（假日 + 分店啟用 stripeEnabled + 訂金 > 0）
        const depositConfig = getBranchDepositConfig(branchId);
        const depositAmount = totalPrice != null ? getDepositAmount(totalPrice) : 0;

        if (
          depositConfig.stripeEnabled &&
          stripeLiveEnabled &&
          depositConfig.isDepositRequired &&
          depositAmount > 0 &&
          reservationId &&
          !paymentModalTriggered.current
        ) {
          completed = true;
          paymentModalTriggered.current = true;
          setPendingReservationId(reservationId);
          setPendingReservationCode(code);
          setPaymentModalOpen(true);
          return;
        }

        const weekendFlag = isWeekendDate(pricingDate ?? "") ? "1" : "0";
        const tokenParam = lookupToken ? `&token=${encodeURIComponent(lookupToken)}` : "";
        window.location.href = `/book/success?code=${encodeURIComponent(code)}&weekend=${weekendFlag}${lineUserId ? "&line_bound=1" : ""}${tokenParam}`;
        completed = true;
      } else {
        // The server may have inserted the reservation despite an incomplete response.
        markUncertain();
      }
    } catch {
      // Timeout, dropped connection or unreadable body: the request may still have been saved.
      markUncertain();
    } finally {
      if (!completed) {
        submittingRef.current = false;
        setSubmitting(false);
      }
    }
  };

  const handleLineLogin = () => {
    saveBookingDraft({ step, branchId, branchName, roomId, roomName, date, selectedStart, duration, name, phone, email, guestCount });
    const qs = new URLSearchParams({
      response_type: "code",
      client_id: "2009884734",
      redirect_uri: `${window.location.origin}/api/auth/line/callback`,
      scope: "profile",
      state: "prebooking",
    });
    window.location.href = `https://access.line.me/oauth2/v2.1/authorize?${qs}`;
  };

  // ── Stripe 付款 Modal callbacks ──
  const handlePaymentComplete = useCallback((_paymentIntentId: string) => {
    // 延遲一小段讓使用者看到成功畫面後再跳轉
    setTimeout(() => {
      const weekendFlag = isWeekendDate(pricingDate ?? "") ? "1" : "0";
      window.location.href = `/book/success?code=${encodeURIComponent(pendingReservationCode)}&weekend=${weekendFlag}&paid=1${lineUserId ? "&line_bound=1" : ""}`;
    }, 1500);
  }, [pricingDate, pendingReservationCode, lineUserId]);

  const handlePaymentClose = useCallback(() => {
    setPaymentModalOpen(false);
    // 使用者選擇稍後再付 → 直接跳到成功頁
    const weekendFlag = isWeekendDate(pricingDate ?? "") ? "1" : "0";
    window.location.href = `/book/success?code=${encodeURIComponent(pendingReservationCode)}&weekend=${weekendFlag}${lineUserId ? "&line_bound=1" : ""}`;
  }, [pricingDate, pendingReservationCode, lineUserId]);

  const depositAmount = (() => {
    const totalPrice = getTotalPrice();
    return totalPrice != null ? getDepositAmount(totalPrice) : 0;
  })();

  const formatSlotTime = (iso: string) => formatTaipeiTime(iso, { hour12: false });

  const formatSlotRange = (startIso: string) => {
    const endIso = endIsoForDuration(startIso, duration);
    return `${formatSlotTime(startIso)}–${formatSlotTime(endIso)}`;
  };

  const goToStep = (target: Step) => {
    const targetIdx = BOOKING_STEP_ORDER.indexOf(target);
    const currentIdx = BOOKING_STEP_ORDER.indexOf(step);
    if (targetIdx >= currentIdx) return;
    if (targetIdx < BOOKING_STEP_ORDER.indexOf("slot")) {
      setSelectedStart("");
      setSlots([]);
      setSlotsFetchState("idle");
    }
    if (targetIdx < BOOKING_STEP_ORDER.indexOf("room")) {
      setRoomId("");
      setRoomName("");
      setSlots([]);
      setSlotsFetchState("idle");
      setBranchRoomsAvailability(null);
    }
    if (targetIdx < BOOKING_STEP_ORDER.indexOf("date")) {
      setDate("");
      setBranchId("");
    }
    setStep(target);
    setError(null);
    setFieldErrors({});
    requestAnimationFrame(scrollToTopForInteraction);
    focusStepPanel();
  };

  const today = taipeiDateString();
  const maxDate = taipeiDatePlusMonths(1);
  const quickDates = Array.from({ length: 7 }, (_, offset) => {
    const value = taipeiDatePlusDays(offset);
    if (value > maxDate) return null;
    const [, m, d] = value.split("-");
    const weekday = new Intl.DateTimeFormat(
      locale === "en" ? "en-US" : locale === "ja" ? "ja-JP" : "zh-TW",
      { weekday: "short", timeZone: "Asia/Taipei" }
    ).format(new Date(`${value}T12:00:00+08:00`));
    const tag =
      offset === 0
        ? locale === "en" ? "Today" : locale === "ja" ? "今日" : "今天"
        : offset === 1
          ? locale === "en" ? "Tomorrow" : locale === "ja" ? "明日" : "明天"
          : `${Number(m)}/${Number(d)}`;
    return { value, tag, sub: offset <= 1 ? `${Number(m)}/${Number(d)} ${weekday}` : weekday };
  }).filter((item): item is { value: string; tag: string; sub: string } => Boolean(item));
  const summary = getSelectedSummary(); // 取得當前選擇摘要

  return (
    <>
    <CustomerShell title={t("book.headerTitle")}>
      <BookingStepProgress
        current={step}
        hideBranch={branches.length === 1}
        onSelectCompletedStep={goToStep}
      />

      <div
        ref={stepPanelRef}
        tabIndex={-1}
        role="region"
        aria-label={`${t("book.headerTitle")} — ${t(`book.steps.${step}` as "book.steps.branch")}`}
        className={`outline-none ${step === "form" || step === "slot" ? "pb-sticky-form" : ""}`}
      >
        {(error || (step === "form" && (submitGuardUnavailable || (submitUncertain && !submitting)))) && (
          <div
            ref={errorBannerRef}
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {step === "form" && submitGuardUnavailable ? t("book.error.submitGuardUnavailable") : submitUncertain && step === "form" && !submitting ? t("book.error.submitUncertain") : error}
            {(submitGuardUnavailable || (submitUncertain && !submitting)) && step === "form" && (
              <>
              <Link href="/book/query" className="mt-2 block font-medium text-red-900 underline underline-offset-2">
                {t("book.error.goToQuery")}
              </Link>
              {contactHref && <a href={contactHref} className="mt-2 block font-medium text-red-900 underline underline-offset-2">{t("book.error.callStore", { phone: branchPhone })}</a>}
              </>
            )}
          </div>
        )}
        {hasOtherUncertainSubmit && !submitGuardUnavailable && step === "form" && (
          <div role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {t("book.error.otherSubmitUncertain")}
            <Link href="/book/query" className="mt-2 block font-medium underline underline-offset-2">{t("book.error.goToQuery")}</Link>
          </div>
        )}

        {step === "branch" && (
          <>
            <h2 id="booking-step-branch-heading" className="mb-3 text-sm font-medium text-gray-700">{t("book.branch.title")}</h2>
            <ul className="space-y-2">
              {branches.map((b) => (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setBranchId(b.id);
                      changeStep("date");
                    }}
                    className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-left shadow-sm hover:border-amber-400 hover:bg-amber-50/50"
                  >
                    <span className="font-medium text-gray-900">{b.name}</span>
                    {b.address && (
                      <p className="mt-0.5 text-sm text-gray-500">{b.address}</p>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            {branchLoading && <p role="status" className="text-sm text-gray-500">{t("common.loading")}</p>}
            {branchLoadError && <div role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">
              {t("book.branch.loadError")} <button type="button" className="ml-2 min-h-11 underline" onClick={() => setBranchRetry((n) => n + 1)}>{t("common.retry")}</button>
            </div>}
            {branches.length === 0 && !branchLoading && !branchLoadError && (
              <p className="text-sm text-gray-500">{t("book.branch.empty")}</p>
            )}
          </>
        )}

        {step === "date" && (
          <>
            {branches.length > 1 && (
              <button
                type="button"
                onClick={() => setStep("branch")}
                className="mb-3 inline-flex min-h-11 items-center text-sm text-caramel-deep hover:text-caramel-deeper"
              >
                {t("book.date.reselectBranch")}
              </button>
            )}
            <label id="booking-step-date-heading" htmlFor="booking-date" className="mb-3 block text-sm font-medium text-ink">{t("book.date.title")}</label>
            <div
              className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-4"
              role="group"
              aria-label={locale === "en" ? "Quick date picks" : locale === "ja" ? "日付クイック選択" : "快速選日"}
            >
              {quickDates.map((opt) => {
                const selected = date === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setDate(opt.value)}
                    className={`flex min-h-14 flex-col items-center justify-center rounded-2xl border px-2 py-2 text-center transition-[background-color,border-color,color] duration-200 ${
                      selected
                        ? "border-caramel-deep bg-caramel-deep text-white shadow-sm"
                        : "border-ink/10 bg-white text-ink hover:border-caramel/60 hover:bg-paper-deep"
                    }`}
                  >
                    <span className="text-sm font-medium">{opt.tag}</span>
                    <span className={`text-xs ${selected ? "text-white/90" : "text-ink-soft"}`}>{opt.sub}</span>
                  </button>
                );
              })}
            </div>
            <input
              id="booking-date"
              type="date"
              min={today}
              max={maxDate}
              value={date}
              onChange={(e) => {
                const next = e.target.value;
                setDate(next);
              }}
              className="min-h-11 w-full rounded-xl border border-ink/15 bg-white px-4 py-3 text-base text-ink focus:border-caramel-deep focus:outline-none focus:ring-2 focus:ring-caramel/30"
            />
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                disabled={!date}
                onClick={() => changeStep("room")}
                className="min-h-11 rounded-full bg-caramel-deep px-6 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-caramel-deeper disabled:opacity-50"
              >
                {t("book.date.next")}
              </button>
            </div>
          </>
        )}

        {step === "room" && (
          <>
            <button
              type="button"
              onClick={() => setStep("date")}
              className="mb-3 text-sm text-amber-700"
            >
              {t("book.room.reselectDate")}
            </button>
            <h2 id="booking-step-room-heading" className="mb-2 text-sm font-medium text-gray-700">{t("book.room.title")}</h2>
            <p className="mb-3 text-xs text-gray-500">
              {t("book.room.subtitle", { date })}
            </p>
            <div className="mb-4 rounded-xl border border-gray-200 bg-white p-3">
              <label htmlFor="booking-room-guest-count" className="block text-sm font-medium text-gray-800">{t("book.room.partySize")}</label>
              <p id="booking-room-guest-hint" className="mt-1 text-xs text-gray-600">{t("book.room.partySizeHint")}</p>
              <input id="booking-room-guest-count" type="number" inputMode="numeric" min="1" max="100" value={guestCount}
                aria-describedby="booking-room-guest-hint" aria-invalid={invalidGuestCount} onChange={(event) => setGuestCount(event.target.value === "" ? "" : Number(event.target.value))}
                className="mt-2 w-28 rounded-lg border border-gray-300 px-3 py-2 text-base" />
              {invalidGuestCount && <p role="alert" className="mt-1 text-sm text-rose-700">{t("book.room.partyInvalid")}</p>}
            </div>
            {loading ? (
              <ul className="space-y-3" aria-busy="true" aria-live="polite">
                {[1, 2, 3].map((n) => (
                  <li key={n} className="animate-pulse rounded-xl border border-gray-200 bg-white p-4">
                    <div className="aspect-video w-full rounded-lg bg-gray-200" />
                    <div className="mt-3 h-4 w-2/3 rounded bg-gray-200" />
                    <div className="mt-2 h-3 w-full rounded bg-gray-100" />
                  </li>
                ))}
              </ul>
            ) : branchRoomsAvailability ? (
              <>
              <StorePreview branch={branchRoomsAvailability.branchName}
                rooms={branchRoomsAvailability.rooms.map((room) => ({ roomId: room.roomId, roomName: room.roomName, available: room.slots.some((slot) => canSelectStart(room.slots, slot.start, MIN_DURATION_HOURS)),
                  partial: room.slots.some((slot) => slot.available),
                  partyStatus: invalidGuestCount ? "invalid" : guestCount !== "" && (guestCount > room.capacity || Boolean(room.min_capacity && guestCount < room.min_capacity)) ? "mismatch" : null }))}
                selectedId={previewRoomId}
                onSelect={(id) => {
                  setPreviewRoomId(id);
                  requestAnimationFrame(() => {
                    const card = document.getElementById(`booking-room-card-${id}`);
                    scrollIntoViewForInteraction(card, { block: "center" });
                    card?.focus({ preventScroll: true });
                  });
                }} />
              <ul className="space-y-3">
                {branchRoomsAvailability.rooms.length === 0 && <li className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-600">{t("book.room.empty")}</li>}
                {branchRoomsAvailability.rooms.map((r) => {
                  const freeCount = r.slots.filter((s) => s.available).length;
                  const bookable = r.slots.some((slot) => canSelectStart(r.slots, slot.start, MIN_DURATION_HOURS));
                  const ranges: string[] = [];
                  const imageUrl =
                    r.image_url ??
                    roomCatalog.find((rm) => rm.id === r.roomId)?.image_url ??
                    null;
                  const partyMismatch = guestCount !== "" && !invalidGuestCount &&
                    (guestCount > r.capacity || Boolean(r.min_capacity && guestCount < r.min_capacity));
                  const capacityRange = r.min_capacity && r.min_capacity < r.capacity ? `${r.min_capacity}–${r.capacity}` : `${r.capacity}`;
                  let i = 0;
                  while (i < r.slots.length) {
                    if (r.slots[i].available) {
                      const start = formatSlotTime(r.slots[i].start);
                      let j = i;
                      while (j + 1 < r.slots.length && r.slots[j + 1].available) j++;
                      const end = formatSlotTime(r.slots[j].end);
                      ranges.push(`${start}–${end}`);
                      i = j + 1;
                    } else i++;
                  }
                  return (
                    <li key={r.roomId} id={`booking-room-card-${r.roomId}`} tabIndex={-1} aria-label={r.roomName}
                      className={previewRoomId === r.roomId ? "rounded-xl outline outline-2 outline-amber-500" : ""}>
                      {bookable ? (
                        <button
                          type="button"
                          disabled={partyMismatch || invalidGuestCount}
                          onClick={() => {
                            setRoomId(r.roomId);
                            setRoomName(r.roomName);
                            setBranchName(branchRoomsAvailability.branchName);
                            changeStep("slot");
                          }}
                          className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-left shadow-sm hover:border-amber-400 hover:bg-amber-50/50 disabled:cursor-not-allowed disabled:opacity-70"
                        >
                          <div className="mb-2 overflow-hidden rounded-lg">
                            <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-gray-100 flex items-center justify-center text-xs text-gray-500">
                              {imageUrl ? (
                                <Image
                                  src={imageUrl}
                                  alt={r.roomName}
                                  fill
                                  sizes="(max-width: 640px) 100vw, 512px"
                                  className="object-cover"
                                  onError={(e) => {
                                    e.currentTarget.style.display = "none";
                                  }}
                                />
                              ) : (
                                <span>{t("book.room.noImage")}</span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-gray-900">{r.roomName}</span>
                            {r.roomType && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                                {r.roomType}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-sm text-gray-500">
                            {r.min_capacity && r.min_capacity < r.capacity ? `${r.min_capacity}-${r.capacity}` : r.capacity} {t("book.room.people")} · {t("book.room.weekday")} ${r.price_weekday}{t("book.room.perHour")} · {t("book.room.weekend")} ${r.price_weekend}{t("book.room.perHour")}
                          </p>
                          <p className="mt-1.5 text-xs text-gray-600">
                            {t("book.room.availableRanges", { ranges: `${ranges.slice(0, 3).join("、")}${ranges.length > 3 ? " …" : ""}` })}
                          </p>
                          {partyMismatch && <p className="mt-2 text-sm text-rose-700">{t("book.room.partyMismatch", { range: capacityRange })}</p>}
                          <div className="mt-2 flex flex-wrap gap-0.5">
                            {r.slots.slice(0, 12).map((s) => (
                              <span
                                key={s.start}
                                className={`inline-block h-2 w-4 rounded-sm ${s.available ? "bg-green-300" : "bg-rose-200"}`}
                                title={formatSlotTime(s.start)}
                              />
                            ))}
                          </div>
                        </button>
                      ) : (
                        <div className="w-full rounded-xl border border-rose-100 bg-white px-4 py-3 text-left shadow-sm">
                          <div className="relative mb-2 aspect-video w-full overflow-hidden rounded-lg bg-gray-100 flex items-center justify-center text-xs text-gray-500">
                            {imageUrl ? <Image src={imageUrl} alt={r.roomName} fill sizes="(max-width: 640px) 100vw, 512px" className="object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : <span>{t("book.room.noImage")}</span>}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-gray-900">{r.roomName}</span>
                            {r.roomType && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                                {r.roomType}
                              </span>
                            )}
                          </div>
                          <p className="mt-1.5 text-sm text-rose-600">{t(freeCount > 0 ? "book.room.noMinimum" : "book.room.full")}</p>
                          {WAITLIST_OFFERED && <p className="mt-1 text-xs text-gray-500">{t("book.waitlistHint")}</p>}
                          {partyMismatch && <p className="mt-2 text-sm text-rose-700">{t("book.room.partyMismatch", { range: capacityRange })}</p>}
                          {WAITLIST_OFFERED && !partyMismatch && !invalidGuestCount && (
                          <Link
                            href={buildWaitlistHref(r.roomId)}
                            className="mt-3 flex w-full items-center justify-center rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-amber-700"
                          >
                            {t("book.waitlistCta")}
                          </Link>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-gray-500">{t("book.room.loadError")}</p>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAvailabilityRetry((n) => n + 1);
                  }}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100"
                >
                  {t("common.retry")}
                </button>
              </div>
            )}
          </>
        )}

        {step === "slot" && (
          <>
            <button
              type="button"
              onClick={() => setStep("room")}
              className="mb-3 text-sm text-amber-700"
            >
              {t("book.slot.reselectRoom")}
            </button>
            <h2 id="booking-step-slot-heading" className="mb-2 text-sm font-medium text-gray-700">{t("book.slot.title")}</h2>
            <p className="mb-3 text-xs text-gray-500">
              {branchName} · {roomName} · {date}
            </p>
            {(() => {
              const panel = slotPanelMode(
                loading || slotsFetchState === "loading" ? "loading" : slotsFetchState,
                slots.length
              );
              if (panel === "loading") {
                return (
              <div className="space-y-4" aria-busy="true" aria-live="polite">
                <div className="h-4 w-1/2 animate-pulse rounded bg-gray-200" />
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div key={i} className="h-10 animate-pulse rounded-lg bg-gray-200" />
                  ))}
                </div>
              </div>
                );
              }
              if (panel === "error") {
                return (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSlotsRetry((n) => n + 1);
                  }}
                  className="rounded-lg border border-caramel/40 bg-white px-4 py-2 text-sm font-medium text-caramel-deep hover:bg-paper-deep"
                >
                  {t("common.retry")}
                </button>
              </div>
                );
              }
              if (panel === "empty") {
                return (
              <EmptyState
                icon={CalendarX2}
                title={t("book.slot.empty")}
                announceStatus
                action={WAITLIST_OFFERED ? (
                  <Link
                    href={buildWaitlistHref(roomId)}
                    className="inline-flex items-center justify-center rounded-lg bg-caramel px-4 py-2 text-sm font-medium text-white hover:bg-caramel-deep"
                  >
                    {t("book.slot.waitlistCtaAlt")}
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => setStep("room")}
                    className="inline-flex items-center justify-center rounded-lg bg-caramel px-4 py-2 text-sm font-medium text-white hover:bg-caramel-deep"
                  >
                    {t("book.slot.reselectRoom")}
                  </button>
                )}
              />
                );
              }
              if (panel !== "grid") return null;
              return (
              <>
                {slots.length > 0 && (
                  <p className="mb-3 text-xs text-gray-600">
                    {t("book.slot.totalSlots", {
                      count: slots.length,
                      free: slots.filter((s) => canSelectDuration(s.start)).length,
                    })}
                  </p>
                )}
                {getTotalPrice() != null && (
                  <div className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 space-y-1">
                    <p>{t("book.slot.depositNotice")}</p>
                    <p className="font-semibold">
                      {t("book.slot.depositEstimate", { amount: getDepositAmount(getTotalPrice()!) })}
                    </p>
                    <p>{t("book.slot.depositInstruction")}</p>
                  </div>
                )}
                <div className="mb-3 flex items-center gap-4 text-xs text-gray-600">
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-4 w-4 rounded bg-green-200" /> {t("book.slot.legendAvailable")}
                  </span>
                  <span className="flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-rose-600">
                    <span className="inline-block h-3 w-3 rounded bg-rose-200" /> {t("book.slot.legendFull")}
                  </span>
                </div>

                {/* 步驟 1：時數 */}
                <div className="mb-4">
                  <label htmlFor="booking-duration" className="mb-2 block text-sm font-bold text-gray-800">
                    {t("book.slot.durationTitle")}
                  </label>
                  <select
                    id="booking-duration"
                    value={duration}
                    onChange={(e) => {
                      setDuration(Number(e.target.value));
                      setSelectedStart("");
                    }}
                    className="w-full rounded-xl border border-gray-300 p-3"
                  >
                    {getDurationOptions().map((h) => (
                      <option key={h} value={h}>{t("book.slot.hoursUnit", { h })}</option>
                    ))}
                  </select>
                </div>

                {!slots.some((s) => canSelectDuration(s.start)) && slots.length > 0 && (
                  <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3">
                    <p className="text-sm text-amber-800">
                      {t("book.slot.noContiguous", { duration })}
                    </p>
                    {WAITLIST_OFFERED && <><p className="mt-1 text-xs text-amber-700">{t("book.slot.waitlistHint")}</p>
                    <Link
                      href={buildWaitlistHref(
                        roomId,
                        selectedStart || undefined,
                        selectedStart
                          ? new Date(
                              new Date(selectedStart).getTime() + duration * 60 * 60 * 1000
                            ).toISOString()
                          : undefined
                      )}
                      className="mt-2 inline-flex w-full items-center justify-center rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 sm:w-auto"
                    >
                      {t("book.waitlistCta")}
                    </Link></>}
                  </div>
                )}

                {/* 步驟 2：時段 */}
                <div>
                  <h3 className="mb-2 text-sm font-bold text-gray-800">
                    {t("book.slot.timeTitle")} <span className="text-xs font-normal text-gray-500">{t("book.slot.timeTitleHint")}</span>
                  </h3>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {slots.map((s) => {
                      const available = canSelectDuration(s.start);
                      const rangeLabel = formatSlotRange(s.start);
                      return (
                        <button
                          key={s.start}
                          type="button"
                          disabled={!available}
                          aria-pressed={selectedStart === s.start}
                          aria-label={`${rangeLabel}${available ? "" : ` (${t("book.slot.legendFull")})`}`}
                          onClick={() => setSelectedStart(s.start)}
                          className={`rounded-lg border px-1 py-2.5 text-xs font-medium leading-tight sm:text-sm ${selectedStart === s.start
                            ? "border-amber-600 bg-amber-600 text-white"
                            : available
                              ? "border-green-300 bg-green-50 text-green-800 hover:bg-green-100"
                              : "cursor-not-allowed border border-rose-200 bg-rose-50 text-rose-600"
                            }`}
                        >
                          {rangeLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 選定摘要 + 下一步固定在底部，選完時段不必捲過整片按鈕 */}
                <div
                  className="fixed inset-x-0 bottom-0 z-20 border-t border-amber-200 bg-white/95 px-4 pt-3 sm:px-0 sticky-bottom-safe shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur-sm"
                  role="region"
                  aria-label={t("book.slot.nextStep")}
                >
                  <div className="mx-auto flex max-w-lg flex-wrap items-center gap-x-3 gap-y-2 sm:px-4">
                    <p className="flex-[999_1_9rem] text-sm text-gray-800" aria-live="polite">
                      {summary ? (
                        <>
                          <span className="block text-xs text-gray-500">
                            {t("book.slot.summaryLabel")} {summary.dateLabel}
                          </span>
                          <span className="block">
                            <span className="whitespace-nowrap font-semibold tabular-nums">{summary.startLabel}–{summary.endLabel}</span>{" "}
                            <span className="whitespace-nowrap text-xs text-gray-600">{t("book.slot.summaryDuration", { duration })}</span>
                          </span>
                        </>
                      ) : (
                        <span className="text-gray-500">{t("book.slot.pickTimeHint")}</span>
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={!selectedStart || !canSelectDuration(selectedStart)}
                      onClick={() => changeStep("form")}
                      className="flex-[1_0_auto] rounded-lg bg-amber-600 px-4 py-3 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      {t("book.slot.nextStep")}
                    </button>
                  </div>
                </div>
              </>
              );
            })()}
          </>
        )}

        {step === "form" && (
          <>
            <h2 id="booking-step-form-heading" className="sr-only">{t("book.steps.form")}</h2>
            {getTotalPrice() === null && <div role="status" className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              {branchLoading ? t("common.loading") : branchLoadError ? t("book.branch.loadError") : catalogLoading ? t("book.room.priceLoading") : t("book.room.priceUnavailable")}
              {!branchLoading && branchLoadError && <button type="button" onClick={() => setBranchRetry((n) => n + 1)} className="ml-2 min-h-11 underline">{t("common.retry")}</button>}
              {!branchLoading && !branchLoadError && !catalogLoading && <button type="button" onClick={() => setCatalogRetry((n) => n + 1)} className="ml-2 min-h-11 underline">{t("common.retry")}</button>}
            </div>}
            <button
              type="button"
              onClick={() => setStep("slot")}
              className="mb-3 text-sm text-amber-700"
            >
              {t("book.form.reselectSlot")}
            </button>
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/80 p-4">
              <p className="text-sm text-gray-700">
                {branchName} · {roomName} · {pricingDate}{" "}
                {selectedStart &&
                  `${formatSlotTime(selectedStart)}–${formatSlotTime(endIsoForDuration(selectedStart, duration))}`}{" "}
                {t("book.form.startFor", { duration })}
              </p>
              {getTotalPrice() != null && (
                <div className="mt-3 flex flex-wrap items-end justify-between gap-2 border-t border-amber-200/70 pt-3">
                  <div>
                    <p className="text-xs text-amber-800/80">{t("book.form.summaryTotal")}</p>
                    <p className="font-mono text-lg font-bold text-gray-900">
                      NT$ {getTotalPrice()!.toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-amber-800/80">{t("book.form.summaryDeposit")}</p>
                    <p className="font-mono text-lg font-bold text-amber-800">
                      NT$ {getDepositAmount(getTotalPrice()!).toLocaleString()}
                    </p>
                  </div>
                </div>
              )}
              <p className="mt-2 text-xs text-amber-900/90">{t("book.form.summaryHint")}</p>
            </div>
            <form id="booking-form" noValidate onSubmit={handleSubmit} onChangeCapture={() => {
              if (submittingRef.current) submissionRevisionRef.current += 1;
            }} className="space-y-4">
              <div>
                <label htmlFor="booking-name" className="mb-1 block text-sm font-medium text-gray-700">{t("book.form.name")}</label>
                <input
                  id="booking-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (fieldErrors["booking-name"]) {
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next["booking-name"];
                        return next;
                      });
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors["booking-name"])}
                  aria-describedby={fieldErrors["booking-name"] ? "booking-name-error" : undefined}
                  className={`w-full rounded-lg border px-3 py-2.5 ${fieldErrors["booking-name"] ? "border-red-400 bg-red-50" : "border-gray-300"}`}
                  placeholder={t("book.form.namePlaceholder")}
                />
                {fieldErrors["booking-name"] && (
                  <p id="booking-name-error" className="mt-1 text-xs text-red-600" role="alert">
                    {fieldErrors["booking-name"]}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="booking-phone" className="mb-1 block text-sm font-medium text-gray-700">{t("book.form.phone")}</label>
                <input
                  id="booking-phone"
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    if (fieldErrors["booking-phone"]) {
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next["booking-phone"];
                        return next;
                      });
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors["booking-phone"])}
                  aria-describedby={fieldErrors["booking-phone"] ? "booking-phone-error booking-phone-hint" : "booking-phone-hint"}
                  className={`w-full rounded-lg border px-3 py-2.5 ${fieldErrors["booking-phone"] ? "border-red-400 bg-red-50" : "border-gray-300"}`}
                  placeholder={t("book.form.phonePlaceholder")}
                />
                {fieldErrors["booking-phone"] ? (
                  <p id="booking-phone-error" className="mt-1 text-xs text-red-600" role="alert">
                    {fieldErrors["booking-phone"]}
                  </p>
                ) : (
                  <p id="booking-phone-hint" className="mt-1 text-xs text-gray-500">
                    {t("book.form.phoneHint")}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="booking-email" className="mb-1 block text-sm font-medium text-gray-700">{t("book.form.email")}</label>
                <input
                  id="booking-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5"
                  placeholder={t("book.form.emailPlaceholder")}
                />
              </div>
              <div>
                <label htmlFor="booking-guest-count" className="mb-1 block text-sm font-medium text-gray-700">{t("book.form.guestCount")}</label>
                <input
                  id="booking-guest-count"
                  type="number"
                  min={1}
                  value={guestCount === "" ? "" : guestCount}
                  onChange={(e) => {
                    setGuestCount(e.target.value === "" ? "" : Number(e.target.value));
                    if (fieldErrors["booking-guest-count"]) {
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next["booking-guest-count"];
                        return next;
                      });
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors["booking-guest-count"])}
                  aria-describedby={fieldErrors["booking-guest-count"] ? "booking-guest-count-error" : undefined}
                  className={`w-full rounded-lg border px-3 py-2.5 ${fieldErrors["booking-guest-count"] ? "border-red-400 bg-red-50" : "border-gray-300"}`}
                  placeholder={t("book.form.guestCountPlaceholder")}
                />
                {fieldErrors["booking-guest-count"] && (
                  <p id="booking-guest-count-error" className="mt-1 text-xs text-red-600" role="alert">
                    {fieldErrors["booking-guest-count"]}
                  </p>
                )}
              </div>

              <div className="mt-6 rounded-xl border border-gray-200 bg-gray-50 p-4">
                <h3 className="mb-2 text-sm font-bold text-gray-900">{t("book.form.policyTitle")}</h3>
                <ul className="space-y-1.5 text-xs leading-relaxed text-gray-700">
                  {formatBookingPolicyLines(undefined, t("book.form.cancelPolicy")).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>

              {rentalNotes.length > 0 && (
                <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  <h3 className="font-bold mb-3 text-amber-800 text-base">{t("book.form.rentalNotesTitle")}</h3>

                  <div className="space-y-3 text-amber-800">
                    {rentalNotes.map((section, i) => (
                      <div key={i}>
                        <p className="font-semibold mb-1">{section.title}</p>
                        <ul className="list-disc pl-5 space-y-0.5">
                          {section.items.map((item, j) => (
                            <li key={j}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>

                  <label htmlFor="booking-agree-terms" className={`flex items-start gap-2 cursor-pointer pt-3 mt-3 border-t border-amber-200/50 ${fieldErrors["booking-agree-terms"] ? "rounded-lg border border-red-300 bg-red-50/50 p-2" : ""}`}>
                    <input
                      id="booking-agree-terms"
                      type="checkbox"
                      checked={agreeToTerms}
                      onChange={(e) => {
                        setAgreeToTerms(e.target.checked);
                        if (fieldErrors["booking-agree-terms"]) {
                          setFieldErrors((prev) => {
                            const next = { ...prev };
                            delete next["booking-agree-terms"];
                            return next;
                          });
                        }
                      }}
                      aria-invalid={Boolean(fieldErrors["booking-agree-terms"])}
                      aria-describedby={fieldErrors["booking-agree-terms"] ? "booking-agree-terms-error" : undefined}
                      className="mt-0.5 h-4 w-4 rounded border-amber-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                    />
                    <span className="font-medium">{t("book.form.agreeNotes")}</span>
                  </label>
                  {fieldErrors["booking-agree-terms"] && (
                    <p id="booking-agree-terms-error" className="mt-1 text-xs text-red-600" role="alert">
                      {fieldErrors["booking-agree-terms"]}
                    </p>
                  )}
                </div>
              )}

              {depositInfo && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
                  <p className="font-bold mb-1">{t("book.form.depositInfoTitle")}</p>
                  <p className="whitespace-pre-line">{depositInfo}</p>
                </div>
              )}

              {mealFeatureEnabled && <section className="rounded-xl border border-stone-200 bg-stone-50 p-4" aria-labelledby="booking-meals-title">
                <h3 id="booking-meals-title" className="font-semibold text-stone-900">預先選餐 <span className="text-sm font-normal text-stone-500">（可略過，餐費現場結帳）</span></h3>
                <p className="mb-3 mt-1 text-sm text-stone-600">餐點會先附在訂位中；到店後由店員確認備餐。</p>
                {mealCatalog.length ? <MenuPicker items={mealCatalog} value={mealItems} onChange={setMealItems} disabled={submitting} />
                  : <p className="text-sm text-stone-500">目前沒有可預選的餐點。</p>}
                {mealItems.length > 0 && <>
                  <textarea aria-label="餐點整體備註" maxLength={1000} value={mealNotes} onChange={(event) => setMealNotes(event.target.value)}
                    placeholder="給店員的餐點備註（選填）" className="mt-3 min-h-20 w-full rounded-lg border border-stone-300 p-2 text-sm" />
                  <p className="mt-2 text-right font-semibold text-stone-900">餐費預估 NT$ {mealItems.reduce((sum, row) => {
                    const item = mealCatalog.find((candidate) => candidate.id === row.menu_item_id);
                    return sum + (Number(item?.price ?? 0) + (item?.options ?? []).filter((option) => (row.option_ids ?? []).includes(option.id)).reduce((n, option) => n + Number(option.price_delta), 0)) * row.quantity;
                  }, 0).toLocaleString()}</p>
                </>}
              </section>}
              <div className="rounded-lg border border-green-200 bg-green-50 p-4">
                <p className="mb-2 text-sm font-medium text-gray-700">{t("book.form.lineSectionTitle")}</p>
                {lineUserId ? (
                  <p className="text-sm text-green-700">{t("book.form.lineBound")}</p>
                ) : (
                  <button
                    type="button"
                    onClick={handleLineLogin}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#06C755] px-4 py-2 text-sm font-semibold text-white hover:bg-green-600 transition"
                  >
                    <span>💬</span>
                    {t("book.form.lineLogin")}
                  </button>
                )}
              </div>
            </form>
          </>
        )}
      </div>

      {step === "form" && (
        <div
          className="fixed inset-x-0 bottom-0 z-20 border-t border-amber-200 bg-white/95 px-4 pt-3 sticky-bottom-safe shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur-sm"
          role="region"
          aria-label={t("book.form.submit")}
        >
          {rentalNotes.length > 0 && !agreeToTerms && !submitting && (
            <p className="mb-2 text-center text-xs font-medium text-amber-800" role="status">
              {t("book.form.agreeHintSticky")}
            </p>
          )}
          {getTotalPrice() != null && (
            <p className="mb-2 text-center text-xs font-medium text-amber-900">
              {t("book.form.stickyDeposit", {
                deposit: getDepositAmount(getTotalPrice()!).toLocaleString(),
              })}
            </p>
          )}
          <button
            type="submit"
            form="booking-form"
            disabled={submitting || !submitGuardReady || submitGuardUnavailable || submitUncertain || getTotalPrice() === null}
            className="w-full rounded-lg bg-amber-600 py-3.5 text-base font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {submitting ? t("book.form.submitting") : t("book.form.submit")}
          </button>
        </div>
      )}

    </CustomerShell>

      {/* Stripe 支付 Modal */}
      {paymentModalOpen && depositAmount > 0 && (
        <PaymentModal
          open={paymentModalOpen}
          reservationId={pendingReservationId}
          branchId={branchId}
          amount={depositAmount}
          onClose={handlePaymentClose}
          onPaymentComplete={handlePaymentComplete}
        />
      )}
    </>
  );
}
