"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useLocale } from "@/lib/i18n/LocaleContext";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { clearRetiredWaitlistDraft } from "@/lib/waitlist-offer";

export default function WaitlistClosed() {
  useEffect(clearRetiredWaitlistDraft, []);
  const { t } = useLocale();
  return (
    <div className="min-h-screen bg-amber-50 px-4 py-8">
      <div className="mx-auto max-w-md">
        <div className="mb-6 flex justify-end"><LanguageSwitcher /></div>
        <div className="rounded-2xl bg-white p-6 text-center shadow-sm">
          <p className="text-base text-gray-800">{t("waitlist.closed")}</p>
          <Link href="/book" prefetch={false} referrerPolicy="no-referrer" className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-amber-600 px-5 text-sm font-semibold text-white hover:bg-amber-700">
            <ArrowLeft size={16} /> {t("waitlist.closedBack")}
          </Link>
        </div>
      </div>
    </div>
  );
}
