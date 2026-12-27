// #685. Old links and clients may outlive the form. Never parse their payloads.
export function waitlistRetired(): Response {
  return Response.json(
    { error: "候補服務已停止，請回到訂位頁重新選擇時段。" },
    {
      status: 410,
      headers: {
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex",
      },
    }
  );
}
