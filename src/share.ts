import type { RunLogEvent, RunSummary } from './types';

export const BASE_SHARE_URL = 'https://runwaycontrolgame.com';

export interface ChallengeInfo {
  mode: 'daily' | 'stage';
  dailyDateKey?: string;
  stageId?: number;
  targetScore: number;
  fromCallsign: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function cleanFromCallsign(raw: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 12);
}

/**
 * Parse an incoming challenge link such as:
 *   /?daily=2026-12-15&beat=2450&from=ACE
 *   /?stage=7&beat=4120&from=TOWER1
 */
export function parseChallengeFromUrl(search: string, maxStageId = 12): ChallengeInfo | null {
  const params = new URLSearchParams(search);
  const dailyParam = params.get('daily')?.trim() ?? '';
  const stageParam = params.get('stage')?.trim() ?? '';
  const beatRaw = Number.parseInt(params.get('beat') ?? '0', 10);
  const targetScore = Number.isFinite(beatRaw) && beatRaw > 0 ? Math.min(beatRaw, 9_999_999) : 0;
  const fromCallsign = cleanFromCallsign(params.get('from'));

  if (DATE_RE.test(dailyParam)) {
    return {
      mode: 'daily',
      dailyDateKey: dailyParam,
      targetScore,
      fromCallsign,
    };
  }

  const stageId = Number.parseInt(stageParam, 10);
  if (Number.isFinite(stageId) && stageId >= 1 && stageId <= maxStageId) {
    return {
      mode: 'stage',
      stageId,
      targetScore,
      fromCallsign,
    };
  }

  return null;
}

export function buildChallengeUrl(sum: RunSummary, callsign?: string): string {
  const params = new URLSearchParams();
  if (sum.stage.isDaily && sum.stage.dailyDateKey) {
    params.set('daily', sum.stage.dailyDateKey);
  } else {
    params.set('stage', String(sum.stage.id));
  }
  if (sum.score > 0) {
    params.set('beat', String(sum.score));
  }
  const clean = cleanFromCallsign(callsign ?? null);
  if (clean.length >= 2) {
    params.set('from', clean);
  }
  return `${BASE_SHARE_URL}/?${params.toString()}`;
}

type CellKind = RunLogEvent | '_';

function buildGridCells(sum: RunSummary): { cells: CellKind[]; overflow: number; rowLen: number } {
  const base: CellKind[] =
    sum.runLog.length > 0
      ? [...sum.runLog]
      : Array.from({ length: sum.landings }, (_, i) => (i < sum.maydaysSaved ? 'M' : 'L'));

  if (!sum.cleared) {
    const remaining = Math.max(0, sum.stage.targetLandings - sum.landings);
    for (let i = 0; i < remaining; i++) {
      base.push('_');
    }
  }

  const MAX_CELLS = 24;
  let overflow = 0;
  let cells = base;
  if (base.length > MAX_CELLS) {
    overflow = base.length - MAX_CELLS;
    cells = base.slice(0, MAX_CELLS);
  }

  const total = cells.length;
  const rowLen = total <= 10 ? Math.max(5, total) : total <= 14 ? 7 : total <= 16 ? 8 : 10;
  return { cells, overflow, rowLen };
}

const EMOJI_MAP: Record<CellKind, string> = {
  L: '🟩',
  M: '🟨',
  X: '🟥',
  _: '⬛',
};

export function buildShareEmojiRows(sum: RunSummary): string[] {
  const { cells, overflow, rowLen } = buildGridCells(sum);
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += rowLen) {
    const slice = cells.slice(i, i + rowLen).map((c) => EMOJI_MAP[c]).join('');
    rows.push(slice);
  }
  if (overflow > 0 && rows.length > 0) {
    rows[rows.length - 1] += ` +${overflow}`;
  }
  return rows;
}

export function buildShareCardText(
  sum: RunSummary,
  opts?: { callsign?: string; rankText?: string; includeUrl?: boolean }
): string {
  const header =
    sum.stage.isDaily && sum.stage.dailyDateKey
      ? `RUNWAY CONTROL · Daily Ops ${sum.stage.dailyDateKey}`
      : `RUNWAY CONTROL · Stage ${sum.stage.id} (${sum.stage.name})`;

  const stars = '★'.repeat(sum.stars) + '☆'.repeat(3 - sum.stars);
  const rankPart = opts?.rankText ? ` · ${opts.rankText}` : '';
  const statusLine = sum.cleared
    ? `${stars} · ${sum.score.toLocaleString()} pts · ${sum.landings}/${sum.stage.targetLandings} landed${rankPart}`
    : `Shift ended · ${sum.score.toLocaleString()} pts · ${sum.landings}/${sum.stage.targetLandings} landed${rankPart}`;

  const grid = buildShareEmojiRows(sum).join('\n');
  const lines = [header, statusLine, grid];

  if (opts?.includeUrl !== false) {
    const url = buildChallengeUrl(sum, opts?.callsign);
    lines.push(`Beat my shift: ${url}`);
  }
  return lines.join('\n');
}

export function renderSharePreviewHtml(sum: RunSummary, rankText?: string): string {
  const { cells, overflow, rowLen } = buildGridCells(sum);
  const rowsHtml: string[] = [];
  for (let i = 0; i < cells.length; i += rowLen) {
    const rowCells = cells
      .slice(i, i + rowLen)
      .map((c) => {
        const cls =
          c === 'L' ? 'pip-land' : c === 'M' ? 'pip-mayday' : c === 'X' ? 'pip-miss' : 'pip-empty';
        return `<span class="log-pip ${cls}"></span>`;
      })
      .join('');
    rowsHtml.push(`<div class="log-row">${rowCells}</div>`);
  }

  const label =
    sum.stage.isDaily && sum.stage.dailyDateKey
      ? `DAILY OPS · ${sum.stage.dailyDateKey}`
      : `STAGE ${sum.stage.id} · ${sum.stage.name.toUpperCase()}`;

  const metaParts = [`${sum.landings}/${sum.stage.targetLandings} landed`];
  if (sum.maydaysSaved > 0) metaParts.push(`${sum.maydaysSaved} mayday`);
  if (rankText) metaParts.push(rankText);
  if (overflow > 0) metaParts.push(`+${overflow} more`);

  return `
    <div class="share-preview-head">
      <span class="share-preview-title">${label}</span>
      <span class="share-preview-meta">${metaParts.join(' · ')}</span>
    </div>
    <div class="log-grid" aria-label="Shift flight log">${rowsHtml.join('')}</div>
    <div class="share-preview-legend">
      <span><i class="log-pip pip-land"></i>Landed</span>
      <span><i class="log-pip pip-mayday"></i>Mayday</span>
      <span><i class="log-pip pip-miss"></i>Incident</span>
    </div>
  `;
}

export function challengeMatchesStage(ch: ChallengeInfo, sum: RunSummary): boolean {
  if (ch.mode === 'daily') {
    return Boolean(sum.stage.isDaily && sum.stage.dailyDateKey === ch.dailyDateKey);
  }
  return !sum.stage.isDaily && sum.stage.id === ch.stageId;
}
