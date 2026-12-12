import type { LeaderboardBoard, LeaderboardEntry, LeaderboardSubmitResult } from './types';

export const LEADERBOARD_API_URL = 'https://api.runwaycontrolgame.com';

export function sanitizeCallsign(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 12);
}

export async function fetchLeaderboard(
  board: LeaderboardBoard,
  dateKey?: string
): Promise<{ entries: LeaderboardEntry[]; online: boolean }> {
  try {
    const params = new URLSearchParams({ board });
    if (board === 'daily' && dateKey) params.set('date', dateKey);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${LEADERBOARD_API_URL}/leaderboard?${params.toString()}`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) return { entries: [], online: false };
    const data = (await res.json()) as { entries?: LeaderboardEntry[] };
    return { entries: Array.isArray(data.entries) ? data.entries : [], online: true };
  } catch {
    return { entries: [], online: false };
  }
}

export async function submitLeaderboardScore(payload: {
  callsign: string;
  score: number;
  landings: number;
  stageId: number;
  stageName: string;
  isDaily: boolean;
  dateKey?: string;
}): Promise<LeaderboardSubmitResult> {
  const clean = sanitizeCallsign(payload.callsign);
  if (clean.length < 3) {
    return { ok: false, error: 'Use 3–12 letters or numbers.' };
  }
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${LEADERBOARD_API_URL}/score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, callsign: clean }),
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    const data = (await res.json()) as LeaderboardSubmitResult;
    if (!res.ok) {
      return { ok: false, error: data.error ?? 'Could not submit score.' };
    }
    return data;
  } catch {
    return { ok: false, error: 'Leaderboard offline — try again in a moment.' };
  }
}
