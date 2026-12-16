import type { Metadata } from "next";

// These routes can contain booking-specific links. Never advertise them as the public booking form.
export const metadata: Metadata = {
  title: "訂位服務｜昇咖啡大安店",
  description: null,
  alternates: null,
  openGraph: null,
  twitter: null,
  robots: { index: false },
};

export default function PrivateBookingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
