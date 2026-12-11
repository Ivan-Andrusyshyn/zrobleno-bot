// Потоки: групи, потоки по черзі в одній групі, закриття, меню з кнопками
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeD1 } from "./fake-d1.js";
import { handleUpdate, participantsPayload } from "../handler.js";
import { __resetSchemaForTests, store } from "../store.js";

const RealDate = Date;
let fakeNow = RealDate.parse("2026-11-12T10:00:00Z");
const useClock = () => { globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [fakeNow])); } static now() { return fakeNow; } }; };
const at = (iso) => { fakeNow = RealDate.parse(iso); };
const sec = () => Math.floor(fakeNow / 1000);

async function setup() {
  __resetSchemaForTests();
  const env = { DB: fakeD1(), ADMIN_CODE: "c", TIMEZONE: "Europe/Kiev", REACT_ON_CHECKIN: "0" };
  const sent = [];
  let msgSeq = 5000;
  const api = {
    call: async (method, body) => { sent.push({ method, ...body }); return method === "sendMessage" ? { message_id: ++msgSeq } : {}; },
    send: async (chat_id, text, extra = {}) => { sent.push({ method: "sendMessage", chat_id: String(chat_id), text, ...extra }); return { message_id: ++msgSeq }; },
  };
  let uid = 0;
  const upd = (u) => handleUpdate({ update_id: ++uid, ...u }, env, api);
  const pm = (text, from = 42) => upd({ message: { date: sec(), message_id: ++uid, chat: { id: from, type: "private" }, from: { id: from }, text } });
  const addBot = (chatId, title) => upd({ my_chat_member: { chat: { id: chatId, type: "supergroup", title }, new_chat_member: { status: "administrator" } } });
  const post = (chatId, msgId, text) => upd({ message: { date: sec(), message_id: msgId, chat: { id: chatId, type: "supergroup" }, is_automatic_forward: true, sender_chat: { id: -1 }, text } });
  const comment = (chatId, msgId, thread, text, from = { id: 7, first_name: "Оля" }) =>
    upd({ message: { date: sec(), message_id: msgId, message_thread_id: thread, chat: { id: chatId, type: "supergroup" }, from, text } });
  const click = (data, from = 42) => upd({ callback_query: { id: String(++uid), from: { id: from }, data, message: { message_id: 1, chat: { id: from, type: "private" } } } });
  const lastMenu = () => sent.filter((x) => x.method === "sendMessage" || x.method === "editMessageText").at(-1);
  await pm("/admin c");
  return { env, api, sent, upd, pm, addBot, post, comment, click, lastMenu };
}
const kbText = (m) => (m.reply_markup?.inline_keyboard || []).flat().map((b) => `${b.text}|${b.callback_data}`);

test("перший запуск: група → потік №1; чужа група без очікуючого потоку не перемикає бота", async () => {
  useClock();
  try {
    const { env, sent, addBot, pm, post, comment } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    const base = await store(env.DB);
    let list = await base.streams();
    assert.equal(list.length, 1);
    assert.equal(list[0].groupId, "-100");
    assert.equal(list[0].startDate, "2026-11-10");

    await addBot(-200, "Чужа");
    assert.match(sent.filter((x) => x.chat_id === "42").at(-1).text, /немає потоку, який чекає на нову групу/);
    list = await base.streams();
    assert.equal(list.length, 1);
    assert.equal(list[0].groupId, "-100", "основна група не змінилась");

    at("2026-11-12T08:00:00Z");
    await post(-100, 300, "День 3");
    await comment(-100, 301, 300, "✅ зроблено");
    await comment(-200, 302, null, "День 3 ✅ з чужої групи");
    const p = await participantsPayload(env);
    assert.equal(p.participants.length, 1);
    assert.equal(p.participants[0].days[2], "done");
    assert.equal((await base.all()).lastSkip.reason, "група не привʼязана до жодного потоку");
  } finally { globalThis.Date = RealDate; }
});

