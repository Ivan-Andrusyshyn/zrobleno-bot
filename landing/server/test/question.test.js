import test from "node:test";
import assert from "node:assert/strict";
import { fakeD1 } from "./fake-d1.js";
import { store, __resetSchemaForTests } from "../store.js";
import { runDailyQuestion, QUESTIONS, pickPerson } from "../question.js";

const RealDate = Date;
const clock = (iso) => { globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [RealDate.parse(iso)])); } static now() { return RealDate.parse(iso); } }; };

async function setup() {
  __resetSchemaForTests();
  const env = { DB: fakeD1(), TIMEZONE: "Europe/Kiev" };
  const base = await store(env.DB);
  const sid = await base.createStream({ name: "Листопад 2026", groupId: "-100", groupTitle: "Г", startDate: "2026-11-10" });
  const v = base.forStream(await base.stream(sid));
  const sent = [];
  const api = { call: async (method, body) => { sent.push({ method, ...body }); return { message_id: 900 + sent.length }; } };
  return { env, base, v, sent, api };
}

test("🐻 питання дня: лише після 18:00, лише тим, хто сьогодні ✅/🟨, по черзі, раз на день, адмінів не тегає", async () => {
  try {
    const { env, base, v, sent, api } = await setup();
    clock("2026-12-03T06:00:00Z"); // 08:00 Київ
    await v.saveThread("-100", 2400, "day", 24);
    for (const [id, n] of [[1, "Аліна"], [2, "Вікторія"], [3, "Roman"], [42, "Адмін"]]) await v.touchParticipant(id, n);
    await base.set({ admins: ["42"] });

    // вимкнено — нічого
    assert.deepEqual(await runDailyQuestion(env, { now: new RealDate("2026-12-03T17:00:00Z"), api }), []);
    await base.set({ dailyQuestion: true });
    // до 18:00 — нічого
    await v.saveCheckin(2, 24, "done", null, "✅", 1);
    assert.deepEqual(await runDailyQuestion(env, { now: new RealDate("2026-12-03T15:30:00Z"), api }), []);
    // ❌ не рахується; адмін не тегається
    await v.saveCheckin(3, 24, "miss", null, "❌", 2);
    await v.saveCheckin(42, 24, "done", null, "✅", 3);
    let r = await runDailyQuestion(env, { now: new RealDate("2026-12-03T16:05:00Z"), api }); // 18:05 Київ
    assert.equal(r.length, 1);
    assert.equal(r[0].userId, 2);
    const msg = sent.at(-1);
    assert.equal(msg.chat_id, "-100");
    assert.equal(msg.parse_mode, "HTML");
    assert.equal(msg.reply_parameters.message_id, 2400);
    assert.match(msg.text, /🐻 Питання дня для <a href="tg:\/\/user\?id=2">Вікторія<\/a>:\n\n/);
    assert.ok(msg.text.endsWith(QUESTIONS[0]));
    // вдруге того ж дня — ні
    assert.deepEqual(await runDailyQuestion(env, { now: new RealDate("2026-12-03T19:00:00Z"), api }), []);

    // наступний день: відмітились Вікторія й Аліна (рання пташка о 6:00) → Аліна (її ще не питали)
    await v.saveThread("-100", 2500, "day", 25);
    await v.saveCheckin(1, 25, "min", null, "🟨", 4);
    await v.saveCheckin(2, 25, "done", null, "✅", 5);
    r = await runDailyQuestion(env, { now: new RealDate("2026-12-04T16:30:00Z"), api });
    assert.equal(r[0].userId, 1);
    assert.ok(sent.at(-1).text.endsWith(QUESTIONS[1]), "наступне питання з банку");
    assert.equal(sent.at(-1).reply_parameters.message_id, 2500);

    // ще день: ніхто не відмітився → чекаємо
    assert.deepEqual(await runDailyQuestion(env, { now: new RealDate("2026-12-05T16:30:00Z"), api }), []);
  } finally { globalThis.Date = RealDate; }
});

test("черга: спершу кого не питали, далі — кого питали найдавніше", () => {
  const people = [{ userId: 1 }, { userId: 2 }, { userId: 3 }];
  const marks = [1, 2, 3].map((u) => ({ userId: u, day: 5, status: "done" }));
  assert.equal(pickPerson(people, marks, 5, {}).userId, 1);
  assert.equal(pickPerson(people, marks, 5, { 1: "2026-12-01" }).userId, 2);
  assert.equal(pickPerson(people, marks, 5, { 1: "2026-12-03", 2: "2026-12-01", 3: "2026-12-02" }).userId, 2);
  assert.equal(pickPerson(people, [], 5, {}), null);
});
