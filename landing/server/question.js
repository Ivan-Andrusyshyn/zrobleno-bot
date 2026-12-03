// 🐻 Питання дня: раз на день після 18:00 бот тегає під постом дня одного учасника,
// який сьогодні вже відмітився ✅ або 🟨, і ставить йому загальне питання.
// Черга: спершу ті, кого ще не питали, далі — кого питали найдавніше. Питання по колу без повторів.
// Спрацьовує від будь-якої активності в групі після 18:00 (як тижневий підсумок) — без окремого будильника.
import { store } from "./store.js";
import { tg } from "./telegram.js";
import { TOTAL_DAYS, todayYmd, dayNumber } from "./parse.js";

export const QUESTION_HOUR = 18;
export const QUESTIONS = [
  "Що вже змінилось відтоді, як ти почав(-ла) челендж?",
  "Який день був найлегшим, а який найважчим?",
  "Що тебе найбільше здивувало за цей час?",
  "Як ти почуваєшся сьогодні порівняно з першим днем?",
  "Чим ти пишаєшся цього тижня?",
  "Яка маленька перемога була в тебе нещодавно?",
  "Поділись лайфхаком: як ти не забуваєш про свою звичку?",
  "О котрій тобі найзручніше її робити і чому?",
  "Що допомагає тобі не здаватись, коли зовсім не хочеться?",
  "Є якийсь ритуал, з якого ти починаєш?",
  "Що б ти порадив(-ла) тому, хто тільки починає?",
  "Що з оточення допомагає тобі тримати ритм: місце, людина, нагадування?",
  "Що найчастіше заважає і як ти з цим справляєшся?",
  "Що робиш у дні, коли сил зовсім мало?",
  "Мінімум колись тебе рятував? Розкажи 🙂",
  "Як ти повертаєшся в ритм після пропуску?",
  "Що ти зробив(-ла) б інакше, якби почав(-ла) заново?",
  "Нагадай собі й нам: навіщо тобі ця звичка?",
  "Як ця звичка впливає на решту твого дня?",
  "Хто або що надихнуло тебе почати?",
  "Ким ти хочеш бути через 30 днів?",
  "Яку звичку ти хотів(-ла) б додати наступною?",
  "Опиши свій сьогоднішній день одним емодзі 😄",
  "Якби твоя звичка була твариною, то якою?",
  "Яка пісня чи музика заряджає тебе на звичку?",
  "Чим ти себе винагороджуєш за виконані дні?",
  "Скинь фото чи момент, повʼязаний з твоєю звичкою сьогодні 📸",
  "Що смішного чи несподіваного сталося, поки ти робив(-ла) звичку?",
  "Чия історія тут тебе надихає найбільше?",
  "Хочеш підтримати когось у групі? Тегни й напиши пару слів 💗",
];

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const hourIn = (now, timeZone) => Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now));
export const questionKey = (sid) => `question:${sid}`;

/** Кого питати: серед тих, хто сьогодні ✅/🟨 (не адміни), — ніколи не питаних, далі — питаних найдавніше */
export function pickPerson(people, marks, day, lastAsked = {}, admins = new Set()) {
  const ok = new Set(marks.filter((m) => m.day === day && (m.status === "done" || m.status === "min")).map((m) => m.userId));
  const cand = people.filter((p) => ok.has(p.userId) && !admins.has(String(p.userId)));
  if (!cand.length) return null;
  return cand.reduce((best, p) => ((lastAsked[p.userId] || "") < (lastAsked[best.userId] || "") ? p : best));
}

export async function runDailyQuestion(env, { now = new Date(), api = tg(env.BOT_TOKEN) } = {}) {
  const base = await store(env.DB);
  const g = await base.all();
  if (g.dailyQuestion !== true) return [];
  const tz = env.TIMEZONE || "Europe/Kiev";
  if (hourIn(now, tz) < QUESTION_HOUR) return [];
  const today = todayYmd(now, tz);
  const admins = new Set((g.admins || []).map(String));
  const done = [];
  for (const st of (await base.streams()).filter((x) => x.status === "active" && x.groupId && x.startDate)) {
    const day = dayNumber(st.startDate, today);
    if (day < 1 || day > TOTAL_DAYS) continue;
    const key = questionKey(st.id);
    const state = g[key] || {};
    if (state.last === today) continue;
    const v = base.forStream(st);
    const { people, marks } = await v.participantsWithCheckins();
    const p = pickPerson(people, marks, day, state.lastAsked || {}, admins);
    if (!p) continue; // ще ніхто не відмітився — спробуємо з наступною активністю
    const qi = (state.qi || 0) % QUESTIONS.length;
    const next = { ...state, last: today, qi: qi + 1, lastAsked: { ...(state.lastAsked || {}), [p.userId]: today }, lastUser: p.userId };
    await base.set({ [key]: next }); // «займаємо» день до відправки — щоб не спитати двічі
    const root = await v.dayThread(st.groupId, day);
    const text = `🐻 Питання дня для <a href="tg://user?id=${p.userId}">${esc(p.name || p.tgName || "учасника")}</a>:\n\n${QUESTIONS[qi]}`;
    const r = await api.call("sendMessage", {
      chat_id: st.groupId, text, parse_mode: "HTML",
      ...(root ? { reply_parameters: { message_id: root, allow_sending_without_reply: true } } : {}),
    }).catch((e) => { console.error("question", e); return null; });
    if (!r) { await base.set({ [key]: state }); continue; } // не вийшло — спробуємо з наступною активністю
    done.push({ streamId: st.id, userId: p.userId, question: QUESTIONS[qi] });
  }
  return done;
}