test("потоки по черзі в одній групі: пости й відмітки — у свій потік; пізня відмітка під старим постом — у старий", async () => {
  useClock();
  try {
    const { env, addBot, pm, post, comment } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    const base = await store(env.DB);
    const s2 = await base.createStream({ name: "Грудень 2026", groupId: "-100", groupTitle: "Основна", startDate: "2026-12-10" });

    at("2026-12-09T08:00:00Z"); // день 30 першого потоку
    await post(-100, 3000, "День 30");
    await comment(-100, 3001, 3000, "✅ фініш!");
    at("2026-12-10T08:00:00Z"); // день 1 другого
    await post(-100, 4000, "День 1");
    await comment(-100, 4001, 4000, "✅ новий старт", { id: 8, first_name: "Макс" });
    await comment(-100, 3002, 3000, "✅ дописую вчорашнє", { id: 9, first_name: "Юля" }); // під старим постом

    const v1 = base.forStream(await base.stream(1));
    const v2 = base.forStream(await base.stream(s2));
    const p1 = await v1.participantsWithCheckins();
    const p2 = await v2.participantsWithCheckins();
    assert.deepEqual(p1.marks.map((m) => [m.userId, m.day]).sort(), [[7, 30], [9, 30]]);
    assert.deepEqual(p2.marks.map((m) => [m.userId, m.day]), [[8, 1]]);
    assert.deepEqual(p2.people.map((p) => p.userId), [8]);

    // сайт показує поточний потік — «Грудень»
    const pay = await participantsPayload(env);
    assert.equal(pay.challenge.startDate, "2026-12-10");
    assert.equal(pay.challenge.currentDay, 1);
    assert.deepEqual(pay.participants.map((p) => p.name), ["Макс"]);
  } finally { globalThis.Date = RealDate; }
});

test("друга група: новий потік чекає на групу → додаєш бота → привʼязується, старий працює далі", async () => {
  useClock();
  try {
    const { env, sent, addBot, pm, post, comment } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    const base = await store(env.DB);
    const s2 = await base.createStream({ name: "Листопад · Спорт", startDate: "2026-11-15" });
    await addBot(-300, "Спорт");
    assert.match(sent.filter((x) => x.chat_id === "42").at(-1).text, /підключено до потоку «Листопад · Спорт»/);
    assert.equal((await base.stream(s2)).groupId, "-300");
    assert.equal((await base.stream(1)).groupId, "-100");

    at("2026-11-16T09:00:00Z");
    await post(-100, 700, "День 7");
    await comment(-100, 701, 700, "✅ основний");
    await post(-300, 800, "День 2");
    await comment(-300, 801, 800, "✅ спорт");
    const a = await base.forStream(await base.stream(1)).participantsWithCheckins();
    const b = await base.forStream(await base.stream(s2)).participantsWithCheckins();
    assert.deepEqual(a.marks.map((m) => m.day), [7]);
    assert.deepEqual(b.marks.map((m) => m.day), [2]);
  } finally { globalThis.Date = RealDate; }
});

test("закриття потоку: результати, фінал у групі, відмітки в закритий потік не приймаються", async () => {
  useClock();
  try {
    const { env, sent, addBot, pm, post, comment, click } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    for (let d = 1; d <= 30; d++) {
      at(new RealDate(RealDate.UTC(2026, 10, 9 + d, 8)).toISOString());
      await post(-100, 100 * d, `День ${d}`);
      await comment(-100, 100 * d + 1, 100 * d, "✅", { id: 7, first_name: "Оля" });
      if (d <= 20) await comment(-100, 100 * d + 2, 100 * d, "✅", { id: 8, first_name: "Тарас" });
    }
    at("2026-12-10T10:00:00Z");
    await click("c:1");
    const conf = sent.at(-1);
    assert.match(conf.text, /Пройшли \(≥80% своїх днів; з 1-го дня — 24\/30\): 1 з 2/);
    await click("cc:1:1");
    const fin = sent.filter((x) => x.chat_id === "-100" && x.method === "sendMessage").at(-1);
    assert.match(fin.text, /🏁 Потік «Листопад 2026» завершено!/);
    assert.match(fin.text, /💎 Оля — 30\/30/);
    assert.doesNotMatch(fin.text, /Тарас/, "у фіналі лише фінішери");
    const base = await store(env.DB);
    assert.equal((await base.stream(1)).status, "closed");
    assert.equal((await base.finishedCounts()).get(7), 1);
    assert.equal((await base.finishedCounts()).get(8), undefined);

    await comment(-100, 99999, 3000, "✅ запізнився");
    assert.match((await base.all()).lastSkip.reason, /уже закрито/);
  } finally { globalThis.Date = RealDate; }
});

