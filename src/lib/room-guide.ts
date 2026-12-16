import { fetchPublicBranches, fetchRooms } from "@/lib/supabase-fetch";

type Rate = { name: string; min: number; max: number; weekday: number; weekend: number };
export type RoomGuide = { address: string; rates: Rate[] };

function isRecord(row: unknown): row is Record<string, unknown> {
  return typeof row === "object" && row !== null && !Array.isArray(row);
}

function isPositiveInt(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0;
}

function readRate(row: unknown, branchId: string): Rate | null {
  if (!isRecord(row) || row.branch_id !== branchId) return null;
  const { name, min_capacity: min, capacity: max, price_weekday: weekday, price_weekend: weekend } = row;
  if (typeof name !== "string" || !name.trim() || !isPositiveInt(min) || !isPositiveInt(max) ||
    min > max || !isPositiveInt(weekday) || !isPositiveInt(weekend)) return null;
  return { name: name.trim(), min, max, weekday, weekend };
}

// This guide describes one physical location. Never assume the first result is that store.
export async function loadRoomGuide(): Promise<RoomGuide | null> {
  try {
    const signal = AbortSignal.timeout(4000);
    const stores = (await fetchPublicBranches(signal)).filter(isRecord).filter((row) =>
      typeof row.name === "string" && row.name.replace(/\s/g, "") === "昇咖啡大安店"
    );
    if (stores.length !== 1) return null;
    const { id, address } = stores[0];
    if (typeof id !== "string" || !id.trim() || typeof address !== "string" ||
      !/^[臺台]北市大安區/.test(address.replace(/\s/g, ""))) return null;

    const rooms = await fetchRooms(id, signal);
    const rates: Rate[] = [];
    for (const room of rooms) {
      const rate = readRate(room, id);
      if (!rate || rates.some((r) => r.name === rate.name)) return null;
      rates.push(rate);
    }
    return rates.length ? { address: address.trim(), rates } : null;
  } catch {
    // A missing or delayed catalogue should never block access to the public booking form.
    return null;
  }
}
