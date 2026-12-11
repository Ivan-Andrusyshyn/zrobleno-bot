// Cloudflare Pages Function: дані для лендінгу → GET /api/participants
// Відповідь кешується на 60 с, тож база не читається на кожен перегляд.
import { participantsPayload } from "../../server/handler.js";

export async function onRequestGet({ request, env, waitUntil }) {
  const cache = caches.default;
  const sid = Number(new URL(request.url).searchParams.get("stream")) || null; // ?stream=ID — архів потоку
  const key = new Request(new URL(`/api/participants${sid ? `?stream=${sid}` : ""}`, request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    const res = Response.json(await participantsPayload(env, sid), {
      headers: { "cache-control": "public, max-age=60", "access-control-allow-origin": "*" },
    });
    waitUntil(cache.put(key, res.clone()));
    return res;
  } catch (e) {
    console.error(e);
    return Response.json({ error: "server error" }, { status: 500 });
  }
}
