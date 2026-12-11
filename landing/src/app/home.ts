import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DataService } from './data.service';
import { DayGrid } from './day-grid';
import { Rules } from './rules';
import { GroupProgress } from './group-progress';
import { BONUS, firstOfDayCounts, rewardsOf } from './rewards-logic';
import { STATUS_ICON, cleanText, completion, currentStreak, daysWord, finishBadge, finishRule, lateLabel } from './models';

@Component({
  selector: 'app-home',
  imports: [RouterLink, DayGrid, Rules, GroupProgress],
  template: `
    <section class="hero">
      <img class="logo" src="/bear.png" alt="" width="104" height="104" />
      <h1>Дисципліна · Звички</h1>
      <span class="pill">30 днів челендж</span>
      <p class="lead">Потроху, але щодня.</p>
    </section>

    @if (data.streams().length > 1) {
      <nav class="streams" aria-label="Потоки">
        @for (s of data.streams(); track s.id) {
          <button type="button" class="chip" [class.on]="s.id === data.stream()?.id" [attr.aria-pressed]="s.id === data.stream()?.id" (click)="data.select(s.id)">
            {{ s.name }}<small>{{ streamMark(s) }}</small>
          </button>
        }
      </nav>
    }

    @if (data.closed() && finish(); as f) {
      <section class="final" aria-label="Підсумок потоку">
        <h2>🏁 «{{ data.stream()?.name }}» завершено</h2>
        <p class="final-n">Пройшли <b>{{ f.passed.length }}</b> з {{ f.total }}@if (f.perfect) { · без жодного пропуску — {{ f.perfect }}}</p>
        @if (f.passed.length) {
          <ul class="finishers">
            @for (x of f.passed; track x.id) {
              <li><a [routerLink]="['/p', x.id]" queryParamsHandling="preserve">{{ x.badge.icon }} {{ x.name }} <small>{{ x.badge.text }}</small></a></li>
            }
          </ul>
        }
        <p class="final-note">Дякуємо всім, хто був у потоці 💗 Кожен відмічений день — уже перемога.</p>
      </section>
    }

    <section class="stats" aria-label="Статистика">
      <div class="stat"><b>{{ dayLabel() }}</b><span>день челенджу</span></div>
      <div class="stat"><b>{{ data.participants().length }}</b><span>учасників</span></div>
      @if (data.closed()) {
        <div class="stat"><b>{{ finish()?.passed?.length ?? 0 }}</b><span>пройшли потік</span></div>
      } @else {
        <div class="stat"><b>{{ checkedToday() }}</b><span>відмітилися сьогодні</span></div>
      }
      @if (data.participants().length) {
        <app-group-progress class="wide" [participants]="data.participants()" [currentDay]="day()" [totalDays]="data.challenge().totalDays" />
      }
    </section>

    <app-rules />

    <label class="search">
      <span class="sr-only">Пошук учасника</span>
      <input type="search" placeholder="Пошук за імʼям або звичкою" [value]="q()" (input)="q.set($any($event.target).value)" />
    </label>

    @if (data.error()) { <p class="note">{{ data.error() }}</p> }

    @if (view().length) { <p class="tap-hint">👆 Натисни на учасника — відкриється профіль і нагороди</p> }

    <ul class="cards">
      @for (p of view(); track p.id) {
        <li>
          <a class="card" [routerLink]="['/p', p.id]" queryParamsHandling="preserve">
            <div class="top">
              <div class="avatar" aria-hidden="true">{{ p.name.charAt(0) }}</div>
              <div class="who">
                <h2>{{ p.name }}</h2>
                <p>{{ p.habit }}</p>
                @if (p.late) { <p class="late">🕓 у потоці {{ p.late }}</p> }
                @if (p.badge; as b) { <span class="fin" [attr.title]="b.full">{{ b.icon }} {{ b.text }}</span> }
                @if (p.medal; as m) { <span class="medal" [class]="'medal ' + m.tier">{{ m.icon }} {{ m.name }}</span> }
              </div>
              <div class="streak" [attr.aria-label]="p.streak + ' ' + daysWord(p.streak) + ' поспіль'">
                <b>@if (p.streak > 0) {🔥 }{{ p.streak }}</b><span>{{ daysWord(p.streak) }}<br />поспіль</span>
              </div>
            </div>
            <app-day-grid [days]="p.days" [currentDay]="day()" [startDay]="p.startDay ?? 1" />
            <div class="bar"><i [style.width.%]="p.pct"></i></div>
            <p class="meta">{{ p.pct }}% днів виконано · мінімум: {{ p.minimum }}</p>
            @if (p.comments?.[0]; as c) {
              <blockquote class="last">
                <span class="last-day">День {{ c.day }} {{ icon[c.status] }}</span>
                {{ clean(c.text) }}
              </blockquote>
            }
            <div class="foot">
              @if (p.icons.length) {
                <span class="mini" aria-hidden="true">
                  @for (m of p.icons; track $index) { <span class="mi" [class]="'mi ' + m.tier">{{ m.icon }}</span> }
                </span>
                <span class="cnt">{{ p.awards }} {{ awardsWord(p.awards) }}</span>
              } @else {
                <span class="cnt">Нагороди — у профілі</span>
              }
              <span class="go">Профіль <span class="chev" aria-hidden="true">›</span></span>
            </div>
          </a>
        </li>
      } @empty {
        <li class="note">{{ q() ? 'Нікого не знайдено.' : 'Поки що немає учасників — вони зʼявляться після першої відмітки.' }}</li>
      }
    </ul>

    <ul class="legend" aria-label="Позначення">
      <li><i class="lg done"></i>зроблено</li>
      <li><i class="lg min"></i>мінімум</li>
      <li><i class="lg miss"></i>пропуск</li>
    </ul>
    @if (data.isDemo()) { <p class="note">Демо-дані. Справжні відмітки зʼявляться після підключення бота.</p> }
  `,
  styles: `
    .hero { padding: 28px 0 8px; display: flex; flex-direction: column; align-items: center; text-align: center; }
    .logo { width: 104px; height: 104px; border-radius: 50%; box-shadow: 0 0 0 1px #2a2329, 0 8px 30px rgba(240, 187, 203, .12); }
    h1 { margin: 16px 0 0; font-size: clamp(28px, 8.4vw, 48px); line-height: 1.1; letter-spacing: -0.02em; font-weight: 800; }
    .pill { margin-top: 12px; background: #f0bbcb; color: #1f1a20; font-weight: 600; font-size: 15px; padding: 6px 16px; border-radius: 999px; }
    .lead { margin: 12px 0 0; color: var(--muted); font-size: 16px; }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 24px 0 16px; }
    .streams { display: flex; gap: 8px; overflow-x: auto; margin: 18px 0 0; padding-bottom: 2px; scrollbar-width: none; }
    .chip { flex: none; display: grid; gap: 1px; text-align: left; background: var(--card); color: var(--text); border: 1px solid #262626;
            border-radius: 14px; padding: 8px 14px; font: inherit; font-weight: 700; font-size: 14px; cursor: pointer; }
    .chip small { font-weight: 500; font-size: 11px; color: var(--muted); }
    .chip.on { border-color: #f0bbcb; box-shadow: inset 0 0 0 1px #f0bbcb; }
    .final { background: var(--card); border-radius: 18px; padding: 16px; margin: 18px 0 0; box-shadow: inset 0 0 0 1px #f0bbcb55; }
    .final h2 { margin: 0; font-size: 18px; }
    .final-n { margin: 6px 0 0; color: var(--muted); } .final-n b { color: var(--text); font-size: 18px; }
    .finishers { list-style: none; margin: 12px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
    .finishers a { display: inline-flex; gap: 6px; align-items: baseline; background: #1b1b1b; border-radius: 999px; padding: 6px 12px;
                   color: var(--text); text-decoration: none; font-weight: 600; font-size: 14px; }
    .finishers small { color: var(--muted); font-weight: 500; }
    .final-note { margin: 12px 0 0; font-size: 13px; color: var(--muted); }
    .fin { display: inline-block; margin-top: 6px; background: #f0bbcb22; color: #f0bbcb; border-radius: 999px; padding: 3px 10px; font-size: 12px; font-weight: 700; }
    .stat { background: var(--card); border-radius: 16px; padding: 14px 12px; display: grid; gap: 2px; }
    .stat b { font-size: 26px; font-weight: 800; letter-spacing: -0.02em; }
    .wide { grid-column: 1 / -1; }
    .stat span { font-size: 12px; color: var(--muted); line-height: 1.25; }
    .search input { width: 100%; box-sizing: border-box; height: 48px; border-radius: 14px; border: 1px solid #2a2a2a; background: #0f0f0f; color: #fff; padding: 0 16px; font: inherit; font-size: 16px; }
    .search input:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
    .cards { list-style: none; padding: 0; margin: 16px 0 0; display: grid; gap: 12px; }
    .card { display: grid; gap: 12px; padding: 16px; border-radius: 20px; background: var(--card); color: inherit; text-decoration: none;
            border: 1px solid transparent; transition: transform .12s ease, background-color .12s ease, border-color .12s ease; -webkit-tap-highlight-color: transparent; }
    .card:hover { background: #1a1a1a; border-color: #2e2e2e; }
    .card:active { transform: scale(.98); background: #1b1b1b; }
    .tap-hint { margin: 16px 0 0; color: var(--muted); font-size: 13px; }
    .foot { display: flex; align-items: center; gap: 8px; border-top: 1px solid #222; padding-top: 12px; margin-top: -2px; }
    .mini { display: flex; padding-right: 4px; }
    .mi { width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; line-height: 1; margin-right: -6px; box-shadow: 0 0 0 2px var(--card); }
    .mi.bronze { background: #3a2412; outline: 1.5px solid #cd7f32; outline-offset: -1.5px; }
    .mi.silver { background: #24282e; outline: 1.5px solid #c0c7d0; outline-offset: -1.5px; }
    .mi.gold { background: #33280a; outline: 1.5px solid #ffc83d; outline-offset: -1.5px; }
    .mi.platinum { background: #0f2a30; outline: 1.5px solid #8fe3f5; outline-offset: -1.5px; }
    .mi.blue { background: #16273a; outline: 1.5px solid #6ab3f3; outline-offset: -1.5px; }
    .cnt { color: var(--muted); font-size: 13px; margin-left: 6px; }
    .go { margin-left: auto; font-weight: 700; font-size: 14px; display: flex; align-items: center; gap: 4px; }
    .go .chev { color: var(--done); font-size: 20px; line-height: 1; margin-top: -2px; transition: transform .12s ease; }
    .card:hover .go .chev { transform: translateX(2px); }
    .card:focus-visible { outline: 2px solid var(--accent); }
    .top { display: flex; align-items: center; gap: 12px; }
    .avatar { width: 44px; height: 44px; flex: none; border-radius: 50%; background: #262626; display: grid; place-items: center; font-weight: 800; font-size: 18px; }
    .who { flex: 1; min-width: 0; }
    .who h2 { margin: 0; font-size: 17px; font-weight: 700; }
    .who p { margin: 2px 0 0; color: var(--muted); font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .streak { text-align: center; display: grid; }
    .streak b { color: var(--accent); font-size: 22px; font-weight: 800; line-height: 1; }
    .streak span { font-size: 11px; color: var(--muted); line-height: 1.2; margin-top: 2px; }
    .bar { height: 4px; border-radius: 2px; background: #262626; overflow: hidden; }
    .bar i { display: block; height: 100%; background: var(--accent); }
    .meta { margin: 0; font-size: 13px; color: var(--muted); }
    .last { margin: 0; padding: 10px 12px; border-radius: 12px; background: #0c0c0c; font-size: 14px; line-height: 1.4; color: #e6e6e6;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .last-day { color: var(--accent); font-weight: 700; font-size: 12px; margin-right: 6px; }
    .legend { list-style: none; padding: 0; margin: 20px 0 0; display: flex; gap: 18px; justify-content: center; color: var(--muted); font-size: 13px; }
    .legend li { display: flex; align-items: center; gap: 6px; }
    .lg { width: 14px; height: 14px; border-radius: 4px; display: inline-block; }
    .lg.done { background: var(--done); }
    .lg.min { background: var(--min, #ffc83d); }
    .lg.miss { background: var(--miss); }
    .note { color: var(--muted); font-size: 13px; text-align: center; margin: 16px 0 0; }
    .who p.late { color: var(--muted); font-size: 12px; margin-top: 2px; }
    .medal { display: inline-block; margin-top: 4px; border-radius: 999px; padding: 1px 8px; font-size: 11px; font-weight: 700; color: #fff; white-space: nowrap; }
    .medal.bronze { background: #3a2412; box-shadow: inset 0 0 0 1px #cd7f32; }
    .medal.silver { background: #24282e; box-shadow: inset 0 0 0 1px #c0c7d0; }
    .medal.gold { background: #33280a; box-shadow: inset 0 0 0 1px #ffc83d; }
    .medal.platinum { background: #0f2a30; box-shadow: inset 0 0 0 1px #8fe3f5; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
    @media (min-width: 720px) {
      .cards { grid-template-columns: repeat(2, 1fr); }
    }
    @media (min-width: 1080px) {
      .cards { grid-template-columns: repeat(3, 1fr); }
    }
  `,
})
export class Home {
  protected readonly daysWord = daysWord;
  /** 1 нагорода, 2 нагороди, 5 нагород */
  awardsWord(n: number) {
    const a = n % 10, b = n % 100;
    return a === 1 && b !== 11 ? 'нагорода' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'нагороди' : 'нагород';
  }
  data = inject(DataService);
  q = signal('');
  icon = STATUS_ICON;
  clean = cleanText;

