import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, ChevronDown, MapPin, Sunrise } from "lucide-react";
import { BOOKING_ORIGIN, MAIN_SITE, MEETING_PHOTO, pageMetadata, publicPages } from "@/lib/public-site";
import { loadRoomGuide, type RoomGuide } from "@/lib/room-guide";

export const dynamic = "force-dynamic";
export const metadata = pageMetadata("/guide");

const questions = [
  ["想投影簡報，該訂哪一間？", "大安店的會議室有大螢幕、Wi-Fi 和插座。若要連接自己的電腦，建議事先向門市確認接頭與轉接設備。"],
  ["週五晚上算週末嗎？", "週五晚上仍按平日費率計算。以台北時間為準，週一至週五為平日，週六與週日為週末。送出前請再次核對時段和總額。"],
  ["怎麼知道還有沒有空位？", "點選「查看可訂時段」，選擇日期和空間，就能看到當天還能預約的時間。還沒決定日期，也可以先看菜單。"],
  ["已經訂好了，要去哪裡查？", "點選「查詢我的訂位」，輸入訂位時的電話與訂位代號。若忘了代號，查詢頁也提供找回方式。"],
] as const;

function guideJsonLd() {
  const url = BOOKING_ORIGIN + "/guide";
  const publisher = { "@type": "Organization", "@id": MAIN_SITE + "/#organization", name: "昇咖啡", url: MAIN_SITE };
  return JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article", "@id": url + "#article", headline: publicPages["/guide"].title,
        description: publicPages["/guide"].description, url, inLanguage: "zh-TW",
        image: BOOKING_ORIGIN + MEETING_PHOTO, author: publisher, publisher,
        about: { "@type": "Service", name: "昇咖啡大安店包廂與會議室租借", url: BOOKING_ORIGIN + "/book", provider: publisher },
      },
      {
        "@type": "BreadcrumbList", itemListElement: [
          { "@type": "ListItem", position: 1, name: "昇咖啡大安店", item: BOOKING_ORIGIN + "/" },
          { "@type": "ListItem", position: 2, name: "包廂與會議室租借指南", item: url },
        ],
      },
      {
        "@type": "FAQPage", "@id": url + "#faq",
        mainEntity: questions.map(([name, text]) => ({
          "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text },
        })),
      },
    ],
  }).replace(/</g, "\\u003c");
}