test("меню: /start → потік; новий потік у тій самій групі — перетин не дозволено, «одразу після» працює", async () => {
  useClock();
  try {
    const { env, sent, addBot, pm, click, lastMenu } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    at("2026-11-16T19:00:00Z");
    await pm("/start");
    let m = lastMenu();
    assert.match(m.text, /🟢 «Листопад 2026» · йде/);
    assert.match(m.text, /день 7 з 30/);
    assert.ok(kbText(m).includes("📊 Статус|st:1"));
    assert.ok(sent.some((x) => x.method === "setWebhook") === false, "без WEBHOOK_SECRET вебхук не чіпаємо");

    await click("n");
    m = lastMenu();
    assert.ok(kbText(m).some((b) => b.startsWith("Одразу після «Листопад 2026» · 10.12|nd:2026-12-10")));
    await click("nd:2026-11-17"); // завтра — перетнеться
    await click("ng:same");
    m = lastMenu();
    assert.match(m.text, /У цій групі ще йде «Листопад 2026»/);
    await click("nd2:2026-12-10");
    m = lastMenu();
    assert.equal(m.text, "Назва потоку?");
    assert.ok(kbText(m).includes("Грудень 2026|nn:auto"));
    await click("nn:auto");
    m = lastMenu();
    assert.match(m.text, /Потік «Грудень 2026»\nСтарт: 10\.12\.2026/);
    await click("ny");
    m = lastMenu();
    assert.match(m.text, /✅ Потік «Грудень 2026» створено/);
    const base = await store(env.DB);
    const list = await base.streams();
    assert.equal(list.length, 2);
    assert.deepEqual([list[1].name, list[1].groupId, list[1].startDate], ["Грудень 2026", "-100", "2026-12-10"]);
  } finally { globalThis.Date = RealDate; }
});

test("меню: своя дата й назва текстом, нова група; чужі натискання ігноруються", async () => {
  useClock();
  try {
    const { env, sent, addBot, pm, click, lastMenu } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    at("2026-11-16T19:00:00Z");
    await click("ndc");
    await pm("31.02");
    assert.match(lastMenu().text, /Не розібрав дату/);
    await pm("5.1");
    assert.match(lastMenu().text, /Старт: 05\.01\.2027/);
    await click("ng:new");
    await click("nnc");
    await pm("Зимовий старт");
    assert.match(lastMenu().text, /Потік «Зимовий старт»[\s\S]*Група: нова/);
    await click("ny");
    assert.match(lastMenu().text, /додай мене адміном у групу коментарів нового каналу/);
    const base = await store(env.DB);
    const z = (await base.streams()).find((s) => s.name === "Зимовий старт");
    assert.equal(z.groupId, null);
    assert.equal(z.startDate, "2027-01-05");

    const n = sent.length;
    await click("cc:1:1", 999); // не адмін
    assert.equal(sent.filter((x, i) => i >= n && x.method !== "answerCallbackQuery").length, 0);
    assert.equal((await base.stream(1)).status, "active");
  } finally { globalThis.Date = RealDate; }
});

test("/start вмикає кнопки у вебхуку, якщо його підключали без callback_query", async () => {
  useClock();
  try {
    const { env, sent, addBot } = await setup();
    await addBot(-100, "Основна");
    env.WEBHOOK_SECRET = "sec";
    const api2 = {
      call: async (method, body) => {
        sent.push({ method, ...body });
        if (method === "getWebhookInfo") return { url: "https://zrobleno.pages.dev/api/tg", allowed_updates: ["message", "edited_message", "my_chat_member"] };
        return {};
      },
      send: async () => ({}),
    };
    await handleUpdate({ update_id: 1, message: { date: 0, message_id: 1, chat: { id: 42, type: "private" }, from: { id: 42 }, text: "/start" } }, env, api2);
    const hook = sent.find((x) => x.method === "setWebhook");
    assert.equal(hook.url, "https://zrobleno.pages.dev/api/tg");
    assert.equal(hook.secret_token, "sec");
    assert.ok(hook.allowed_updates.includes("callback_query"));
  } finally { globalThis.Date = RealDate; }
});

test("пізній учасник: особистий перший день, тижневий підсумок рахує лише його дні", async () => {
  useClock();
  try {
    const { env, api, addBot, pm, post, comment } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    for (let d = 1; d <= 7; d++) {
      at(new RealDate(RealDate.UTC(2026, 10, 9 + d, 8)).toISOString());
      await post(-100, 100 * d, `День ${d}`);
      await comment(-100, 100 * d + 1, 100 * d, "✅", { id: 7, first_name: "Оля" });
      if (d === 5) { // Ніна приходить на 5-й день: анкета, потім відмітки 5–7
        await comment(-100, 9001, 1, "1. Ніна\n2. Вода\n3. 1 склянка\n4. Для здоровʼя", { id: 9, first_name: "Ніна" });
      }
      if (d >= 5) await comment(-100, 100 * d + 2, 100 * d, "✅", { id: 9, first_name: "Ніна" });
    }
    const pay = await participantsPayload(env);
    const by = Object.fromEntries(pay.participants.map((p) => [p.name, p]));
    assert.equal(by["Оля"].startDay, 1);
    assert.equal(by["Ніна"].startDay, 5);

    const { weekSummaryText } = await import("../weekly.js");
    const base = await store(env.DB);
    const v = base.forStream((await base.streams())[0]);
    const t = weekSummaryText(await v.participantsWithCheckins(), 1, "s", [], { startDate: "2026-11-10", tz: "Europe/Kiev" });
    assert.match(t, /▫️▫️▫️▫️🟩🟩🟩 3\/3 🔥3 — Ніна/);
    assert.match(t, /🟩🟩🟩🟩🟩🟩🟩 7\/7 🔥7 — Оля/);
    assert.match(t, /Група: 100% днів зараховано/); // (7 + 3) / (7 + 3)
    assert.match(t, /Ідеальний тиждень \(7\/7\): 1 з 2/);
  } finally { globalThis.Date = RealDate; }
});

