// GET /api/wris/me — 返回当前 wris.me 登录用户（服务端本地验签，不请求认证服务）
import { NextResponse } from "next/server";
import { getWrisUser } from "@/lib/wris-auth";

export const runtime = "nodejs";

const AUTH_ORIGIN = "https://auth.wris.me";

// 已知第三方头像源 → 改写成 auth.wris.me 代理地址，浏览器不直连 google/github。
const AVATAR_HOSTS = new Set([
  "avatars.githubusercontent.com",
  "avatars0.githubusercontent.com",
  "avatars1.githubusercontent.com",
  "avatars2.githubusercontent.com",
  "avatars3.githubusercontent.com",
  "lh3.googleusercontent.com",
  "lh4.googleusercontent.com",
  "lh5.googleusercontent.com",
  "lh6.googleusercontent.com",
]);

function proxyAvatar(avatar: string | null): string | null {
  if (!avatar) return null;
  try {
    const u = new URL(avatar);
    if (u.protocol === "https:" && !u.username && !u.password && !u.port && AVATAR_HOSTS.has(u.hostname)) {
      return `${AUTH_ORIGIN}/api/avatar?u=${encodeURIComponent(avatar)}`;
    }
  } catch {
    /* 非 URL，原样返回 */
  }
  return avatar;
}

export async function GET(request: Request) {
  const user = getWrisUser(request.headers.get("cookie"));
  const safe = user ? { ...user, avatar: proxyAvatar(user.avatar) } : null;
  return NextResponse.json({ user: safe }, { headers: { "Cache-Control": "no-store" } });
}

