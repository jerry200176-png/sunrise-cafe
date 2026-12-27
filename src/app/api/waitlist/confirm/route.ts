import { waitlistRetired } from "@/lib/waitlist";

export const GET: (request: Request) => Response = waitlistRetired;
export const POST = GET;
