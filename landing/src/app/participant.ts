import { Component, computed, inject, input, signal } from '@angular/core';
import { Location } from '@angular/common';
import { Router } from '@angular/router';
import { DataService } from './data.service';
import { DayGrid } from './day-grid';
import { RewardsBlock } from './rewards';
import { ProgressCharts } from './progress-charts';
import { firstOfDayCounts, rewardsOf } from './rewards-logic';
import { STATUS_ICON, cleanText, completion, currentStreak, daysWord, finishBadge, lateLabel } from './models';

@Component({
  selector: 'app-participant',
  imports: [DayGrid, RewardsBlock, ProgressCharts],
  template: `
    <a class="back" href="/" (click)="back($event)">← Усі учасники</a>
    @if (p(); as p) {
      <header>
        <div class="avatar" aria-hidden="true">{{ p.name.charAt(0) }}</div>
        <h1>{{ p.name }}</h1>
        <p class="habit">{{ p.habit }}</p>
        @if (data.closed()) {
          @if (fin(); as f) { <p class="fin">{{ f.icon }} {{ f.full }} · {{ f.text }}</p> }
          @else { <p class="fin quiet">«{{ data.stream()?.name }}» завершено · зараховано {{ p.result?.days ?? 0 }} {{ daysWord(p.result?.days ?? 0) }}</p> }
        }
        @if (late()) { <p class="late">У потоці {{ late() }} — % і графіки рахуються від цього дня</p> }
        @if (rw()?.latest; as l) {
          <span class="badge" [class]="'badge ' + l.tier">{{ l.icon }} {{ l.name }}</span>
        }
      </header>

      <section class="stats">
        <div class="stat"><b>@if (streak() > 0) {🔥 }{{ streak() }}</b><span>{{ daysWord(streak()) }} поспіль</span></div>
        <div class="stat"><b>{{ pct() }}%</b><span>виконано</span></div>
        <div class="stat" [attr.aria-label]="'Зроблено ' + count('done') + ', мінімум ' + count('min') + ', пропусків ' + count('miss')">
          <div class="mix" aria-hidden="true">
            <i class="sq done" title="✅ зроблено">{{ count('done') }}</i>
            <i class="sq min" title="🟨 мінімум">{{ count('min') }}</i>
            <i class="sq miss" title="❌ пропуск">{{ count('miss') }}</i>
            <span>✅</span><span>🟨</span><span>❌</span>
          </div>
        </div>
      </section>

      @if (nudge(); as n) {
        <div class="nudge" [class]="'nudge ' + n.kind" role="status">
          <img src="/bear.png" alt="" width="44" height="44" />
          <p><b>{{ n.title }}</b><span>{{ n.text }}</span></p>
        </div>
      }

      <div class="tabs" role="tablist" aria-label="Вигляд">
        <button type="button" role="tab" [attr.aria-selected]="tab() === 'days'" [class.on]="tab() === 'days'" (click)="tab.set('days')">📅 Дні</button>
        <button type="button" role="tab" [attr.aria-selected]="tab() === 'charts'" [class.on]="tab() === 'charts'" (click)="tab.set('charts')">📈 Графіки</button>
      </div>

      @if (tab() === 'charts') {
        <app-progress-charts [days]="p.days" [stamps]="p.times" [currentDay]="day()" [startDay]="p.startDay ?? 1" />
      } @else {
      @if (rw(); as r) { <app-rewards [r]="r" /> }

      <app-day-grid [days]="p.days" [currentDay]="day()" [big]="true" [startDay]="p.startDay ?? 1" />

      <section class="comments" aria-labelledby="c-title">
        <h2 id="c-title">Відмітки</h2>
        @for (c of p.comments ?? []; track c.day) {
          <article class="comment" [class]="c.status">
            <header class="c-head">
              <span class="c-day">День {{ c.day }}</span>
              <span class="c-icon" aria-hidden="true">{{ icon[c.status] }}</span>
              <time class="c-at" [attr.datetime]="c.at">{{ fmt(c.at) }}</time>
            </header>
            <p class="c-text">{{ clean(c.text) }}</p>
          </article>
        } @empty {
          <p class="note">Поки що немає відміток.</p>
        }
      </section>
      }

      <dl class="info">
        <dt>Мінімум</dt><dd>{{ p.minimum }}</dd>
        @if (p.why) { <dt>Навіщо</dt><dd>{{ p.why }}</dd> }
      </dl>
    } @else {
      <p class="note">Учасника не знайдено.</p>
    }
  `,
  styles: `
    .back { display: inline-block; margin: 20px 0 8px; color: var(--muted); text-decoration: none; font-size: 15px; padding: 8px 0; }
    .back:hover { color: #fff; }
    header { text-align: center; padding: 8px 0 20px; }
    .avatar { width: 72px; height: 72px; margin: 0 auto 12px; border-radius: 50%; background: var(--accent); color: #000; display: grid; place-items: center; font-weight: 800; font-size: 30px; }
    h1 { margin: 0; font-size: 34px; font-weight: 800; letter-spacing: -0.02em; }
    .habit { margin: 6px 0 0; color: var(--muted); font-size: 17px; }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 20px; }
    .stat { background: var(--card); border-radius: 16px; padding: 14px 12px; display: grid; gap: 2px; text-align: center; }
    .stat b { font-size: 22px; font-weight: 800; }
    .stat span { font-size: 12px; color: var(--muted); }
    .fin { display: inline-block; margin: 8px 0 0; background: #f0bbcb22; color: #f0bbcb; border-radius: 999px; padding: 5px 12px; font-size: 13px; font-weight: 700; }
    .fin.quiet { background: #1b1b1b; color: var(--muted); font-weight: 500; }
    .nudge { display: flex; align-items: center; gap: 12px; background: var(--card); border-radius: 16px; padding: 10px 14px; margin: -8px 0 20px; }
    .nudge img { flex: none; border-radius: 50%; }
    .nudge p { margin: 0; display: grid; gap: 2px; }
    .nudge b { font-size: 15px; } .nudge span { font-size: 13px; color: var(--muted); }
    .nudge.wait { box-shadow: inset 0 0 0 1px #f0bbcb55; }
    .nudge.wait img { animation: nod 2.4s ease-in-out infinite; }
    @keyframes nod { 0%, 100% { transform: rotate(0); } 25% { transform: rotate(-8deg); } 75% { transform: rotate(8deg); } }
    @media (prefers-reduced-motion: reduce) { .nudge.wait img { animation: none; } }
    .mix { display: grid; grid-template-columns: repeat(3, 26px); justify-content: center; column-gap: 5px; row-gap: 3px; justify-items: center; }
    .mix span { font-size: 11px; }
    .sq { width: 26px; height: 26px; border-radius: 7px; display: grid; place-items: center; font-style: normal; font-weight: 800; font-size: 14px; }
    .sq.done { background: var(--done); color: #0b0b0b; }
    .sq.min { background: var(--min); color: #0b0b0b; }
    .sq.miss { background: #2a2a2a; color: #fff; }
    .info { margin: 24px 0 0; display: grid; gap: 4px; background: var(--card); border-radius: 16px; padding: 16px; }
    dt { color: var(--muted); font-size: 13px; }
    dd { margin: 0 0 10px; font-size: 16px; }
    .note { color: var(--muted); text-align: center; }
    .comments { margin-top: 24px; display: grid; gap: 10px; }
    .comments h2 { margin: 0 0 4px; font-size: 20px; font-weight: 800; }
    .comment { background: var(--card); border-radius: 16px; padding: 14px 16px; border-left: 0; position: relative; }
    .comment::before { content: ''; position: absolute; left: 0; top: 14px; bottom: 14px; width: 3px; border-radius: 2px; background: var(--done); }
    .comment.min::before { background: var(--min, #ffc83d); }
    .comment.miss::before { background: var(--miss); }
    .c-head { display: flex; align-items: center; gap: 8px; text-align: left; padding: 0; }
    .c-day { font-weight: 700; font-size: 14px; }
    .c-icon { font-size: 14px; }
    .c-at { margin-left: auto; color: var(--muted); font-size: 12px; }
    .c-text { margin: 6px 0 0; font-size: 15px; line-height: 1.45; white-space: pre-line; word-break: break-word; }
    :host { display: block; max-width: 560px; margin: 0 auto; }
    .late { margin: 6px 0 0; color: var(--muted); font-size: 13px; }
    .tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; background: var(--card); border-radius: 14px; padding: 4px; margin: 18px 0 0; }
    .tabs button { border: 0; background: transparent; color: var(--muted); font: inherit; font-weight: 700; font-size: 14px; padding: 9px 0; border-radius: 10px; cursor: pointer; }
    .tabs button.on { background: #2a2a2a; color: #fff; }
    .tabs button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .badge { display: inline-flex; align-items: center; gap: 6px; margin-top: 10px; border-radius: 999px; padding: 4px 12px; font-size: 13px; font-weight: 700; color: #fff; }
    .badge.bronze { background: #3a2412; box-shadow: inset 0 0 0 1.5px #cd7f32; }
    .badge.silver { background: #24282e; box-shadow: inset 0 0 0 1.5px #c0c7d0; }
    .badge.gold { background: #33280a; box-shadow: inset 0 0 0 1.5px #ffc83d; }
    .badge.platinum { background: #0f2a30; box-shadow: inset 0 0 0 1.5px #8fe3f5; }
  `,
})
export class ParticipantPage {
  protected readonly daysWord = daysWord;
  protected data = inject(DataService);
  private router = inject(Router);
  private location = inject(Location);
  // прийшли зі списку → крок назад в історії: список відкриється на тому ж місці
  // Без routerLink: раніше спрацьовували обидва — routerLink вів на «/», а back() одразу повертав
  // назад у профіль («кидає на головну і вертає»). Тепер рівно одна дія.
  back(e: MouseEvent) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return; // відкрити в новій вкладці — як звичайне посилання
    e.preventDefault();
    const prev = this.router.lastSuccessfulNavigation()?.previousNavigation?.finalUrl;
    if (prev && this.router.serializeUrl(prev).split('?')[0] === '/') this.location.back();
    else this.router.navigate(['/'], { queryParamsHandling: 'preserve' }); // відкрили профіль за посиланням — на головну того ж потоку
  }
  id = input.required<string>();

  day = computed(() => this.data.challenge().currentDay);

  /** ведмедик про сьогоднішній день: чекає відмітку або радіє */
  fin = computed(() => { const p = this.p(); return p ? finishBadge(p) : null; });

  nudge = computed(() => {
    const p = this.p(), d = this.day(), total = this.data.challenge().totalDays;
    if (!p || d < 1 || d > total || d < (p.startDay ?? 1)) return null;
    const s = p.days[d - 1];
    if (s === 'done') return { kind: 'ok', title: `День ${d} — зроблено! 💗`, text: 'Ведмедик радіє разом з тобою. До завтра!' };
    if (s === 'min') return { kind: 'ok', title: `День ${d} — мінімум є 💛`, text: 'Мінімум теж перемога. До завтра!' };
    if (s === 'miss') return { kind: 'miss', title: 'Сьогодні пропуск — буває', text: 'Завтра новий день 💗' };
    return { kind: 'wait', title: 'Сьогодні ще без відмітки', text: `Ведмедик чекає ✅ або 🟨 під постом «День ${d}»` };
  });
  p = computed(() => this.data.byId(Number(this.id())));
  streak = computed(() => (this.p() ? currentStreak(this.p()!, this.day()) : 0));
  tab = signal<'days' | 'charts'>('days');
  late = computed(() => (this.p() ? lateLabel(this.p()!) : ''));
  pct = computed(() => (this.p() ? completion(this.p()!, this.day()) : 0));
  rw = computed(() => {
    const p = this.p();
    if (!p) return null;
    const ch = this.data.challenge();
    return rewardsOf(p, ch, firstOfDayCounts(this.data.participants(), ch));
  });
  icon = STATUS_ICON;
  clean = cleanText;
  fmt(iso: string) {
    return new Date(iso).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', timeZone: 'Europe/Kiev' });
  }
  count(s: 'done' | 'min' | 'miss') { return this.p()?.days.filter((d) => d === s).length ?? 0; }
}
