// Two tiny in-memory helpers. Each server process keeps its own copy, which is exactly right for one
// Node server (Railway) and a useful best effort on serverless hosts, where the real brakes are the
// checks against GitHub itself (maximum active builds) and the upload size limit.

// Allows `limit` hits per `windowMs` for each key. peek() looks, hit() counts.
export function createRateLimiter({ limit, windowMs, now = Date.now }) {
  const seen = new Map(); // key -> timestamps (ms) inside the window

  const fresh = (key) => {
    const t = now();
    const list = (seen.get(key) || []).filter((x) => t - x < windowMs);
    if (list.length) seen.set(key, list); else seen.delete(key);
    return list;
  };

  return {
    peek(key) {
      const list = fresh(key);
      if (list.length < limit) return { allowed: true, retryAfterSec: 0 };
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((list[0] + windowMs - now()) / 1000)) };
    },
    hit(key) {
      const list = fresh(key);
      list.push(now());
      seen.set(key, list);
      if (seen.size > 5000) for (const k of seen.keys()) { fresh(k); if (seen.size <= 4000) break; }
    },
  };
}

// Remembers a value for ttlMs. Stops many visitors polling the same build from each costing a GitHub call.
export function createTtlCache({ ttlMs, max = 500, now = Date.now }) {
  const map = new Map();
  return {
    get(key) {
      const hit = map.get(key);
      if (!hit) return undefined;
      if (now() - hit.at > (hit.ttl ?? ttlMs)) { map.delete(key); return undefined; }
      return hit.value;
    },
    set(key, value, ttl) {
      if (map.size >= max) map.delete(map.keys().next().value);
      map.set(key, { value, at: now(), ttl });
    },
  };
}