test("пізній учасник не отримує Фенікса за свій перший день", async () => {
  const { rewardsOf } = await import("../../shared/rewards.js");
  const days = [null, null, null, null, "done", "done", "done", ...Array(23).fill(null)];
  const ch = { startDate: "2026-11-10", currentDay: 7, totalDays: 30 };
  assert.equal(rewardsOf({ id: 1, days, startDay: 5 }, ch, new Map()).bonus.phoenix, 0);
  assert.equal(rewardsOf({ id: 1, days: ["done", "miss", "done", ...Array(27).fill(null)] }, { ...ch, currentDay: 3 }, new Map()).bonus.phoenix, 1);
});

test("пізній учасник: «пройшов» = 80% своїх днів; хто прийшов за < 14 днів до кінця — без оцінки", async () => {
  useClock();
  try {
    const { env, sent, addBot, pm, post, comment, click } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    for (let d = 1; d <= 30; d++) {
      at(new RealDate(RealDate.UTC(2026, 10, 9 + d, 8)).toISOString());
      await post(-100, 100 * d, `День ${d}`);
      if (d <= 23) await comment(-100, 100 * d + 1, 100 * d, "✅", { id: 7, first_name: "Оля" }); // 23/30 — не пройшла
      if (d >= 11 && d <= 26) await comment(-100, 100 * d + 2, 100 * d, "✅", { id: 9, first_name: "Ніна" }); // з 11-го: 16/20 — пройшла
      if (d >= 11 && d <= 25) await comment(-100, 100 * d + 3, 100 * d, "✅", { id: 10, first_name: "Іра" }); // з 11-го: 15/20 — ні
      if (d >= 20) await comment(-100, 100 * d + 4, 100 * d, "✅", { id: 11, first_name: "Макс" }); // з 20-го: 11 днів — без оцінки
    }
    at("2026-12-10T10:00:00Z");
    await click("c:1");
    assert.match(sent.at(-1).text, /: 1 з 3/);
    assert.match(sent.at(-1).text, /в останні 2 тижні: 1/);
    await click("cc:1:1");
    const fin = sent.filter((x) => x.chat_id === "-100" && x.method === "sendMessage").at(-1).text;
    assert.match(fin, /🏆 Пройшли: 1 з 3/);
    assert.match(fin, /🏆 Ніна — 16\/20 \(з 11-го дня\)/);
    assert.doesNotMatch(fin, /Оля|Іра|Макс —/);
    assert.match(fin, /Ще 1 приєдналися/);
    const base = await store(env.DB);
    const f = await base.finishedCounts();
    assert.equal(f.get(9), 1);
    assert.equal(f.get(7), undefined);
    assert.equal(f.get(10), undefined);
    assert.equal(f.get(11), undefined);
  } finally { globalThis.Date = RealDate; }
});

test("finishRule: 24/30 з першого дня, 16/20 з 11-го, 12/14 з 17-го, з 18-го — без оцінки", async () => {
  const { finishRule } = await import("../streams.js");
  assert.deepEqual(finishRule(1), { span: 30, need: 24 });
  assert.deepEqual(finishRule(11), { span: 20, need: 16 });
  assert.deepEqual(finishRule(17), { span: 14, need: 12 });
  assert.deepEqual(finishRule(18), { span: 13, need: null });
});

