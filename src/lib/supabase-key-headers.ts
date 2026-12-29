/**
 * Supabase 請求的金鑰標頭。
 * 新式金鑰（sb_secret_／sb_publishable_）不是 JWT，不可放進 `Authorization: Bearer`；
 * 舊式金鑰（eyJ 開頭的 JWT）維持原本兩個標頭都送。
 * 傳入 userJwt 時（客人登入後的請求）一律用使用者自己的 JWT 當 Bearer。
 */
export function supabaseKeyHeaders(key: string, userJwt?: string): Record<string, string> {
  const headers: Record<string, string> = { apikey: key };
  if (userJwt) headers.Authorization = `Bearer ${userJwt}`;
  else if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  return headers;
}