function Rates({ guide }: { guide: RoomGuide | null }) {
  if (!guide) {
    return (
      <p className="border-y border-latte py-6 leading-7 text-ink-soft">
        暫時讀不到完整價目。請到
        <Link href="/book" className="mx-1 font-semibold underline underline-offset-4">訂位頁</Link>
        選擇日期與空間，確認人數與當天費用。
      </p>
    );
  }
  return (
    <table className="w-full table-fixed text-left text-sm tabular-nums sm:text-base">
      <caption className="sr-only">大安店各空間可容納人數與每小時費率，單位為新台幣</caption>
      <thead className="border-y border-ink/20 text-ink-soft">
        <tr>
          <th scope="col" className="w-[30%] py-3 font-medium">空間</th>
          <th scope="col" className="w-[24%] font-medium">人數</th>
          <th scope="col" className="text-right font-medium">平日</th>
          <th scope="col" className="text-right font-medium">週末</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-ink/10 border-b border-ink/20">
        {guide.rates.map((rate) => (
          <tr key={rate.name}>
            <th scope="row" className="break-words py-3.5 pr-1 font-semibold">{rate.name}</th>
            <td>{rate.min === rate.max ? rate.max : `${rate.min}–${rate.max}`} 人</td>
            <td className="break-words text-right">{rate.weekday.toLocaleString("zh-TW")} 元</td>
            <td className="break-words text-right">{rate.weekend.toLocaleString("zh-TW")} 元</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function GuidePage() {
  const guide = await loadRoomGuide();
  const rooms = guide?.rates.filter((room) => /^包廂\s*\d+$/.test(room.name)) ?? [];
  const small = rooms[0];
  const meeting = guide?.rates.find((room) => room.name === "會議室");
  const uniform = small && rooms.every((room) => room.min === small.min && room.max === small.max &&
    room.weekday === small.weekday && room.weekend === small.weekend);
  return (
    <main className="mx-auto max-w-6xl px-5 pb-12 text-ink sm:px-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: guideJsonLd() }} />
      <nav aria-label="頁面導覽" className="flex items-center justify-between gap-2 border-b border-ink/15 py-3 sm:py-5">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 font-serif text-lg font-semibold">
          <Sunrise className="h-6 w-6 text-caramel-deep" aria-hidden />昇咖啡大安店
        </Link>
        <Link href="/book/query" className="inline-flex min-h-11 items-center gap-1 text-sm text-ink-soft underline underline-offset-4">
          查詢我的訂位
        </Link>
      </nav>
      <article>
        <header className="grid items-center gap-7 py-8 sm:py-12 lg:grid-cols-[.94fr_1.06fr] lg:gap-12">
          <div>
            <p className="mb-3 text-xs font-semibold tracking-[0.2em] text-caramel-deep" lang="en">SUNRISE CAFE　/　DA’AN</p>
            <h1 className="font-serif text-[clamp(1.8rem,7.5vw,3.35rem)] font-semibold leading-[1.28] tracking-wide">
              包廂與會議室<br />租借指南
            </h1>
            <p className="mt-4 max-w-lg text-pretty leading-7 text-ink-soft">
              {uniform && meeting ? (
                <>
                  小包廂最多 {small.max} 人，每小時 <span className="whitespace-nowrap">{Math.min(small.weekday, small.weekend)} 元起。</span><br />
                  會議室最多 {meeting.max} 人，每小時 <span className="whitespace-nowrap">{Math.min(meeting.weekday, meeting.weekend)} 元起。</span>
                </>
              ) : "在台北大安區找聚會或討論的空間？先了解包廂與會議室的設備，再選適合的時段。"}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
              <Link href="/book" className="inline-flex min-h-12 items-center gap-4 rounded-full bg-ink px-5 font-medium text-paper hover:bg-ink-soft">
                查看可訂時段 <ArrowRight size={18} aria-hidden />
              </Link>
              <a href="#rates" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-ink-soft underline underline-offset-4">比較費率</a>
            </div>
          </div>
          <figure>
            <Image src={MEETING_PHOTO} width={1440} height={900} alt="大安店會議室的大螢幕、木質長桌和靠窗座位"
              sizes="(min-width: 1152px) 540px, (min-width: 1024px) 48vw, 94vw" priority
              className="aspect-[16/9] w-full rounded-2xl object-cover lg:aspect-[4/3]" />
            <figcaption className="mt-2 text-sm text-ink-soft">大安店會議室，備有大螢幕、Wi-Fi 與插座。</figcaption>
          </figure>
        </header>

        <div className="grid gap-10 border-t border-ink/15 pt-8 lg:grid-cols-[1.2fr_1fr] lg:gap-16">
          <section id="rates" className="scroll-mt-5">
            <h2 className="font-serif text-2xl font-semibold">人數與每小時費率</h2>
            <p className="mb-5 mt-2 text-sm leading-6 text-ink-soft">每間以新台幣計價，週六、日適用週末費率。</p>
            <Rates guide={guide} />
            <p className="mt-4 text-sm leading-6 text-ink-soft">可訂時段與總費用以訂位頁所選日期、時間為準。</p>
            {guide && (
              <a className="mt-3 flex min-h-11 items-center gap-2 text-sm font-medium underline underline-offset-4" href={MAIN_SITE + "/store"}>
                <MapPin size={18} className="shrink-0" aria-hidden />{guide.address}<ArrowUpRight size={16} className="shrink-0" aria-hidden />
              </a>
            )}
          </section>
          <section id="faq">
            <h2 className="mb-4 font-serif text-2xl font-semibold">訂位常見問題</h2>
            {questions.map(([question, answer], index) => (
              <details key={question} open={index === 0} className="group border-b border-ink/15">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 py-3 font-medium [&::-webkit-details-marker]:hidden">
                  {question}<ChevronDown className="shrink-0 group-open:rotate-180" size={18} aria-hidden />
                </summary>
                <p className="pb-5 text-pretty leading-7 text-ink-soft">{answer}</p>
              </details>
            ))}
            <div className="mt-6 flex flex-wrap gap-x-7 font-medium">
              <Link href="/book" className="inline-flex min-h-11 items-center gap-2 underline underline-offset-4">我要訂位 <ArrowRight size={16} aria-hidden /></Link>
              <Link href="/menu" className="inline-flex min-h-11 items-center gap-2 underline underline-offset-4">先看菜單 <ArrowRight size={16} aria-hidden /></Link>
            </div>
          </section>
        </div>
        <footer className="mt-12 flex flex-wrap items-center justify-between gap-2 border-t border-ink/15 pt-4 text-sm text-ink-soft">
          <span>內容來源　昇咖啡大安店</span>
          <a href={MAIN_SITE + "/store"} className="inline-flex min-h-11 items-center gap-1 underline underline-offset-4">官網門市資訊 <ArrowUpRight size={16} aria-hidden /></a>
        </footer>
      </article>
    </main>
  );
}