test("➕ Додати учасника: переслане повідомлення → анкета → запис; відмітки в групі — їй; перший день — день додавання", async () => {
  useClock();
  try {
    const { env, sent, upd, addBot, pm, post, comment, click, lastMenu } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    at("2026-11-21T10:00:00Z"); // день 12
    const fwd = (origin, extra = {}) => upd({ message: { date: sec(), message_id: 9000 + sent.length, chat: { id: 42, type: "private" }, from: { id: 42 }, forward_origin: origin, ...extra } });

    // учасник не може ні відкрити, ні натиснути
    await click("a:1", 77);
    assert.equal(sent.filter((x) => x.chat_id === 77).length, 0);

    await click("a:1");
    assert.match(lastMenu().text, /Перешли мені будь-яке повідомлення/);
    await pm("просто текст");
    assert.match(lastMenu().text, /Це не переслане повідомлення/);
    await fwd({ type: "hidden_user", sender_user_name: "Ліза" }, { text: "привіт" });
    assert.match(lastMenu().text, /Ліза приховала свій акаунт/);
    await fwd({ type: "user", sender_user: { id: 55, first_name: "Ніна", last_name: "Коваль" } }, { sticker: {} }); // навіть стікер
    assert.match(lastMenu().text, /👤 Ніна К\./);
    await pm("Ніна\nЧитати");
    assert.match(lastMenu().text, /Не розібрав анкету/);
    await pm("1. Ніна\n2. Читати\n3. 5 сторінок\n4. Для себе");
    assert.match(lastMenu().text, /Записати в «Листопад 2026»\?/);
    assert.match(lastMenu().text, /перший день — 12-й/);
    await click("ay:1");
    assert.match(lastMenu().text, /✅ Ніна тепер у «Листопад 2026»/);

    let p = (await participantsPayload(env)).participants.find((x) => x.id === 55 || x.name === "Ніна");
    assert.ok(p, "є на сайті");
    assert.equal(p.habit, "Читати");
    assert.equal(p.startDay, 12);

    // її відмітка в групі зараховується їй, дублю немає
    await post(-100, 1200, "День 12");
    await comment(-100, 1201, 1200, "✅", { id: 55, first_name: "Ніна", last_name: "Коваль" });
    const all = (await participantsPayload(env)).participants;
    assert.equal(all.filter((x) => x.name === "Ніна").length, 1);
    p = all.find((x) => x.name === "Ніна");
    assert.equal(p.days[11], "done");

    // повторне додавання: «вже в потоці», анкету можна залишити
    await click("a:1");
    await fwd({ type: "user", sender_user: { id: 55, first_name: "Ніна", last_name: "Коваль" } }, { text: "x" });
    assert.match(lastMenu().text, /вже в «Листопад 2026»/);
    assert.ok(kbText(lastMenu()).some((b) => b.startsWith("Залишити цю анкету|ak:1")));
    await click("ak:1");
    assert.match(lastMenu().text, /вже в потоці — перший день не зміниться/);
    await click("ay:1");
    assert.match(lastMenu().text, /вже була в потоці — анкету оновлено/);
    assert.equal((await participantsPayload(env)).participants.find((x) => x.name === "Ніна").startDay, 12);
  } finally { globalThis.Date = RealDate; }
});

test("доданий на 13-й день не може відмітити «День 1»; вчорашній (12-й) — можна; учасники з першого дня — як раніше", async () => {
  useClock();
  try {
    const { env, sent, upd, addBot, pm, post, comment, click } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    at("2026-11-10T08:00:00Z");
    await post(-100, 100, "День 1");
    await comment(-100, 101, 100, "✅", { id: 1, first_name: "Аліна" });
    at("2026-11-21T08:00:00Z"); await post(-100, 1200, "День 12");
    at("2026-11-22T08:00:00Z"); await post(-100, 1300, "День 13");
    // адмін додає Юлію на 13-й день
    await click("a:1");
    await upd({ message: { date: sec(), message_id: 7000, chat: { id: 42, type: "private" }, from: { id: 42 }, forward_origin: { type: "user", sender_user: { id: 5, first_name: "Юлія" } }, text: "привіт" } });
    await pm("1. Юлія\n2. Зарядка\n3. 20 хв\n4. Здоровʼя");
    await click("ay:1");
    at("2026-11-22T09:45:00Z");
    await comment(-100, 1301, 100, "✅ зроблено", { id: 5, first_name: "Юлія" }); // під постом «День 1» — ні
    const base = await store(env.DB);
    assert.match((await base.all()).lastSkip.reason, /день 1 раніше, ніж людина прийшла в потік \(день 13\)/);
    await comment(-100, 1302, 1200, "✅", { id: 5, first_name: "Юлія" }); // вчора — так
    await comment(-100, 1303, 1300, "✅", { id: 5, first_name: "Юлія" });
    const p = (await participantsPayload(env)).participants;
    const j = p.find((x) => x.name === "Юлія");
    assert.equal(j.days[0], null);
    assert.equal(j.days[11], "done");
    assert.equal(j.days[12], "done");
    assert.equal(j.startDay, 12);
    // Аліна з першого дня може досі дописати пропущений 1-й? — так, вона в потоці з 1-го
    await comment(-100, 1304, 100, "🟨", { id: 1, first_name: "Аліна" });
    assert.equal((await participantsPayload(env)).participants.find((x) => x.name === "Аліна").days[0], "min");
  } finally { globalThis.Date = RealDate; }
});

