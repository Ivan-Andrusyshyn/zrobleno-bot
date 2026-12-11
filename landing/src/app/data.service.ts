import { Injectable, computed, inject, isDevMode, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { API_BASE, USE_DEMO } from './config';
import { DayStatus, Participant, ParticipantsResponse, StreamInfo, finishRule } from './models';

@Injectable({ providedIn: 'root' })
export class DataService {
  private http = inject(HttpClient);

  readonly data = signal<ParticipantsResponse | null>(null);
  readonly error = signal<string | null>(null);
  readonly isDemo = signal(false);

  readonly participants = computed(() => this.data()?.participants ?? []);
  readonly challenge = computed(() => this.data()?.challenge ?? { startDate: null, currentDay: 0, totalDays: 30 });
  /** Потік, який зараз показано, і всі потоки (для перемикача) */
  readonly stream = computed<StreamInfo | null>(() => this.data()?.stream ?? null);
  readonly streams = computed<StreamInfo[]>(() => this.data()?.streams ?? []);
  readonly closed = computed(() => this.stream()?.status === 'closed');
  readonly loading = signal(false);

  private router = inject(Router);
  private defaultId: number | null = null;

  /** ?s=ID в адресі — архівний потік; без нього — той, що сайт показує за замовчуванням */
  private urlStream(): number | null {
    if (typeof location === 'undefined') return null;
    return Number(new URLSearchParams(location.search).get('s')) || null;
  }

  async load(sid: number | null = this.urlStream()): Promise<void> {
    const demoParam = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo');
    if (USE_DEMO || isDevMode() || demoParam) {
      this.isDemo.set(true);
      this.data.set(demoData(sid));
      this.defaultId ??= demoData(null).stream!.id;
      return;
    }
    this.loading.set(true);
    try {
      const q = sid ? `?stream=${sid}` : '';
      const r = await firstValueFrom(this.http.get<ParticipantsResponse>(`${API_BASE}/api/participants${q}`));
      this.data.set(r);
      this.error.set(null);
      if (!sid) this.defaultId = r.stream?.id ?? null;
    } catch {
      this.error.set('Не вдалося завантажити дані. Спробуй оновити сторінку.');
    } finally {
      this.loading.set(false);
    }
  }

  /** Перемкнути потік: оновлюємо адресу (?s=) і дані */
  async select(id: number) {
    if (id === this.stream()?.id) return;
    const s = id === this.defaultId ? null : id;
    await this.router.navigate([], { queryParams: { s }, queryParamsHandling: 'merge', replaceUrl: true });
    await this.load(s ?? (this.defaultId === id ? null : id));
  }

  byId(id: number): Participant | undefined {
    return this.participants().find((p) => p.id === id);
  }
}

const DEMO_STREAMS: StreamInfo[] = [
  { id: 2, name: 'Грудень 2026', status: 'active', startDate: '2026-12-14' },
  { id: 1, name: 'Листопад 2026', status: 'closed', startDate: '2026-11-10' },
];

/** Тестові дані: ?demo — потік, що йде; ?demo&s=1 — завершений потік з результатами */
function demoData(sid: number | null = null): ParticipantsResponse {
  const closed = sid === 1;
  const currentDay = closed ? 31 : 12;
  const people: [string, string, string][] = [
    ['Олена К.', 'Читання', '1 сторінка'],
    ['Андрій М.', 'Присідання', '5 присідань'],
    ['Марта Л.', 'Англійська', '2 хвилини Duolingo'],
    ['Іван А.', 'Програмування', '15 хвилин коду'],
    ['Софія Т.', 'Вода', '1 склянка зранку'],
    ['Дмитро Р.', 'Медитація', '1 хвилина дихання'],
    ['Юлія П.', 'Біг', '10 хвилин ходьби'],
    ['Максим Г.', 'Без соцмереж до 12:00', 'до 10:00'],
  ];
  const texts: Record<string, string[]> = {
    done: ['Зроблено, навіть раніше, ніж планувалося 💪', 'Пішло легко, вже входить у звичку', 'Зранку, поки всі спали', 'Зроблено плюс трохи більше'],
    min: ['Важкий день, але мінімум зроблено', 'Лише мінімум — і це теж рахується', 'Сил не було, але не пропускаю'],
    miss: ['Пропуск, захворіла дитина. Завтра повертаюсь', 'Не вийшло, але двічі поспіль не пропущу'],
  };
  const seq: DayStatus[] = ['done', 'done', 'min', 'done', 'miss', 'done', 'done', 'min', 'done', 'done', 'done', null];
  const r: ParticipantsResponse = {
    challenge: { startDate: closed ? '2026-11-10' : '2026-12-14', currentDay, totalDays: 30 },
    stream: DEMO_STREAMS[closed ? 1 : 0],
    streams: DEMO_STREAMS,
    participants: people.map(([name, habit, minimum], i) => {
      const days = Array.from({ length: 30 }, (_, d): DayStatus =>
        d >= currentDay ? null : seq[(d + i * 3) % seq.length] ?? null);
      const comments = days
        .map((s, d) => s && { day: d + 1, status: s, at: new Date(Date.UTC(2026, 10, 10 + d, 18)).toISOString(),
          text: `День ${d + 1} ${s === 'done' ? '✅' : s === 'min' ? '🟨' : '❌'} — ${texts[s][(d + i) % texts[s].length]}` })
        .filter((c): c is NonNullable<typeof c> => !!c)
        .reverse();
      // демо-час відмітки: хтось жайворонок, хтось сова, решта ввечері
      const hourUtc = [5, 21, 16, 6, 16, 21, 15, 16][i % 8];
      const times = days.map((s, d) => s && new Date(Date.UTC(2026, 10, 10 + d, hourUtc, (i * 7 + d * 3) % 60)).toISOString());
      // демо: останній учасник приєднався пізніше — з 6-го дня
      const startDay = i === people.length - 1 ? 6 : 1;
      if (startDay > 1) for (let d = 0; d < startDay - 1; d++) { days[d] = null; times[d] = null; }
      // демо завершеного потоку: двоє — без жодного пропуску
      if (closed && i < 2) for (let d = startDay - 1; d < 30; d++) days[d] = d % 4 === 1 ? 'min' : 'done';
      const p: Participant = { id: i + 1, name, habit, minimum, days, times, comments: startDay > 1 ? comments.filter((c) => c.day >= startDay) : comments, startDay };
      if (closed) {
        const ok = days.filter((x) => x === 'done' || x === 'min').length;
        const { need } = finishRule(startDay);
        p.result = { days: ok, finished: need !== null && ok >= need };
      }
      return p;
    }),
  };
  return r;
}
