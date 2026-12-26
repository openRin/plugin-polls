const TEXT_ENCODER = new TextEncoder();

export interface ExtractClientIpOptions {
  readonly trustForwardedFor?: boolean;
}

export async function computePollVoterHash(
  ip: string,
  ua: string,
  pollId: number,
  salt?: string,
): Promise<string> {
  const customSalt = salt?.trim();
  const payload = customSalt
    ? `${ip}|${ua}|${pollId}|rin-polls:${customSalt}`
    : `${ip}|${ua}|${pollId}|rin-polls`;
  const digest = await crypto.subtle.digest("SHA-256", TEXT_ENCODER.encode(payload));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

export function extractClientIp(
  headers: {
    get?: (name: string) => string | null | undefined;
  },
  options?: ExtractClientIpOptions,
): string {
  const cfIp = headers.get?.("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  if (options?.trustForwardedFor) {
    const forwarded = headers.get?.("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
  }
  return "anon";
}
