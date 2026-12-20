"use client";

import { WAITLIST_OFFERED } from "@/lib/waitlist-offer";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Archive, Plus, Pencil, Trash2, MapPin, ChefHat, UtensilsCrossed, QrCode, Printer, Building2, LayoutGrid, ClipboardList, CalendarDays, CalendarX, BarChart2, Star, DollarSign, Activity, Clock, AlertTriangle, LayoutDashboard, Box } from "lucide-react";
import type { Branch, Room, RentalNoteSection } from "@/types";
import { BranchSwitcher } from "@/components/BranchSwitcher";
import { ReservationList } from "@/components/ReservationList";
import { AddReservationForm } from "@/components/AddReservationForm";
import { AdminModal } from "@/components/AdminModal";
import { AdminShell } from "@/components/admin/AdminShell";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ToastStack, type ToastItem, type ToastVariant } from "@/components/Toast";
import { formatRentalNotesText, parseRentalNotesText } from "@/lib/branch-guest-settings";
import { formRowsToWeekly, weeklyToFormRows, WEEKDAY_LABELS, type WeekdayFormRow } from "@/lib/branch-hours";
import { responseError, thrownMessage } from "@/lib/friendly-error";
import { fetchWithTimeout, readJsonWithTimeout } from "@/lib/fetch-with-timeout";

type RoomLoadState = {
  branchId: string | null;
  status: "idle" | "loading" | "ready" | "error";
  rooms: Room[];
  message: string | null;
};

const emptyRooms: RoomLoadState = { branchId: null, status: "idle", rooms: [], message: null };

async function fetchRooms(branchId: string): Promise<Room[]> {
  const response = await fetchWithTimeout(`/api/rooms?branchId=${encodeURIComponent(branchId)}`);
  if (!response.ok) throw new Error(await responseError(response));
  const data: unknown = await readJsonWithTimeout(response);
  if (!Array.isArray(data)) throw new Error("包廂資料格式不正確，請重試");
  return data as Room[];
}