test("разове прибирання: відмітки до дня приходу в доданих з 21.11 видаляються; старих учасників не чіпає; лише раз", async () => {
  __resetSchemaForTests();
  const { fakeD1: f } = await import("./fake-d1.js");
  const DB = f();
  const base = await store(DB);
  const sid = await base.createStream({ name: "Листопад 2026", groupId: "-1", groupTitle: "Г", startDate: "2026-11-10" });
  const v = base.forStream(await base.stream(sid));
  // стара учасниця: прийшла 12.11 (день 3), дописала день 1 — не чіпаємо (joined до 21.11)
  globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [RealDate.parse("2026-11-12T08:00:00Z")])); } static now() { return RealDate.parse("2026-11-12T08:00:00Z"); } };
  await v.touchParticipant(1, "Аліна"); await v.saveCheckin(1, 1, "done", null, "✅", 1);
  // Юлія: додана 22.11 (день 13), «День 1» + «День 13»
  globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [RealDate.parse("2026-11-22T09:45:00Z")])); } static now() { return RealDate.parse("2026-11-22T09:45:00Z"); } };
  await v.touchParticipant(5, "Юлія"); await v.saveCheckin(5, 1, "done", null, "✅", 2); await v.saveCheckin(5, 13, "done", null, "✅", 3);
  const dayOf = (start, at) => Math.round((RealDate.parse(at.slice(0, 10)) - RealDate.parse(start)) / 864e5) + 1;
  assert.equal(await base.cleanupEarlyCheckinsOnce(dayOf), 1);
  assert.equal(await base.cleanupEarlyCheckinsOnce(dayOf), null, "вдруге не запускається");
  const { marks } = await v.participantsWithCheckins();
  const has = (u, d) => marks.some((m) => m.userId === u && m.day === d);
  assert.ok(has(1, 1), "Аліна не зачеплена");
  assert.ok(!has(5, 1), "«День 1» Юлії прибрано");
  assert.ok(has(5, 13));
  globalThis.Date = RealDate;
});

