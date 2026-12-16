import { pageMetadata } from "@/lib/public-site";

export const metadata = pageMetadata("/menu");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
