import { submitPrayerResponse } from "@/lib/submit-prayer-response";

export function POST(request) {
  return submitPrayerResponse(request);
}