test("📌 кнопки під постом дня: вимкнено за замовчуванням; увімкнення ставить під сьогоднішній пост; натискання зараховує, оновлює список; правила ті самі", async () => {
  useClock();
  try {
    const { env, sent, upd, addBot, pm, post, comment, click, lastMenu } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    at("2026-11-10T08:00:00Z");
    await post(-100, 100, "День 1");
    await comment(-100, 101, 100, "✅", { id: 7, first_name: "Оля" });
    at("2026-12-03T08:00:00Z"); // день 24
    await post(-100, 2400, "День 24");
    const btnMsgs = () => sent.filter((x) => x.method === "sendMessage" && String(x.chat_id) === "-100" && /відмітитись одним дотиком/.test(x.text));
    assert.equal(btnMsgs().length, 0, "без увімкнення кнопок немає");

    // адмінка: увімкнути → кнопки під сьогоднішнім постом
    await click("bt:1");
    assert.match(lastMenu().text, /вимкнено/);
    await click("bu:1");
    assert.match(lastMenu().text, /увімкнено/);
    assert.match(lastMenu().text, /Додала кнопки під пост «День 24»/);
    assert.equal(btnMsgs().length, 1);
    const b = btnMsgs()[0];
    assert.equal(b.reply_parameters.message_id, 2400);
    assert.match(b.text, /Ще ніхто не відмітився/);
    assert.deepEqual(b.reply_markup.inline_keyboard[0].map((k) => k.callback_data), ["ck:1:24:d", "ck:1:24:m", "ck:1:24:x"]);
    const base = await store(env.DB);
    const realBtn = await base.threadButton(-100, 2400);
    assert.ok(realBtn);

    // повторне увімкнення/вимкнення не дублює
    await click("bu:1"); await click("bu:1");
    assert.equal(btnMsgs().length, 1);
    assert.match(lastMenu().text, /кнопки вже є/);

    // учасниця натискає ✅ → коментар з кнопками «спускається» вниз зі звуком, старий видаляється
    const press = async (data, from) => upd({ callback_query: { id: "q" + Math.random(), from, data, message: { message_id: await base.threadButton(-100, 2400), chat: { id: -100, type: "supergroup" } } } });
    const lastBtnSend = () => btnMsgs().at(-1);
    await press("ck:1:24:d", { id: 7, first_name: "Оля" });
    let toast = sent.filter((x) => x.method === "answerCallbackQuery").at(-1);
    assert.equal(toast.text, "✅ День 24 зараховано!");
    let p = (await participantsPayload(env)).participants.find((x) => x.name === "Оля");
    assert.equal(p.days[23], "done");
    assert.equal(btnMsgs().length, 2, "новий коментар унизу");
    assert.equal(lastBtnSend().disable_notification, undefined, "зі звуком");
    assert.equal(lastBtnSend().reply_parameters.message_id, 2400);
    assert.match(lastBtnSend().text, /Відмітились \(1 з 1\):\nОля ✅/);
    assert.deepEqual(sent.filter((x) => x.method === "deleteMessage").map((x) => x.message_id), [realBtn]);
    const btn2 = await base.threadButton(-100, 2400);
    assert.notEqual(btn2, realBtn);

    // передумала → 🟨 (за 30 хв ще не минуло) — тихо редагуємо той самий
    at("2026-12-03T08:10:00Z");
    await press("ck:1:24:m", { id: 7, first_name: "Оля" });
    p = (await participantsPayload(env)).participants.find((x) => x.name === "Оля");
    assert.equal(p.days[23], "min");
    assert.equal(btnMsgs().length, 2);
    let edit = sent.filter((x) => x.method === "editMessageText" && String(x.chat_id) === "-100").at(-1);
    assert.equal(edit.message_id, btn2);
    assert.match(edit.text, /Оля 🟨/);

    // відмітка текстом — лише тихе оновлення списку
    await comment(-100, 2401, 2400, "❌ сьогодні не вийшло", { id: 9, first_name: "Макс" });
    assert.equal(btnMsgs().length, 2);
    assert.match(sent.filter((x) => x.method === "editMessageText" && String(x.chat_id) === "-100").at(-1).text, /Відмітились \(2 з 2\):\nОля 🟨 · Макс ❌/);

    // через 30+ хв нове натискання → знову вниз зі звуком
    at("2026-12-03T08:40:00Z");
    await press("ck:1:24:d", { id: 9, first_name: "Макс" });
    assert.equal(btnMsgs().length, 3);
    assert.match(lastBtnSend().text, /Оля 🟨 · Макс ✅/);
    assert.equal(sent.filter((x) => x.method === "deleteMessage").at(-1).message_id, btn2);

    // новенький тисне кнопку старого дня (День 1) — ні
    await press("ck:1:1:d", { id: 11, first_name: "Ніна" });
    toast = sent.filter((x) => x.method === "answerCallbackQuery").at(-1);
    assert.match(toast.text, /до того, як ти приєднався/);
    assert.equal((await participantsPayload(env)).participants.find((x) => x.name === "Ніна"), undefined);

    // підроблена кнопка з чужої групи / чужого потоку
    await upd({ callback_query: { id: "z", from: { id: 7, first_name: "Оля" }, data: "ck:1:24:d", message: { message_id: 5, chat: { id: -999, type: "supergroup" } } } });
    assert.equal(sent.filter((x) => x.method === "answerCallbackQuery").at(-1).text, "Ця кнопка вже не працює");

    // натискання кнопки не відкриває адмінку і не відповідає в особисті
    assert.equal(sent.filter((x) => x.chat_id === 7 || x.chat_id === "7").length, 0);

    // новий пост дня → кнопки зʼявляються самі
    at("2026-12-04T08:00:00Z");
    await post(-100, 2500, "День 25");
    assert.equal(btnMsgs().length, 4);
    assert.equal(btnMsgs().at(-1).reply_parameters.message_id, 2500);
    assert.equal(btnMsgs().at(-1).disable_notification, true, "перший коментар з кнопками — тихо");
    // той самий пост ще раз (редагування) — без дубля
    await upd({ edited_message: { date: sec(), message_id: 2500, chat: { id: -100, type: "supergroup" }, is_automatic_forward: true, sender_chat: { id: -1 }, text: "День 25 (оновлено)" } });
    assert.equal(btnMsgs().length, 4);

    // вимкнути → нові пости без кнопок
    await click("bu:1");
    at("2026-12-05T08:00:00Z");
    await post(-100, 2600, "День 26");
    assert.equal(btnMsgs().length, 4);
  } finally { globalThis.Date = RealDate; }
});

test("адмінів не рахуємо: кнопка → «Ти адмін»; ✅ коментарем і анкета — пропуск; разове прибирання тестових відміток адміна", async () => {
  useClock();
  try {
    const { env, sent, upd, addBot, pm, post, comment, click } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    at("2026-11-10T08:00:00Z");
    await post(-100, 100, "День 1");
    await comment(-100, 101, 100, "✅", { id: 7, first_name: "Оля" });
    at("2026-12-03T08:00:00Z");
    await post(-100, 2400, "День 24");
    await click("bu:1");
    const base = await store(env.DB);
    const btn = await base.threadButton(-100, 2400);
    const press = (data, from) => upd({ callback_query: { id: "q" + Math.random(), from, data, message: { message_id: btn, chat: { id: -100, type: "supergroup" } } } });

    await press("ck:1:24:d", { id: 42, first_name: "Іван" });
    assert.equal(sent.filter((x) => x.method === "answerCallbackQuery").at(-1).text, "Ти адмін — тебе не рахую 🙂");
    await comment(-100, 2401, 2400, "✅ зробив", { id: 42, first_name: "Іван" });
    await comment(-100, 2402, 2400, "1. Іван\n2. Біг\n3. 10 хв\n4. Для себе", { id: 42, first_name: "Іван" });
    const names = (await participantsPayload(env)).participants.map((x) => x.name);
    assert.deepEqual(names, ["Оля"]);

    // учасниця далі нормально
    await press("ck:1:24:d", { id: 7, first_name: "Оля" });
    assert.equal(sent.filter((x) => x.method === "answerCallbackQuery").at(-1).text, "✅ День 24 зараховано!");
  } finally { globalThis.Date = RealDate; }
});