export default function AdminBranchesRoomsPage() {
  const [focusBranchId, setFocusBranchId] = useState<string | null>(null);
  const [focusReservationId, setFocusReservationId] = useState<string | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [archivedBranches, setArchivedBranches] = useState<Branch[]>([]);
  const [roomState, setRoomState] = useState<RoomLoadState>(emptyRooms);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [reservationBranchId, setReservationBranchId] = useState<string | null>(null);
  const [reservationRoomState, setReservationRoomState] = useState<RoomLoadState>(emptyRooms);
  const [reservationRoomRetry, setReservationRoomRetry] = useState(0);
  const [addFormOpen, setAddFormOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [branchError, setBranchError] = useState<string | null>(null);
  const [branchSaveError, setBranchSaveError] = useState<string | null>(null);
  const [branchSaveWaiting, setBranchSaveWaiting] = useState(false);
  const [identityError, setIdentityError] = useState(false);
  const [identityRetry, setIdentityRetry] = useState(0);
  const [modalError, setModalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [branchFormOpen, setBranchFormOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [branchName, setBranchName] = useState("");
  const [branchAddress, setBranchAddress] = useState("");
  const [branchPhone, setBranchPhone] = useState("");
  const [branchOpenTime, setBranchOpenTime] = useState("09:00");
  const [branchCloseTime, setBranchCloseTime] = useState("21:00");
  const [branchWeeklyEnabled, setBranchWeeklyEnabled] = useState(false);
  const [branchWeeklyRows, setBranchWeeklyRows] = useState<WeekdayFormRow[]>(() => weeklyToFormRows(null, "09:00", "21:00"));
  const [branchLineGroupId, setBranchLineGroupId] = useState("");
  const [branchDisplayName, setBranchDisplayName] = useState("");
  const [branchPaymentInfo, setBranchPaymentInfo] = useState("");
  const [branchLinePayUrl, setBranchLinePayUrl] = useState("");
  const [branchReviewUrl, setBranchReviewUrl] = useState("");
  const [branchDepositInfo, setBranchDepositInfo] = useState("");
  const [branchRentalNotesText, setBranchRentalNotesText] = useState("");

  const [roomFormOpen, setRoomFormOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [roomName, setRoomName] = useState("");
  const [roomType, setRoomType] = useState("");
  const [roomMinCapacity, setRoomMinCapacity] = useState(1);
  const [roomCapacity, setRoomCapacity] = useState(4);
  const [roomPriceWeekday, setRoomPriceWeekday] = useState(0);
  const [roomPriceWeekend, setRoomPriceWeekend] = useState(0);
  const [roomImageUrl, setRoomImageUrl] = useState("");
  const [roomImageFile, setRoomImageFile] = useState<File | null>(null);

  const [rentalNotes, setRentalNotes] = useState<RentalNoteSection[]>([]);
  const [notesSaving, setNotesSaving] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);

  const [closedDates, setClosedDates] = useState<string[]>([]);
  const [closedDateInput, setClosedDateInput] = useState("");
  const [closedDatesSaving, setClosedDatesSaving] = useState(false);
  const [closedDatesSaved, setClosedDatesSaved] = useState(false);

  const [depositInfo, setDepositInfo] = useState("");
  const [depositInfoSaving, setDepositInfoSaving] = useState(false);
  const [depositInfoSaved, setDepositInfoSaved] = useState(false);

  const [googleReviewUrl, setGoogleReviewUrl] = useState("");
  const [googleReviewUrlSaving, setGoogleReviewUrlSaving] = useState(false);
  const [googleReviewUrlSaved, setGoogleReviewUrlSaved] = useState(false);

  const [paymentKeywords, setPaymentKeywords] = useState<string[]>([]);
  const [keywordInput, setKeywordInput] = useState("");
  const [keywordsSaving, setKeywordsSaving] = useState(false);
  const [keywordsSaved, setKeywordsSaved] = useState(false);

  const [confirmDeleteBranchId, setConfirmDeleteBranchId] = useState<string | null>(null);
  const [confirmDeleteRoomId, setConfirmDeleteRoomId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastId = useRef(0);
  const mounted = useRef(true);
  const branchRequest = useRef(0);
  const roomRequest = useRef(0);
  const reservationRoomRequest = useRef(0);
  const selectedBranchRef = useRef(selectedBranchId);
  const reservationBranchRef = useRef(reservationBranchId);
  const hasUrlBranch = useRef(false);
  const userSelectedBranch = useRef(false);
  const appliedUrlBranch = useRef(false);
  // Unknown or failed role checks must not write the shared default branch.
  const canPersistBranch = useRef(false);
  const roleChecked = useRef(false);
  const pendingBranchChoice = useRef<{ id: string | null } | null>(null);
  const writingBranchChoice = useRef<{ id: string | null } | null>(null);
  const queuedBranchChoice = useRef<{ id: string | null } | null>(null);
  selectedBranchRef.current = selectedBranchId;
  reservationBranchRef.current = reservationBranchId;
  const rooms = roomState.branchId === selectedBranchId && roomState.status === "ready" ? roomState.rooms : [];
  const roomsForReservations = reservationRoomState.branchId === reservationBranchId && reservationRoomState.status === "ready" ? reservationRoomState.rooms : [];

  const showToast = useCallback((message: string, variant: ToastVariant = "info") => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev, { id, message, variant }]);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const persistCurrentBranch = useCallback((id: string | null) => {
    if (!canPersistBranch.current) return;
    if (writingBranchChoice.current?.id === id) {
      // A → B → A while A is in flight already ends at the desired value.
      queuedBranchChoice.current = null;
      return;
    }
    queuedBranchChoice.current = { id };
    if (writingBranchChoice.current) return;

    void (async () => {
      while (mounted.current && canPersistBranch.current && queuedBranchChoice.current) {
        const choice = queuedBranchChoice.current;
        queuedBranchChoice.current = null;
        writingBranchChoice.current = choice;
        const timer = setTimeout(() => {
          if (mounted.current) setBranchSaveWaiting(true);
        }, 15000);
        try {
          // Keep one actual request in flight: aborting locally cannot prove the server stopped writing.
          const response = await fetch("/api/settings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ current_branch_id: choice.id }),
          });
          if (!response.ok) throw new Error(await responseError(response));
          if (mounted.current) setBranchSaveError(null);
        } catch (err) {
          // The write outcome may be unknown. Do not automatically send another write.
          queuedBranchChoice.current = null;
          if (mounted.current) setBranchSaveError(`無法確認全站預設分店已儲存：${thrownMessage(err, "連線或儲存失敗")}。目前畫面仍可使用。`);
          break;
        } finally {
          clearTimeout(timer);
          writingBranchChoice.current = null;
          if (mounted.current) setBranchSaveWaiting(false);
        }
      }
    })();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    hasUrlBranch.current = Boolean(params.get("branchId"));
    setFocusBranchId(params.get("branchId"));
    setFocusReservationId(params.get("reservation"));
  }, []);

  const loadBranches = useCallback(async () => {
    const request = ++branchRequest.current;
    setBranchError(null);
    try {
      const res = await fetchWithTimeout("/api/branches?include=archived");
      if (!res.ok) throw new Error(await responseError(res));
      const data: unknown = await readJsonWithTimeout(res);
      if (!Array.isArray(data)) throw new Error("分店資料格式不正確，請重試");
      if (!mounted.current || request !== branchRequest.current) return;
      const all = data as Branch[];
      setBranches(all.filter((b) => !b.archived_at));
      setArchivedBranches(all.filter((b) => b.archived_at));
    } catch (err) {
      if (!mounted.current || request !== branchRequest.current) return;
      setBranches([]);
      setArchivedBranches([]);
      setBranchError(thrownMessage(err, "讀取分店失敗，請重試"));
    }
  }, []);

  const loadRooms = useCallback(async (branchId: string | null) => {
    if (branchId !== selectedBranchRef.current) return;
    const request = ++roomRequest.current;
    if (!branchId) { setRoomState(emptyRooms); return; }
    setRoomState({ branchId, status: "loading", rooms: [], message: null });
    try {
      const data = await fetchRooms(branchId);
      if (!mounted.current || request !== roomRequest.current || selectedBranchRef.current !== branchId) return;
      setRoomState({ branchId, status: "ready", rooms: data, message: null });
    } catch (err) {
      if (!mounted.current || request !== roomRequest.current || selectedBranchRef.current !== branchId) return;
      setRoomState({ branchId, status: "error", rooms: [], message: thrownMessage(err, "讀取包廂失敗，請重試") });
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    const branchCounter = branchRequest;
    const roomCounter = roomRequest;
    const reservationCounter = reservationRoomRequest;
    void loadBranches().finally(() => { if (active) setLoading(false); });
    return () => {
      active = false;
      mounted.current = false;
      branchCounter.current++;
      roomCounter.current++;
      reservationCounter.current++;
    };
  }, [loadBranches]);

  useEffect(() => {
    if (focusBranchId && !userSelectedBranch.current && !appliedUrlBranch.current && branches.some((branch) => branch.id === focusBranchId)) {
      appliedUrlBranch.current = true;
      setReservationBranchId(focusBranchId);
    }
  }, [branches, focusBranchId]);

  useEffect(() => {
    const requestCounter = roomRequest;
    void loadRooms(selectedBranchId);
    return () => { requestCounter.current++; };
  }, [selectedBranchId, loadRooms]);

  useEffect(() => {
    const requestCounter = reservationRoomRequest;
    const request = ++reservationRoomRequest.current;
    if (!reservationBranchId) {
      setReservationRoomState(emptyRooms);
      return;
    }
    const branchId = reservationBranchId;
    setReservationRoomState({ branchId, status: "loading", rooms: [], message: null });
    void fetchRooms(branchId).then((data) => {
      if (!mounted.current || request !== reservationRoomRequest.current || reservationBranchRef.current !== branchId) return;
      setReservationRoomState({ branchId, status: "ready", rooms: data, message: null });
    }).catch((err) => {
      if (!mounted.current || request !== reservationRoomRequest.current || reservationBranchRef.current !== branchId) return;
      setReservationRoomState({ branchId, status: "error", rooms: [], message: thrownMessage(err, "讀取包廂失敗，請重試") });
    });
    return () => { requestCounter.current++; };
  }, [reservationBranchId, reservationRoomRetry]);

  useEffect(() => {
    let active = true;
    void fetchWithTimeout("/api/admin/me", { credentials: "include" })
      .then(async (response) => {
        if (!response.ok) throw new Error("讀取身分失敗");
        const data: unknown = await readJsonWithTimeout(response);
        if (!active) return;
        const role = typeof data === "object" && data !== null && "role" in data ? data.role : null;
        if (role !== "owner" && role !== "staff" && role !== "branch_manager" && role !== "finance" && role !== "none") {
          throw new Error("無法確認身分");
        }
        canPersistBranch.current = role === "owner";
        roleChecked.current = true;
        setIdentityError(false);
        const pending = pendingBranchChoice.current;
        pendingBranchChoice.current = null;
        if (canPersistBranch.current && pending) persistCurrentBranch(pending.id);
      }).catch(() => {
        if (!active) return;
        canPersistBranch.current = false;
        roleChecked.current = true;
        pendingBranchChoice.current = null;
        setIdentityError(true);
      });
    return () => { active = false; canPersistBranch.current = false; };
  }, [persistCurrentBranch, identityRetry]);

  useEffect(() => {
    let active = true;
    fetchWithTimeout("/api/settings")
      .then((r) => { if (!r.ok) throw new Error("讀取設定失敗"); return r; })
      .then((r) => readJsonWithTimeout<unknown>(r))
      .then((d) => {
        if (!active) return;
        const data = d as { current_branch_id?: string | null; rental_notes?: RentalNoteSection[]; closed_dates?: string[]; deposit_info?: string | null; payment_keywords?: string[]; google_review_url?: string | null };
        if (data?.current_branch_id && !hasUrlBranch.current && !userSelectedBranch.current) setReservationBranchId(data.current_branch_id);
        if (Array.isArray(data?.rental_notes)) setRentalNotes(data.rental_notes);
        if (data?.deposit_info) setDepositInfo(data.deposit_info);
        if (Array.isArray(data?.payment_keywords)) setPaymentKeywords(data.payment_keywords);
        if (data?.google_review_url) setGoogleReviewUrl(data.google_review_url);
      })
      .catch(() => { });
    return () => { active = false; };
  }, []);

  const changeReservationBranch = (id: string | null) => {
    userSelectedBranch.current = true;
    setReservationBranchId(id);
    if (canPersistBranch.current) {
      persistCurrentBranch(id);
    } else if (!roleChecked.current) {
      // Apply the user's latest choice once, only if the identity response confirms owner.
      pendingBranchChoice.current = { id };
    }
  };

  useEffect(() => {
    if (!reservationBranchId) {
      setClosedDates([]);
      return;
    }
    const branch = branches.find((b) => b.id === reservationBranchId);
    setClosedDates(Array.isArray(branch?.closed_dates) ? branch.closed_dates : []);
  }, [reservationBranchId, branches]);

  const openAddBranch = () => {
    setEditingBranch(null);
    setBranchName("");
    setBranchAddress("");
    setBranchPhone("");
    setBranchOpenTime("09:00");
    setBranchCloseTime("21:00");
    setBranchWeeklyEnabled(false);
    setBranchWeeklyRows(weeklyToFormRows(null, "09:00", "21:00"));
    setBranchLineGroupId("");
    setBranchDisplayName("");
    setBranchPaymentInfo("");
    setBranchLinePayUrl("");
    setBranchReviewUrl("");
    setBranchDepositInfo("");
    setBranchRentalNotesText("");
    setModalError(null);
    setBranchFormOpen(true);
  };

  const openEditBranch = (b: Branch) => {
    setEditingBranch(b);
    setBranchName(b.name);
    setBranchAddress(b.address ?? "");
    setBranchPhone(b.phone ?? "");
    setBranchOpenTime(b.open_time ?? "09:00");
    setBranchCloseTime(b.close_time ?? "21:00");
    setBranchWeeklyEnabled(Boolean(b.weekly_hours));
    setBranchWeeklyRows(weeklyToFormRows(b.weekly_hours, b.open_time ?? "09:00", b.close_time ?? "21:00"));
    setBranchLineGroupId(((b as unknown) as Record<string, unknown>).line_group_id as string ?? "");
    const rec = (b as unknown) as Record<string, unknown>;
    setBranchDisplayName((rec.display_name as string) ?? "");
    setBranchPaymentInfo((rec.payment_info as string) ?? "");
    setBranchLinePayUrl((rec.line_pay_url as string) ?? "");
    setBranchReviewUrl(b.google_review_url ?? "");
    setBranchDepositInfo(b.deposit_info ?? "");
    setBranchRentalNotesText(formatRentalNotesText(b.rental_notes));
    setModalError(null);
    setBranchFormOpen(true);
  };

  const submitBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setModalError(null);
    try {
      if (editingBranch) {
        const res = await fetch(`/api/branches/${editingBranch.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: branchName.trim(),
            address: branchAddress.trim() || null,
            phone: branchPhone.trim() || null,
            open_time: branchOpenTime || null,
            close_time: branchCloseTime || null,
            weekly_hours: branchWeeklyEnabled ? formRowsToWeekly(branchWeeklyRows) : null,
            line_group_id: branchLineGroupId.trim() || null,
            display_name: branchDisplayName.trim() || null,
            payment_info: branchPaymentInfo.trim() || null,
            line_pay_url: branchLinePayUrl.trim() || null,
            google_review_url: branchReviewUrl.trim() || null,
            deposit_info: branchDepositInfo.trim() || null,
            rental_notes: parseRentalNotesText(branchRentalNotesText),
          }),
        });
        if (!res.ok) throw new Error(await responseError(res));
      } else {
        const res = await fetch("/api/branches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: branchName.trim(),
            address: branchAddress.trim() || null,
            phone: branchPhone.trim() || null,
            open_time: branchOpenTime || null,
            close_time: branchCloseTime || null,
            weekly_hours: branchWeeklyEnabled ? formRowsToWeekly(branchWeeklyRows) : null,
            line_group_id: branchLineGroupId.trim() || null,
            display_name: branchDisplayName.trim() || null,
            payment_info: branchPaymentInfo.trim() || null,
            line_pay_url: branchLinePayUrl.trim() || null,
            google_review_url: branchReviewUrl.trim() || null,
            deposit_info: branchDepositInfo.trim() || null,
            rental_notes: parseRentalNotesText(branchRentalNotesText),
          }),
        });
        if (!res.ok) throw new Error(await responseError(res));
      }
      setBranchFormOpen(false);
      void loadBranches();
    } catch (err) {
      setModalError(thrownMessage(err, "儲存失敗，請稍後再試"));
    } finally {
      setSaving(false);
    }
  };

  const setArchived = async (id: string, archived: boolean) => {
    const verb = archived ? "封存" : "還原";
    try {
      const res = await fetch(`/api/branches/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived }),
      });
      if (!res.ok) throw new Error(await responseError(res));
      if (archived && selectedBranchId === id) setSelectedBranchId(null);
      await loadBranches();
      showToast(archived ? "已封存分店，資料都還在，可以隨時還原" : "已還原分店", "success");
    } catch (err) {
      showToast(`${verb}失敗：${thrownMessage(err)}`, "error");
    }
  };

  const openAddRoom = () => {
    if (!selectedBranchId) return;
    setEditingRoom(null);
    setRoomName("");
    setRoomType("");
    setRoomMinCapacity(1);
    setRoomCapacity(4);
    setRoomPriceWeekday(0);
    setRoomPriceWeekend(0);
    setRoomImageUrl("");
    setRoomImageFile(null);
    setModalError(null);
    setRoomFormOpen(true);
  };

  const openEditRoom = (r: Room) => {
    setEditingRoom(r);
    setRoomName(r.name);
    setRoomType(r.type ?? "");
    setRoomMinCapacity(r.min_capacity ?? 1);
    setRoomCapacity(r.capacity);
    setRoomPriceWeekday(Number(r.price_weekday));
    setRoomPriceWeekend(Number(r.price_weekend));
    setRoomImageUrl(r.image_url ?? "");
    setRoomImageFile(null);
    setModalError(null);
    setRoomFormOpen(true);
  };

  const submitRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBranchId || saving) return;
    setSaving(true);
    setModalError(null);
    try {
      // Same branch-scoped photo storage the menu uses; the rooms API only accepts its URLs.
      let imageUrl = roomImageUrl || null;
      if (roomImageFile) {
        const form = new FormData();
        form.append("branch_id", selectedBranchId);
        form.append("photo", roomImageFile);
        const upload = await fetch("/api/admin/menu-photos", { method: "POST", body: form });
        if (!upload.ok) throw new Error(await responseError(upload));
        const result = await upload.json();
        imageUrl = result.url;
      }
      if (editingRoom) {
        const res = await fetch(`/api/rooms/${editingRoom.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: roomName.trim(), type: roomType.trim() || null, min_capacity: roomMinCapacity, capacity: roomCapacity, price_weekday: roomPriceWeekday, price_weekend: roomPriceWeekend, image_url: imageUrl }),
        });
        if (!res.ok) throw new Error(await responseError(res));
      } else {
        const res = await fetch("/api/rooms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            branch_id: selectedBranchId,
            name: roomName.trim(),
            type: roomType.trim() || null,
            min_capacity: roomMinCapacity,
            capacity: roomCapacity,
            price_weekday: roomPriceWeekday,
            price_weekend: roomPriceWeekend,
            image_url: imageUrl,
          }),
        });
        if (!res.ok) throw new Error(await responseError(res));
      }
      setRoomFormOpen(false);
      void loadRooms(selectedBranchId);
    } catch (err) {
      setModalError(thrownMessage(err, "儲存失敗，請稍後再試"));
    } finally {
      setSaving(false);
    }
  };

  const deleteRoom = async (id: string) => {
    try {
      const res = await fetch(`/api/rooms/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await responseError(res));
      void loadRooms(selectedBranchId);
      showToast("已刪除包廂", "success");
    } catch (err) {
      setError(thrownMessage(err, "刪除失敗，請稍後再試"));
      showToast(thrownMessage(err, "刪除失敗，請稍後再試"), "error");
    }
  };

  const formatTime = (t: string | null) => (t ? String(t).slice(0, 5) : "—");

  const saveRentalNotes = async () => {
    setNotesSaving(true);
    setNotesSaved(false);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rental_notes: rentalNotes }),
      });
      if (!res.ok) throw new Error(await responseError(res));
      setNotesSaved(true);
      setTimeout(() => setNotesSaved(false), 2000);
    } catch (err) {
      setError(thrownMessage(err, "儲存失敗，請稍後再試"));
    } finally {
      setNotesSaving(false);
    }
  };

  const updateSectionTitle = (si: number, title: string) =>
    setRentalNotes((prev) => prev.map((s, i) => i === si ? { ...s, title } : s));

  const updateSectionItem = (si: number, ii: number, value: string) =>
    setRentalNotes((prev) => prev.map((s, i) =>
      i === si ? { ...s, items: s.items.map((item, j) => j === ii ? value : item) } : s
    ));

  const addSectionItem = (si: number) =>
    setRentalNotes((prev) => prev.map((s, i) =>
      i === si ? { ...s, items: [...s.items, ""] } : s
    ));

  const removeSectionItem = (si: number, ii: number) =>
    setRentalNotes((prev) => prev.map((s, i) =>
      i === si ? { ...s, items: s.items.filter((_, j) => j !== ii) } : s
    ));

  const addSection = () =>
    setRentalNotes((prev) => [...prev, { title: "", items: [""] }]);

  const removeSection = (si: number) =>
    setRentalNotes((prev) => prev.filter((_, i) => i !== si));

  const addClosedDate = () => {
    if (!closedDateInput || closedDates.includes(closedDateInput)) return;
    setClosedDates((prev) => [...prev, closedDateInput].sort());
    setClosedDateInput("");
  };

  const removeClosedDate = (d: string) =>
    setClosedDates((prev) => prev.filter((x) => x !== d));

  const saveClosedDates = async () => {
    if (!reservationBranchId) {
      setError("請先在訂位區選擇分店");
      return;
    }
    setClosedDatesSaving(true);
    try {
      const res = await fetch(`/api/branches/${encodeURIComponent(reservationBranchId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ closed_dates: closedDates }),
      });
      if (!res.ok) throw new Error(await responseError(res));
      await loadBranches();
      setClosedDatesSaved(true);
      setTimeout(() => setClosedDatesSaved(false), 2000);
    } catch (err) {
      setError(thrownMessage(err, "儲存失敗，請稍後再試"));
    } finally {
      setClosedDatesSaving(false);
    }
  };

  const saveDepositInfo = async () => {
    setDepositInfoSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deposit_info: depositInfo || null }),
      });
      if (!res.ok) throw new Error(await responseError(res));
      setDepositInfoSaved(true);
      setTimeout(() => setDepositInfoSaved(false), 2000);
    } catch (err) {
      setError(thrownMessage(err, "儲存失敗，請稍後再試"));
    } finally {
      setDepositInfoSaving(false);
    }
  };

  const saveGoogleReviewUrl = async () => {
    setGoogleReviewUrlSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ google_review_url: googleReviewUrl || null }),
      });
      if (!res.ok) throw new Error(await responseError(res));
      setGoogleReviewUrlSaved(true);
      setTimeout(() => setGoogleReviewUrlSaved(false), 2000);
    } catch (err) {
      setError(thrownMessage(err, "儲存失敗，請稍後再試"));
    } finally {
      setGoogleReviewUrlSaving(false);
    }
  };

  const addKeyword = () => {
    const kw = keywordInput.trim();
    if (!kw || paymentKeywords.includes(kw)) return;
    setPaymentKeywords((prev) => [...prev, kw]);
    setKeywordInput("");
  };

  const removeKeyword = (kw: string) => setPaymentKeywords((prev) => prev.filter((k) => k !== kw));

  const saveKeywords = async () => {
    setKeywordsSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payment_keywords: paymentKeywords }),
      });
      if (!res.ok) throw new Error(await responseError(res));
      setKeywordsSaved(true);
      setTimeout(() => setKeywordsSaved(false), 2000);
    } catch (err) {
      setError(thrownMessage(err, "儲存失敗，請稍後再試"));
    } finally {
      setKeywordsSaving(false);
    }
  };

  if (loading) {
    return (
      <AdminShell title="後台管理" subtitle="載入中…" backHref="/" showLogout={false}>
        <div className="space-y-3" aria-busy="true" aria-label="載入後台">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-3xl bg-paper-deep" />
          ))}
        </div>
      </AdminShell>
    );
  }

  return (
    <>
      <AdminShell
        title="後台管理"
        subtitle="昇咖啡"
        backHref="/"
      >
        <div className="space-y-6">
        {branchError && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-brick/30 bg-brick/10 px-4 py-3 text-sm text-brick" role="alert">
            <span>分店載入失敗：{branchError}</span>
            <button type="button" className="min-h-11 rounded-full border border-brick/30 bg-white px-3 font-medium" onClick={() => { setLoading(true); void loadBranches().finally(() => { if (mounted.current) setLoading(false); }); }}>重試載入分店</button>
          </div>
        )}
        {/* 訂位管理 */}
        <span id="reservations" />
        <section id="reservation-management" className="overflow-hidden rounded-3xl border border-ink/10 bg-white shadow-tile">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 bg-paper px-5 py-3.5">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-caramel-deep" />
              <h2 className="text-sm font-medium tracking-wide text-ink">訂位列表</h2>
            </div>
            <div className="flex w-full min-w-0 items-center justify-between gap-2 sm:w-auto [&>div]:min-w-0 [&_select]:min-h-11 [&_select]:min-w-0">
              <BranchSwitcher
                branches={branches}
                currentBranchId={reservationBranchId}
                onBranchChange={changeReservationBranch}
                disabled={loading || Boolean(branchError)}
              />
              <button type="button" onClick={() => setAddFormOpen(true)} disabled={!reservationBranchId || Boolean(branchError) || reservationRoomState.branchId !== reservationBranchId || reservationRoomState.status !== "ready"}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-caramel-deep px-3 text-sm font-medium text-white transition-colors hover:bg-caramel-deeper disabled:opacity-50">
                <Plus className="h-3.5 w-3.5" /> 新增訂位
              </button>
            </div>
          </div>
          <div className="p-4">
            {identityError && (
              <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-caramel/50 bg-paper-deep p-3 text-sm text-caramel-deeper">
                <span>無法確認身分，切換分店只影響目前畫面，無法儲存全站預設。</span>
                <button type="button" className="min-h-11 rounded-full border border-caramel/50 bg-white px-3" onClick={() => {
                  roleChecked.current = false;
                  if (userSelectedBranch.current) pendingBranchChoice.current = { id: reservationBranchRef.current };
                  setIdentityError(false);
                  setIdentityRetry((n) => n + 1);
                }}>重試確認身分</button>
              </div>
            )}
            {branchSaveWaiting && <p role="status" className="mb-3 rounded-xl bg-paper-deep p-3 text-sm text-caramel-deeper">全站預設分店仍在儲存中，請稍候；請勿重複操作。</p>}
            {branchSaveError && (
              <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-brick/30 bg-brick/10 p-3 text-sm text-brick">
                <span>{branchSaveError}</span>
                <button type="button" className="min-h-11 rounded-full border border-brick/30 bg-white px-3" onClick={() => persistCurrentBranch(reservationBranchRef.current)}>手動重試儲存預設分店</button>
              </div>
            )}
            {branchError ? (
              <p className="text-sm text-brick">請先重試載入分店，再查看訂位。</p>
            ) : reservationBranchId && (reservationRoomState.branchId !== reservationBranchId || reservationRoomState.status === "loading") ? (
              <p role="status" className="text-sm text-ink-soft">正在載入包廂資料…</p>
            ) : reservationBranchId && reservationRoomState.status === "error" ? (
              <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-brick">
                <span>訂位包廂載入失敗：{reservationRoomState.message}</span>
                <button type="button" className="min-h-11 rounded-full border border-brick/30 bg-white px-3" onClick={() => setReservationRoomRetry((n) => n + 1)}>重試訂位包廂</button>
              </div>
            ) : (
              <ReservationList
                branchId={reservationBranchId}
                branchName={branches.find((branch) => branch.id === reservationBranchId)?.name}
                rooms={roomsForReservations}
                focusReservationId={focusReservationId}
              />
            )}
          </div>
        </section>

          {/* Floor ops — primary */}
          <section aria-label="今日營運">
            <p className="mb-2.5 text-xs font-medium tracking-[0.22em] text-ink-soft">
              今日營運
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { href: "/admin/today", icon: CalendarDays, label: "今日場控", hint: "今天的訂位與待辦", primary: true },
                { href: "/admin/floor", icon: Box, label: "包廂現況", hint: "點餐・延長・結帳" },
                { href: "/admin/payments", icon: DollarSign, label: "付款審核", hint: "確認客人匯款" },
                ...(WAITLIST_OFFERED ? [{ href: "/admin/waitlist", icon: Clock, label: "等位清單", hint: "候位與通知" }] : []),
                { href: "/admin/dashboard", icon: LayoutDashboard, label: "儀表板", hint: "訂位總覽" },
              ].map(({ href, icon: Icon, label, hint, primary }) => (
                <Link
                  key={href}
                  href={href}
                  className={`group flex flex-col gap-2 rounded-2xl border p-3.5 transition-[transform,border-color,background-color,box-shadow] duration-200 active:scale-[0.98] ${
                    primary
                      ? "border-caramel/50 bg-gradient-to-br from-caramel-deep to-caramel-deeper text-white shadow-cta hover:-translate-y-0.5"
                      : "border-ink/10 bg-white text-ink shadow-tile hover:-translate-y-0.5 hover:border-caramel/50 hover:shadow-tile"
                  }`}
                >
                  <Icon
                    className={`h-5 w-5 ${primary ? "text-white" : "text-caramel-deep"}`}
                    strokeWidth={1.5}
                  />
                  <span className="text-sm font-medium tracking-wide">{label}</span>
                  <span className={`text-xs ${primary ? "text-white" : "text-ink-soft"}`}>
                    {hint}
                  </span>
                </Link>
              ))}
            </div>
          </section>

          {/* Tools — secondary */}
          <section aria-label="其他功能">
            <p className="mb-2.5 text-xs font-medium tracking-[0.22em] text-ink-soft">
              其他功能
            </p>
            <ul className="divide-y divide-ink/10 overflow-hidden rounded-3xl border border-ink/10 bg-white shadow-tile">
              {[
                { href: "/admin/orders", icon: ChefHat, label: "即時訂單" },
                { href: "/admin/menu", icon: UtensilsCrossed, label: "菜單管理" },
                { href: "/admin/tables", icon: QrCode, label: "桌位與 QR 碼" },
                { href: "/admin/print-station", icon: Printer, label: "列印站" },
                { href: "/admin/reports", icon: BarChart2, label: "營收報表" },
                { href: "/admin/executive", icon: Activity, label: "經營總覽" },
              ].map(({ href, icon: Icon, label }) => (
                <li key={href}>
                  <Link
                    href={href}
                    className="flex items-center gap-3 px-4 py-3.5 text-sm font-medium text-ink transition-[background-color] duration-200 hover:bg-paper-deep"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-paper-deep text-caramel-deep ring-1 ring-ink/10">
                      <Icon className="h-4 w-4" strokeWidth={1.5} />
                    </span>
                    <span className="flex-1">{label}</span>
                    <span className="text-ink-soft" aria-hidden>
                      →
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

        {error && (
          <div className="flex items-center gap-3 rounded-xl border border-brick/30 bg-brick/10 px-4 py-3 text-sm text-brick" role="alert">
            <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            {error}
          </div>
        )}

        <p className="pt-2 text-xs font-medium tracking-[0.22em] text-ink-soft">店務設定（分店、包廂、訂金、公休日）</p>
        {/* 分店管理 */}
        <section className="overflow-hidden rounded-3xl border border-ink/10 bg-white shadow-tile">
          <div className="flex items-center justify-between border-b border-ink/10 bg-paper px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <Building2 className="h-4 w-4 text-caramel-deep" strokeWidth={1.5} />
              <h2 className="text-sm font-medium tracking-wide text-ink">分店管理</h2>
            </div>
            <button
              type="button"
              onClick={openAddBranch}
              className="inline-flex items-center gap-1.5 rounded-full bg-caramel-deep px-3 py-1.5 text-sm font-medium text-white transition-[background-color] duration-200 hover:bg-caramel-deeper"
            >
              <Plus className="h-3.5 w-3.5" /> 新增分店
            </button>
          </div>
          <div className="p-4">
          {branchError ? (
            <p className="text-sm text-brick">分店資料暫時無法顯示，請重試。</p>
          ) : branches.length === 0 ? (
            <p className="text-sm text-ink-soft py-2">尚無分店，請新增。</p>
          ) : (
            <ul className="divide-y divide-ink/10">
              {branches.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0">
                  <div>
                    <p className="font-medium text-ink">{b.name}</p>
                    <p className="text-sm text-ink-soft flex items-center gap-1 mt-0.5">
                      <MapPin className="h-3.5 w-3.5" />
                      {b.address || "—"} · {b.phone || "—"}
                    </p>
                    <p className="text-xs text-ink-soft mt-0.5">
                      營業時間 {formatTime(b.open_time)} ~ {formatTime(b.close_time)}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => openEditBranch(b)} title="編輯" aria-label={`編輯 ${b.name}`}
                      className="flex h-11 w-11 items-center justify-center rounded-full border border-ink/15 text-ink-soft hover:bg-paper-deep hover:text-ink transition-colors">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={() => setConfirmDeleteBranchId(b.id)} title="封存" aria-label={`封存 ${b.name}`}
                      className="flex h-11 min-w-11 items-center justify-center gap-1 rounded-full border border-ink/15 px-2 text-xs text-ink-soft hover:bg-paper-deep transition-colors">
                      <Archive className="h-3.5 w-3.5" /> 封存
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {archivedBranches.length > 0 && (
            <details className="mt-3 border-t border-ink/10 pt-3">
              <summary className="cursor-pointer text-sm text-ink-soft">已封存的分店（{archivedBranches.length}）</summary>
              <ul className="mt-2 divide-y divide-ink/10">
                {archivedBranches.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="text-sm text-ink-soft">{b.name}</span>
                    <button type="button" onClick={() => void setArchived(b.id, false)}
                      className="min-h-11 rounded-full border border-ink/15 px-3 text-sm text-ink hover:bg-paper-deep">
                      還原
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          </div>
        </section>

        {/* 包廂管理 */}
        <section className="overflow-hidden rounded-3xl border border-ink/10 bg-white shadow-tile">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 bg-paper px-5 py-3.5">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <LayoutGrid className="h-4 w-4 text-caramel-deep" />
                <h2 className="text-sm font-medium tracking-wide text-ink">包廂管理</h2>
              </div>
              <select
                aria-label="選擇要管理包廂的分店"
                value={selectedBranchId ?? ""}
                onChange={(e) => setSelectedBranchId(e.target.value || null)}
                disabled={Boolean(branchError)}
                className="rounded-xl border border-ink/15 bg-white px-3 py-1.5 text-base sm:text-sm text-ink focus:border-caramel-deep focus:outline-none min-h-11"
              >
                <option value="">選擇分店</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            {selectedBranchId && !branchError && (
              <button type="button" onClick={openAddRoom}
                className="inline-flex items-center gap-1.5 rounded-full bg-caramel-deep px-3 py-1.5 text-sm font-medium text-white hover:bg-caramel-deeper transition-colors">
                <Plus className="h-3.5 w-3.5" /> 新增包廂
              </button>
            )}
          </div>
          <div className="p-4">
          {branchError ? (
            <p className="py-2 text-sm text-brick">請先重試載入分店，再管理包廂。</p>
          ) : !selectedBranchId ? (
            <p className="py-2 text-sm text-ink-soft">請先選擇分店以管理包廂。</p>
          ) : roomState.branchId !== selectedBranchId || roomState.status === "loading" ? (
            <p role="status" className="py-2 text-sm text-ink-soft">正在載入包廂資料…</p>
          ) : roomState.status === "error" ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 py-2 text-sm text-brick">
              <span>包廂載入失敗：{roomState.message}</span>
              <button type="button" className="min-h-11 rounded-full border border-brick/30 bg-white px-3" onClick={() => void loadRooms(selectedBranchId)}>重試包廂</button>
            </div>
          ) : rooms.length === 0 ? (
            <p className="py-2 text-sm text-ink-soft">此分店尚無包廂，請新增。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-ink/10 text-left text-xs font-medium tracking-wide text-ink-soft ">
                    <th className="pb-2.5 pr-3">名稱</th>
                    <th className="pb-2.5 pr-3">類型</th>
                    <th className="pb-2.5 pr-3">人數</th>
                    <th className="pb-2.5 pr-3">平日 / 假日（每小時）</th>
                    <th className="pb-2.5 w-20">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {rooms.map((r, idx) => (
                    <tr key={r.id} className={`border-b border-ink/10 ${idx % 2 === 0 ? "" : "bg-paper"}`}>
                      <td className="py-2.5 pr-3 font-medium text-ink">{r.name}</td>
                      <td className="py-2.5 pr-3 text-ink-soft">{r.type || "—"}</td>
                      <td className="py-2.5 pr-3 text-ink-soft">{r.min_capacity && r.min_capacity < r.capacity ? `${r.min_capacity}–${r.capacity}` : r.capacity} 人</td>
                      <td className="py-2.5 pr-3 text-ink-soft">${Number(r.price_weekday)} / ${Number(r.price_weekend)}</td>
                      <td className="py-2.5">
                        <div className="flex gap-1">
                          <button type="button" onClick={() => openEditRoom(r)} title="編輯" aria-label={`編輯 ${r.name}`}
                            className="flex h-11 w-11 items-center justify-center rounded-full border border-ink/15 text-ink-soft hover:bg-paper-deep transition-colors">
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button type="button" onClick={() => setConfirmDeleteRoomId(r.id)} title="刪除" aria-label={`刪除 ${r.name}`}
                            className="flex h-11 w-11 items-center justify-center rounded-full border border-brick/30 text-brick hover:bg-brick/10 transition-colors">
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          </div>
        </section>

        {/* 包廂租借注意事項 */}
        <section className="overflow-hidden rounded-3xl border border-ink/10 bg-white shadow-tile">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 bg-paper px-5 py-3.5">
            <div className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-caramel-deep" strokeWidth={1.5} />
              <h2 className="text-sm font-medium tracking-wide text-ink">包廂租借注意事項</h2>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={addSection}
                className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 px-3 py-1.5 text-sm text-ink-soft hover:bg-paper-deep transition-colors">
                <Plus className="h-3.5 w-3.5" /> 新增段落
              </button>
              <button type="button" onClick={saveRentalNotes} disabled={notesSaving}
                className="inline-flex items-center gap-1.5 rounded-full bg-caramel-deep px-3 py-1.5 text-sm font-medium text-white hover:bg-caramel-deeper disabled:opacity-50 transition-colors">
                {notesSaving ? "儲存中…" : notesSaved ? "✓ 已儲存" : "儲存"}
              </button>
            </div>
          </div>
          <div className="p-4">
          {rentalNotes.length === 0 ? (
            <p className="py-2 text-sm text-ink-soft">尚無注意事項。點擊「新增段落」開始編輯。</p>
          ) : (
            <div className="space-y-3">
              {rentalNotes.map((section, si) => (
                <div key={si} className="rounded-xl border border-ink/10 bg-paper p-3">
                  <div className="flex items-center gap-2 mb-2.5">
                    <input type="text" value={section.title}
                      onChange={(e) => updateSectionTitle(si, e.target.value)}
                      placeholder="段落標題（例：💰 費用說明）"
                      className="flex-1 rounded-xl border border-ink/15 bg-white px-3 py-1.5 text-base sm:text-sm font-medium text-ink focus:border-caramel-deep focus:outline-none min-h-11"
                    />
                    <button type="button" onClick={() => removeSection(si)} title="刪除此段落"
                      className="rounded-full border border-brick/30 p-1.5 text-brick hover:bg-brick/10 transition-colors">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="space-y-1.5 pl-1">
                    {section.items.map((item, ii) => (
                      <div key={ii} className="flex items-center gap-2">
                        <span className="text-caramel-deep text-sm">•</span>
                        <input type="text" value={item}
                          onChange={(e) => updateSectionItem(si, ii, e.target.value)}
                          placeholder="條目內容"
                          className="flex-1 rounded-xl border border-ink/15 bg-white px-2.5 py-1 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11"
                        />
                        <button type="button" onClick={() => removeSectionItem(si, ii)} title="刪除此條目"
                          className="rounded-full border border-brick/30 p-1 text-brick hover:bg-brick/10 transition-colors">
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    <button type="button" onClick={() => addSectionItem(si)}
                      className="mt-1 text-xs text-caramel-deep hover:text-caramel-deeper transition-colors">
                      + 新增條目
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          </div>
        </section>

        {/* 訂金支付方式 */}
        <section className="overflow-hidden rounded-3xl border border-ink/10 bg-white shadow-tile">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 bg-paper px-5 py-3.5">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-caramel-deep" />
              <h2 className="text-sm font-medium tracking-wide text-ink">訂金支付方式</h2>
            </div>
            <button type="button" onClick={saveDepositInfo} disabled={depositInfoSaving}
              className="inline-flex items-center gap-1.5 rounded-full bg-caramel-deep px-3 py-1.5 text-sm font-medium text-white hover:bg-caramel-deeper disabled:opacity-50 transition-colors">
              {depositInfoSaving ? "儲存中…" : depositInfoSaved ? "✓ 已儲存" : "儲存"}
            </button>
          </div>
          <div className="p-4">
            <p className="mb-2 text-xs text-ink-soft">設定後會顯示在客人填寫訂位表單的最下方，例如：匯款銀行、帳號、戶名等。</p>
            <textarea
              value={depositInfo}
              onChange={(e) => setDepositInfo(e.target.value)}
              rows={4}
              placeholder={"例如：\n訂金請於確認後 3 天內匯款至\n銀行：台灣銀行（004）\n帳號：123-456-789012\n戶名：昇咖啡有限公司"}
              className="w-full rounded-xl border border-ink/15 px-3 py-2 text-base sm:text-sm focus:border-caramel-deep focus:outline-none resize-none"
            />
          </div>
        </section>

        {/* Google 評論邀請 */}
        <section className="overflow-hidden rounded-3xl border border-ink/10 bg-white shadow-tile">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 bg-paper px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Star className="h-4 w-4 text-caramel-deep" />
              <h2 className="text-sm font-medium tracking-wide text-ink">Google 評論邀請</h2>
            </div>
            <button type="button" onClick={saveGoogleReviewUrl} disabled={googleReviewUrlSaving}
              className="inline-flex items-center gap-1.5 rounded-full bg-caramel-deep px-3 py-1.5 text-sm font-medium text-white hover:bg-caramel-deeper disabled:opacity-50 transition-colors">
              {googleReviewUrlSaving ? "儲存中…" : googleReviewUrlSaved ? "✓ 已儲存" : "儲存"}
            </button>
          </div>
          <div className="p-4">
            <p className="mb-2 text-xs text-ink-soft">
              設定後，當訂位在「訂位管理」標記為「已完成」，且客人已綁定 LINE，會自動發送一則感謝訊息附上此連結，邀請客人留下 Google 評論。留空則不會發送。
            </p>
            <input
              type="url"
              value={googleReviewUrl}
              onChange={(e) => setGoogleReviewUrl(e.target.value)}
              placeholder="https://g.page/r/xxxxxxxx/review"
              className="w-full rounded-xl border border-ink/15 px-3 py-2 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11"
            />
          </div>
        </section>

        {/* 公休日設定 */}
        <section className="overflow-hidden rounded-3xl border border-ink/10 bg-white shadow-tile">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 bg-paper px-5 py-3.5">
            <div className="flex items-center gap-2">
              <CalendarX className="h-4 w-4 text-brick" />
              <h2 className="text-sm font-medium tracking-wide text-ink">公休日設定</h2>
            </div>
            <button type="button" onClick={saveClosedDates} disabled={closedDatesSaving}
              className="inline-flex items-center gap-1.5 rounded-full bg-caramel-deep px-3 py-1.5 text-sm font-medium text-white hover:bg-caramel-deeper disabled:opacity-50 transition-colors">
              {closedDatesSaving ? "儲存中…" : closedDatesSaved ? "✓ 已儲存" : "儲存"}
            </button>
          </div>
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-caramel/50 bg-paper-deep px-3 py-2.5">
              <p className="text-sm text-caramel-deeper">
                設定分店：
                <span className="ml-1 font-medium">
                  {reservationBranchId
                    ? branches.find((b) => b.id === reservationBranchId)?.name ?? "—"
                    : "請先選擇分店"}
                </span>
              </p>
              <BranchSwitcher
                branches={branches}
                currentBranchId={reservationBranchId}
                onBranchChange={changeReservationBranch}
                disabled={loading || branches.length === 0}
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={closedDateInput}
                onChange={(e) => setClosedDateInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addClosedDate()}
                className="rounded-xl border border-ink/15 px-3 py-2 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11"
              />
              <button type="button" onClick={addClosedDate} disabled={!closedDateInput}
                className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 px-3 py-2 text-sm text-ink-soft hover:bg-paper-deep disabled:opacity-40 transition-colors">
                <Plus className="h-3.5 w-3.5" /> 新增
              </button>
            </div>
            {closedDates.length === 0 ? (
              <p className="text-sm text-ink-soft">尚無公休日設定。</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {closedDates.map((d) => (
                  <span key={d} className="inline-flex items-center gap-1.5 rounded-full bg-brick/10 border border-brick/30 px-3 py-1 text-sm text-brick">
                    {d}
                    <button type="button" onClick={() => removeClosedDate(d)}
                      className="rounded-full p-0.5 hover:bg-brick/20 transition-colors" aria-label="移除">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* 付款關鍵字設定 */}
        <section className="overflow-hidden rounded-3xl border border-ink/10 bg-white shadow-tile">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 bg-paper px-5 py-3.5">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-leaf" />
              <h2 className="text-sm font-medium tracking-wide text-ink">付款關鍵字設定</h2>
            </div>
            <button type="button" onClick={saveKeywords} disabled={keywordsSaving}
              className="inline-flex items-center gap-1.5 rounded-full bg-caramel-deep px-3 py-1.5 text-sm font-medium text-white hover:bg-caramel-deeper disabled:opacity-50 transition-colors">
              {keywordsSaving ? "儲存中…" : keywordsSaved ? "✓ 已儲存" : "儲存"}
            </button>
          </div>
          <div className="p-4 space-y-3">
            <p className="text-xs text-ink-soft">客人傳送的訊息包含以下任一關鍵字（且非問句），系統會自動標記已付訂金。</p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addKeyword()}
                placeholder="輸入關鍵字後按 Enter 或點新增"
                className="flex-1 rounded-xl border border-ink/15 px-3 py-2 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11"
              />
              <button type="button" onClick={addKeyword} disabled={!keywordInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 px-3 py-2 text-sm text-ink-soft hover:bg-paper-deep disabled:opacity-40 transition-colors">
                <Plus className="h-3.5 w-3.5" /> 新增
              </button>
            </div>
            {paymentKeywords.length === 0 ? (
              <p className="text-sm text-ink-soft">尚無關鍵字設定。</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {paymentKeywords.map((kw) => (
                  <span key={kw} className="inline-flex items-center gap-1.5 rounded-full bg-leaf/10 border border-leaf/30 px-3 py-1 text-sm text-leaf">
                    {kw}
                    <button type="button" onClick={() => removeKeyword(kw)}
                      className="rounded-full p-0.5 hover:bg-leaf/20 transition-colors" aria-label="移除">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>
        </div>
      </AdminShell>

      <AddReservationForm
        branchId={reservationBranchId}
        rooms={roomsForReservations}
        open={addFormOpen && !branchError && reservationRoomState.branchId === reservationBranchId && reservationRoomState.status === "ready"}
        onClose={() => setAddFormOpen(false)}
        onSuccess={(result) => {
          setAddFormOpen(false);
          if (result?.created != null && result.created > 0) {
            showToast(`成功建立 ${result.created} 筆預約！`, "success");
          } else {
            showToast("預約建立成功", "success");
          }
        }}
      />

      <AdminModal
        open={branchFormOpen}
        title={editingBranch ? "編輯分店" : "新增分店"}
        onClose={() => setBranchFormOpen(false)}
        error={modalError}
        icon={<Building2 className="h-4 w-4 text-caramel-deep" />}
      >
        <form onSubmit={submitBranch} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">名稱 *</label>
                <input type="text" required value={branchName} onChange={(e) => setBranchName(e.target.value)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" placeholder="例：嘉義民雄店" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">地址</label>
                <input type="text" value={branchAddress} onChange={(e) => setBranchAddress(e.target.value)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" placeholder="例：嘉義縣民雄鄉..." />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">電話</label>
                <input type="text" value={branchPhone} onChange={(e) => setBranchPhone(e.target.value)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" placeholder="例：05-1234567" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">店員 LINE 群組</label>
                <input type="text" value={branchLineGroupId} onChange={(e) => setBranchLineGroupId(e.target.value)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" placeholder="填入群組代碼（由工程人員提供）" />
                <p className="mt-1 text-xs text-ink-soft">設定後，每晚 8 點會自動把明天的訂位提醒傳到這個群組</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">對客顯示店名</label>
                <input type="text" value={branchDisplayName} onChange={(e) => setBranchDisplayName(e.target.value)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" placeholder="例：昇昇咖啡 (大安店)" />
                <p className="mt-1 text-xs text-ink-soft">繳費通知開頭顯示用；留空則自動以分店名稱組成</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">匯款資訊</label>
                <textarea value={branchPaymentInfo} onChange={(e) => setBranchPaymentInfo(e.target.value)} rows={4} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none" placeholder={"【匯款資訊】\n銀行：台北富邦銀行 (012)\n帳號：8212-00000-8489-6\n戶名：..."} />
                <p className="mt-1 text-xs text-ink-soft">出現在繳費通知中的匯款帳號區塊；留空則改為「請依官網或現場指示付款」</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">LINE Pay 連結</label>
                <input type="text" value={branchLinePayUrl} onChange={(e) => setBranchLinePayUrl(e.target.value)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" placeholder="https://qrcodepay.line.me/..." />
              </div>
              <p className="rounded-xl bg-paper px-3 py-2 text-xs text-ink-soft">以下三項留空＝沿用本頁下方的全站設定；只有這間店不同時才需要填。</p>
              <div>
                <label htmlFor="branch-review-url" className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">此店 Google 評論連結</label>
                <input id="branch-review-url" type="url" value={branchReviewUrl} onChange={(e) => setBranchReviewUrl(e.target.value)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" placeholder="https://g.page/r/..." />
              </div>
              <div>
                <label htmlFor="branch-deposit-info" className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">此店訂金說明（訂位表單顯示）</label>
                <textarea id="branch-deposit-info" value={branchDepositInfo} onChange={(e) => setBranchDepositInfo(e.target.value)} rows={3} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none" />
              </div>
              <div>
                <label htmlFor="branch-rental-notes" className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">此店租借注意事項</label>
                <textarea id="branch-rental-notes" aria-describedby="branch-rental-notes-hint" value={branchRentalNotesText} onChange={(e) => setBranchRentalNotesText(e.target.value)} rows={6} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none" placeholder={"入場規則\n請準時入場\n禁止攜帶外食\n\n取消規則\n訂位前 24 小時可免費取消"} />
                <p id="branch-rental-notes-hint" className="mt-1 text-xs text-ink-soft">每段第一行是標題，下面每行一個項目；段落之間空一行。客人訂位時需勾選同意。</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">開始時間</label>
                  <input type="time" value={branchOpenTime} onChange={(e) => setBranchOpenTime(e.target.value)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">結束時間</label>
                  <input type="time" value={branchCloseTime} onChange={(e) => setBranchCloseTime(e.target.value)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" />
                </div>
              </div>
              <div className="rounded-xl border border-ink/10 p-3">
                <label className="flex items-center gap-2 text-sm font-medium text-ink">
                  <input type="checkbox" checked={branchWeeklyEnabled} onChange={(e) => setBranchWeeklyEnabled(e.target.checked)} className="h-4 w-4" />
                  依星期設定營業時間（不同天不同時間、固定公休）
                </label>
                {branchWeeklyEnabled && (
                  <div className="mt-3 space-y-2" role="group" aria-label="每週營業時間">
                    {branchWeeklyRows.map((row, i) => {
                      const update = (patch: Partial<WeekdayFormRow>) =>
                        setBranchWeeklyRows((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
                      return (
                        <div key={row.key} className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="w-10 font-medium text-ink">{WEEKDAY_LABELS[row.key]}</span>
                          <label className="flex items-center gap-1 text-ink-soft">
                            <input type="checkbox" className="h-5 w-5 accent-caramel-deep" checked={row.closed} onChange={(e) => update({ closed: e.target.checked })} aria-label={`${WEEKDAY_LABELS[row.key]}公休`} />
                            公休
                          </label>
                          <input type="time" value={row.open} disabled={row.closed} onChange={(e) => update({ open: e.target.value })} aria-label={`${WEEKDAY_LABELS[row.key]}開始`} className="rounded-xl border border-ink/15 px-2 py-1.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none disabled:bg-paper-deep disabled:text-ink-soft min-h-11" />
                          <span className="text-ink-soft">–</span>
                          <input type="time" value={row.close} disabled={row.closed} onChange={(e) => update({ close: e.target.value })} aria-label={`${WEEKDAY_LABELS[row.key]}結束`} className="rounded-xl border border-ink/15 px-2 py-1.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none disabled:bg-paper-deep disabled:text-ink-soft min-h-11" />
                        </div>
                      );
                    })}
                    <p className="text-xs text-ink-soft">勾選「公休」的那天，客人不能訂位。</p>
                  </div>
                )}
              </div>
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setBranchFormOpen(false)} className="flex-1 rounded-full border border-ink/15 py-2.5 text-sm text-ink-soft hover:bg-paper-deep transition-colors min-h-11">取消</button>
                <button type="submit" disabled={saving} className="flex-1 rounded-full bg-caramel-deep py-2.5 text-sm font-medium text-white hover:bg-caramel-deeper transition-colors disabled:opacity-60 min-h-11">{saving ? "儲存中…" : "儲存"}</button>
              </div>
            </form>
      </AdminModal>

      <AdminModal
        open={roomFormOpen}
        title={editingRoom ? "編輯包廂" : "新增包廂"}
        onClose={() => setRoomFormOpen(false)}
        error={modalError}
        icon={<LayoutGrid className="h-4 w-4 text-caramel-deep" />}
      >
        <form onSubmit={submitRoom} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">名稱 *</label>
                <input type="text" required value={roomName} onChange={(e) => setRoomName(e.target.value)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" placeholder="例：A包廂、B會議室" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">類型</label>
                <input type="text" value={roomType} onChange={(e) => setRoomType(e.target.value)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" placeholder="例：會議室、一般包廂" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">最少人數 *</label>
                  <input type="number" min={1} required value={roomMinCapacity} onChange={(e) => setRoomMinCapacity(Number(e.target.value) || 1)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">最大人數 *</label>
                  <input type="number" min={1} required value={roomCapacity} onChange={(e) => setRoomCapacity(Number(e.target.value) || 1)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">平日每小時 *</label>
                  <input type="number" min={0} step={1} required value={roomPriceWeekday} onChange={(e) => setRoomPriceWeekday(Number(e.target.value) || 0)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" placeholder="200" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">假日每小時 *</label>
                  <input type="number" min={0} step={1} required value={roomPriceWeekend} onChange={(e) => setRoomPriceWeekend(Number(e.target.value) || 0)} className="w-full rounded-xl border border-ink/15 px-3 py-2.5 text-base sm:text-sm focus:border-caramel-deep focus:outline-none min-h-11" placeholder="300" />
                </div>
              </div>
              <div>
                <label htmlFor="room-photo" className="block text-xs font-medium text-ink-soft mb-1.5 tracking-wide">包廂照片</label>
                {roomImageUrl && !roomImageFile && (
                  <div className="mb-2 flex items-center gap-3">
                    <div className="relative h-16 w-28 overflow-hidden rounded-xl bg-paper-deep">
                      <Image src={roomImageUrl} alt="目前的包廂照片" fill sizes="112px" className="object-cover" />
                    </div>
                    <button type="button" onClick={() => setRoomImageUrl("")} className="text-xs text-brick underline">移除照片</button>
                  </div>
                )}
                <input id="room-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setRoomImageFile(e.target.files?.[0] ?? null)}
                  className="w-full rounded-xl border border-ink/15 px-3 py-2 text-base sm:text-sm min-h-11" />
                <p className="mt-1 text-xs text-ink-soft">JPG、PNG 或 WebP，5 MB 以下。按「儲存」時才會上傳；客人在訂位頁選包廂時會看到。</p>
              </div>
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setRoomFormOpen(false)} className="flex-1 rounded-full border border-ink/15 py-2.5 text-sm text-ink-soft hover:bg-paper-deep transition-colors min-h-11">取消</button>
                <button type="submit" disabled={saving} className="flex-1 rounded-full bg-caramel-deep py-2.5 text-sm font-medium text-white hover:bg-caramel-deeper transition-colors disabled:opacity-60 min-h-11">{saving ? "儲存中…" : "儲存"}</button>
              </div>
            </form>
      </AdminModal>
      <ConfirmDialog
        open={confirmDeleteBranchId !== null}
        title="封存分店"
        message="封存後，客人訂位頁和後台選單都不會再看到這間分店，每日提醒也會停止。包廂、訂位和訂單全部保留，之後可以在「已封存的分店」還原。"
        confirmLabel="封存"
        variant="default"
        onConfirm={() => {
          const id = confirmDeleteBranchId;
          setConfirmDeleteBranchId(null);
          if (id) void setArchived(id, true);
        }}
        onCancel={() => setConfirmDeleteBranchId(null)}
      />
      <ConfirmDialog
        open={confirmDeleteRoomId !== null}
        title="刪除包廂"
        message="確定要刪除此包廂嗎？"
        confirmLabel="刪除"
        variant="danger"
        onConfirm={() => {
          const id = confirmDeleteRoomId;
          setConfirmDeleteRoomId(null);
          if (id) void deleteRoom(id);
        }}
        onCancel={() => setConfirmDeleteRoomId(null)}
      />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