  day = computed(() => this.data.challenge().currentDay);
  dayLabel = computed(() => {
    const d = this.day(), t = this.data.challenge().totalDays;
    return d < 1 ? 'старт скоро' : d > t ? 'фінал' : `${d}/${t}`;
  });

  checkedToday = computed(() => {
    const i = this.day() - 1;
    return i < 0 ? 0 : this.data.participants().filter((p) => p.days[i]).length;
  });

  view = computed(() => {
    const q = this.q().trim().toLowerCase();
    const d = this.day();
    const ch = this.data.challenge();
    const firsts = firstOfDayCounts(this.data.participants(), ch);
    return this.data.participants()
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.habit.toLowerCase().includes(q))
      .map((p) => {
        const r = rewardsOf(p, ch, firsts);
        // усі отримані: медалі «Шляху» + бонусні (тип, а не ×N) — показуємо 3 останні
        const got = [...r.path.filter((m) => m.got), ...BONUS.filter((b) => r.bonus[b.key] > 0)];
        return { ...p, streak: currentStreak(p, d), pct: completion(p, d), late: lateLabel(p), medal: r.latest, icons: got.slice(-3).reverse(), awards: got.length, badge: this.data.closed() ? finishBadge(p) : null };
      })
      .sort((a, b) => (b.badge ? 1 : 0) - (a.badge ? 1 : 0) || b.streak - a.streak || b.pct - a.pct);
  });

  /** Підсумок завершеного потоку: хто пройшов (як у фіналі бота; хто прийшов за < 14 днів до кінця — не рахується) */
  finish = computed(() => {
    if (!this.data.closed()) return null;
    const ps = this.data.participants();
    const passed = ps.map((p) => ({ id: p.id, name: p.name, badge: finishBadge(p) }))
      .filter((x): x is { id: number; name: string; badge: NonNullable<ReturnType<typeof finishBadge>> } => !!x.badge)
      .sort((a, b) => (a.badge.icon === '💎' ? 0 : 1) - (b.badge.icon === '💎' ? 0 : 1));
    const total = ps.filter((p) => finishRule(p.startDay ?? 1).need !== null).length;
    return { passed, total, perfect: passed.filter((x) => x.badge.icon === '💎').length };
  });

  streamMark(s: { status: string; startDate: string | null }) {
    if (s.status === 'closed') return '✓ завершено';
    const t = new Date().toISOString().slice(0, 10);
    if (s.startDate && s.startDate > t) return `старт ${s.startDate.slice(8, 10)}.${s.startDate.slice(5, 7)}`;
    return '● йде';
  }
}