test("разове прибирання адміна: лише якщо всі його відмітки з 03.12; справжній учасник-адмін не чіпається", async () => {
  __resetSchemaForTests();
  const { fakeD1: f } = await import("./fake-d1.js");
  const DB = f();
  const base = await store(DB);
  const sid = await base.createStream({ name: "Листопад 2026", groupId: "-1", groupTitle: "Г", startDate: "2026-11-10" });
  const v = base.forStream(await base.stream(sid));
  const clock = (iso) => { globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [RealDate.parse(iso)])); } static now() { return RealDate.parse(iso); } }; };
  clock("2026-11-15T08:00:00Z"); await v.touchParticipant(50, "Старий адмін"); await v.saveCheckin(50, 6, "done", null, "✅", 1);
  clock("2026-12-03T19:20:00Z"); await v.touchParticipant(42, "Іван"); await v.saveCheckin(42, 24, "done", null, "✅ зроблено", null);
  await v.touchParticipant(7, "Оля"); await v.saveCheckin(7, 24, "done", null, "✅", 2);
  await base.set({ admins: ["42", "50"] });
  assert.deepEqual(await base.purgeTestAdminsOnce(["42", "50"]), [42]);
  assert.equal(await base.purgeTestAdminsOnce(["42", "50"]), null);
  const { people } = await v.participantsWithCheckins();
  assert.deepEqual(people.map((p) => p.userId).sort((a, b) => a - b), [7, 50]);
  globalThis.Date = RealDate;
});

test("сайт: після закриття — результати завершеного; майбутній потік не ховає їх до старту; потім — новий; архів за ?stream", async () => {
  useClock();
  try {
    const { env, addBot, pm, post, comment, click } = await setup();
    await addBot(-100, "Основна");
    await pm("/date 10.11.2026");
    for (let d = 1; d <= 30; d++) {
      at(new RealDate(RealDate.UTC(2026, 10, 9 + d, 8)).toISOString());
      await post(-100, 100 * d, `День ${d}`);
      await comment(-100, 100 * d + 1, 100 * d, "✅", { id: 7, first_name: "Оля" });
      if (d <= 20) await comment(-100, 100 * d + 2, 100 * d, "✅", { id: 9, first_name: "Макс" });
    }
    // поки йде — без result, зі списком потоків
    let p = await participantsPayload(env);
    assert.equal(p.stream.status, "active");
    assert.equal(p.participants[0].result, undefined);
    assert.deepEqual(p.streams.map((x) => x.name), ["Листопад 2026"]);

    at("2026-12-11T10:00:00Z");
    await click("c:1"); await click("cc:1:0");
    p = await participantsPayload(env);
    assert.equal(p.stream.status, "closed");
    assert.deepEqual(p.participants.map((x) => [x.name, x.result]), [["Оля", { days: 30, finished: true }], ["Макс", { days: 20, finished: false }]]);

    // створили грудневий (старт 14.12) — до старту сайт усе ще показує листопадові результати
    const base = await store(env.DB);
    const dec = await base.createStream({ name: "Грудень 2026", groupId: "-100", groupTitle: "Основна", startDate: "2026-12-14" });
    p = await participantsPayload(env);
    assert.equal(p.stream.name, "Листопад 2026");
    assert.deepEqual(p.streams.map((x) => x.name), ["Грудень 2026", "Листопад 2026"]);

    // стартував грудень — за замовчуванням він; листопад — за ?stream=1
    at("2026-12-14T08:00:00Z");
    p = await participantsPayload(env);
    assert.equal(p.stream.id, dec);
    assert.equal(p.participants.length, 0);
    p = await participantsPayload(env, 1);
    assert.equal(p.stream.name, "Листопад 2026");
    assert.equal(p.participants.length, 2);
    assert.equal(p.challenge.startDate, "2026-11-10");
    // неіснуючий потік → за замовчуванням
    assert.equal((await participantsPayload(env, 999)).stream.id, dec);
  } finally { globalThis.Date = RealDate; }
});
