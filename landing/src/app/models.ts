export type DayStatus = 'done' | 'min' | 'miss' | null;

export interface CheckinComment {
  day: number;
  status: Exclude<DayStatus, null>;
  text: string;
  at: string; // ISO-дата останньої зміни
}

export interface Participant {
  id: number;
  name: string;
  habit: string;
  minimum: string;
  why?: string;
  /** 30 значень: статус кожного дня (null — відмітки немає) */
  days: DayStatus[];
  /** Особистий перший день у потоці (хто приєднався пізніше — % рахується від нього). Немає — 1 */
  startDay?: number;
  /** 30 значень: коли людина вперше відмітила цей день (ISO), null — немає відмітки */
  times?: (string | null)[];
  /** Повні тексти відміток, новіші зверху */
  comments?: CheckinComment[];
  /** Підсумок завершеного потоку (записує бот при закритті) */
  result?: { days: number; finished: boolean };
}

export interface StreamInfo {
  id: number;
  name: string;
  status: 'active' | 'closed';
  startDate: string | null;
}

/** Те саме правило, що в боті (server/streams.js finishRule): 80% своїх днів, якщо в потоці ≥ 14 днів */
export function finishRule(startDay: number, total = 30): { span: number; need: number | null } {
  const span = total - Math.max(1, startDay) + 1;
  return { span, need: span >= 14 ? Math.ceil((span * 4) / 5) : null };
}

/** Значок підсумку для завершеного потоку: 💎 усі свої дні, 🏆 пройшов; не пройшов — нічого */
export function finishBadge(p: Participant): { icon: string; text: string; full: string } | null {
  if (!p.result?.finished) return null;
  const { span } = finishRule(p.startDay ?? 1);
  const perfect = p.result.days >= span;
  return { icon: perfect ? '💎' : '🏆', text: `${p.result.days}/${span}`, full: perfect ? 'Усі дні без пропуску' : 'Потік пройдено' };
}

export const STATUS_ICON: Record<Exclude<DayStatus, null>, string> = { done: '✅', min: '🟨', miss: '❌' };

export interface ChallengeInfo {
  startDate: string | null; // 2026-11-10
  currentDay: number;       // 0 — ще не почався, 1..30, 31 — завершено
  totalDays: number;
}

export interface ParticipantsResponse {
  challenge: ChallengeInfo;
  participants: Participant[];
  /** Який потік показано і список усіх (для перемикача) */
  stream?: StreamInfo;
  streams?: StreamInfo[];
}

/** Поточна серія днів поспіль (✅ або 🟨), рахуючи від останнього дня з відміткою */
export function currentStreak(p: Participant, uptoDay: number): number {
  let streak = 0;
  for (let i = Math.min(uptoDay, p.days.length) - 1; i >= 0; i--) {
    const s = p.days[i];
    if (s === 'done' || s === 'min') streak++;
    else if (s === null && i === uptoDay - 1) continue; // сьогодні ще може відмітитись
    else break;
  }
  return streak;
}

/** % виконано — від особистого першого дня учасника (для тих, хто прийшов на старт, це 1-й день) */
export function completion(p: Participant, uptoDay: number): number {
  const from = Math.max(1, p.startDay ?? 1);
  const n = Math.max(1, Math.min(uptoDay, p.days.length) - from + 1);
  const ok = p.days.slice(from - 1, from - 1 + n).filter((s) => s === 'done' || s === 'min').length;
  return Math.round((ok / n) * 100);
}

/** «з 11-го дня» — лише для тих, хто приєднався посеред потоку */
export const lateLabel = (p: Participant) => ((p.startDay ?? 1) > 1 ? `з ${p.startDay}-го дня` : '');

/** Прибирає повтор «День 5 ✅ —» на початку коментаря (спільна з ботом функція) */
export { cleanText } from '../../shared/rewards.js';

/** 1 день, 2 дні, 5 днів */
export function daysWord(n: number): string {
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return 'день';
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return 'дні';
  return 'днів';
}
