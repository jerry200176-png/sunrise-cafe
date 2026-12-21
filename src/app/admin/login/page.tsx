"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, Lock } from "lucide-react";

export default function AdminLoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (data.ok) {
        router.push("/admin");
        router.refresh();
      } else {
        setError(data.error || "密碼錯誤");
      }
    } catch {
      setError("連線失敗，請稍後再試");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-paper bg-morning px-4">
      <div className="w-full max-w-sm">
        <div className="overflow-hidden rounded-3xl border border-ink/10 bg-white shadow-card">
          <div className="border-b border-ink/10 bg-paper px-6 pb-5 pt-7 text-center">
            <div className="relative mx-auto h-14 w-14 overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-sm">
              <Image src="/logo.webp" alt="昇咖啡" fill className="object-contain p-1" priority />
            </div>
            <h1 className="mt-4 font-serif text-xl font-medium tracking-tight text-ink">後台登入</h1>
            <p className="mt-1 text-sm text-ink-soft">昇咖啡營運中樞</p>
          </div>
          <form onSubmit={handleSubmit} className="space-y-4 px-6 py-6">
            <div>
              <label htmlFor="admin-password" className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-ink">
                <Lock className="h-3.5 w-3.5 text-caramel-deep" strokeWidth={1.5} />
                密碼
              </label>
              <input
                id="admin-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="請輸入後台密碼"
                className="min-h-11 w-full rounded-xl border border-ink/15 bg-white px-4 py-3 text-base text-ink placeholder-ink-soft transition-[border-color,box-shadow] duration-200 focus:border-caramel-deep focus:outline-none focus:ring-2 focus:ring-caramel/30 sm:text-sm"
                autoComplete="current-password"
                required
              />
            </div>
            {error && (
              <p className="rounded-xl border border-brick/30 bg-brick/10 px-3 py-2 text-sm text-brick" role="alert">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={loading}
              className="min-h-11 w-full rounded-full bg-caramel-deep py-3 font-medium text-white shadow-cta transition-[background-color,transform] duration-200 hover:bg-caramel-deeper active:scale-[0.99] disabled:opacity-50"
            >
              {loading ? "驗證中…" : "登入"}
            </button>
          </form>
        </div>
        <Link
          href="/"
          className="mt-5 flex min-h-11 items-center justify-center gap-2 rounded-full text-sm text-ink-soft transition-[color,background-color] duration-200 hover:bg-white/70 hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden /> 返回首頁
        </Link>
      </div>
    </main>
  );
}
