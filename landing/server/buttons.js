// Кнопки ✅ / 🟨 / ❌ під постом дня в групі: бот пише один коментар з кнопками,
// хто натиснув — тому й зараховується день; той самий коментар показує, хто вже відмітився.
import { TOTAL_DAYS } from "./parse.js";

export const BTN_STATUS = { d: "done", m: "min", x: "miss" };
const ICON = { done: "✅", min: "🟨", miss: "❌" };
const LABEL = { done: "✅ зроблено", min: "🟨 мінімум", miss: "❌ пропуск" };
export const statusText = (s) => LABEL[s];

/** ck:<потік>:<день>:<d|m|x> */
export const parseButton = (data) => {
  const m = /^ck:(\d+):(\d+):([dmx])$/.exec(data || "");
  return m ? { sid: +m[1], day: +m[2], status: BTN_STATUS[m[3]] } : null;
};

export const dayKeyboard = (sid, day) => ({
  inline_keyboard: [[
    { text: "✅ Зроблено", callback_data: `ck:${sid}:${day}:d` },
    { text: "🟨 Мінімум", callback_data: `ck:${sid}:${day}:m` },
    { text: "❌ Пропуск", callback_data: `ck:${sid}:${day}:x` },
  ]],
});

/** Текст коментаря з кнопками: хто вже відмітився за цей день */
export async function dayButtonsText(v, day) {
  const { people, marks } = await v.participantsWithCheckins();
  const st = new Map(marks.filter((m) => m.day === day).map((m) => [m.userId, m.status]));
  const done = people.filter((p) => st.has(p.userId));
  const head = `📌 День ${day} — відмітитись одним дотиком`;
  if (!done.length) return `${head}\n\nЩе ніхто не відмітився — будь першим 💗`;
  const list = done.map((p) => `${p.name || p.tgName} ${ICON[st.get(p.userId)]}`).join(" · ");
  return `${head}\n\nВідмітились (${done.length} з ${people.length}):\n${list}`;
}

/** Написати коментар з кнопками під постом дня (якщо його ще немає) */
export async function postDayButtons(api, v, sid, chatId, rootId, day) {
  if (!day || day < 1 || day > TOTAL_DAYS) return null;
  if (await v.threadButton(chatId, rootId)) return null;
  const r = await api.call("sendMessage", {
    chat_id: chatId,
    text: await dayButtonsText(v, day),
    reply_parameters: { message_id: rootId, allow_sending_without_reply: true },
    reply_markup: dayKeyboard(sid, day),
    disable_notification: true,
  });
  if (r?.message_id) await v.setThreadButton(chatId, rootId, r.message_id);
  return r?.message_id ?? null;
}

/** Оновити список під кнопками (після відмітки кнопкою або коментарем) */
export async function refreshDayButtons(api, v, sid, chatId, day) {
  const root = await v.dayThread(chatId, day);
  const btn = root && (await v.threadButton(chatId, root));
  if (!btn) return;
  await api.call("editMessageText", {
    chat_id: chatId, message_id: btn, text: await dayButtonsText(v, day), reply_markup: dayKeyboard(sid, day),
  }).catch(() => {}); // «message is not modified» тощо — не страшно
}
