/* =============================================================================
 * /api/vision —— 语文专项：扫描版试卷页面识别
 * -----------------------------------------------------------------------------
 * 模型：智谱 GLM-4.6V-Flash（官方定价页标注输入/输出/缓存全部免费）
 * 文档：https://docs.bigmodel.cn/cn/guide/models/free/glm-4.6v-flash
 *
 * 为什么单独开一个端点：
 *  - /api/ai 只放行文本模型，图片消息会被当成普通 JSON 字段丢掉；
 *  - 视觉接口固定锁死 open.bigmodel.cn，不做开放代理；
 *  - Key 优先用请求里用户自己填的，其次用 Cloudflare 环境变量 BIGMODEL_API_KEY，
 *    最后回退到内置免费 Key（BUILTIN_KEY），实现零配置直接可用。
 *
 * 免费档并发只有 1 条：GLM-4.6V-Flash 撞上 429「访问量过大」时，
 * 自动降级到同样免费的 GLM-4V-Flash（同 Key、并发池独立），用户无感。
 *
 * 入参：{ prompt, images: ["<base64>"], model?, key? }
 * 出参：{ ok: true, text, model, usage } 或 { error: { message } }
 * ========================================================================== */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const BASE = "https://open.bigmodel.cn/api/paas/v4";
const PRIMARY = "glm-4.6v-flash"; // 主力：识别更强，128K 上下文
const FALLBACK = "glm-4v-flash"; // 备胎：同样免费，独立并发池，max_tokens≤1024
const MODELS = new Set([PRIMARY, FALLBACK]);
const MAX_IMAGES = 1; // 一次只送一页，避免整卷超长导致漏题

// 主模型限流/报错时自动依次尝试的队列（去重，保留顺序）
function modelChain(requested) {
  const chain = [];
  for (const m of [requested, PRIMARY, FALLBACK]) {
    if (MODELS.has(m) && !chain.includes(m)) chain.push(m);
  }
  return chain;
}

// 内置免费 Key：智谱 GLM-4.6V-Flash，官方标注输入/输出全免费。
// 放在服务端，浏览器看不到；用户自填的 Key / Cloudflare 环境变量优先于它。
const BUILTIN_KEY = "ffc99ec1c27246468ecc23a7a671fa6a.C0p4STIUbtSYufdg";

function json(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });
}

function messageOf(j) {
  const m = j && j.choices && j.choices[0] && j.choices[0].message;
  const c = m && m.content;
  if (Array.isArray(c)) {
    return c
      .map((p) => (typeof p === "string" ? p : p && (p.text || p.content) || ""))
      .join("");
  }
  return typeof c === "string" ? c : "";
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  let payload;
  try {
    payload = await request.json();
  } catch (e) {
    return json(400, { error: { message: "请求体不是合法 JSON" } });
  }

  const model = String(payload.model || "glm-4.6v-flash").trim();
  if (!MODELS.has(model)) {
    return json(400, { error: { message: `不支持的视觉模型：${model}` } });
  }

  const prompt = String(payload.prompt || "").trim();
  const raw = Array.isArray(payload.images) ? payload.images : [];
  if (!prompt || !raw.length) {
    return json(400, { error: { message: "缺少 prompt 或 images" } });
  }

  const images = raw
    .slice(0, MAX_IMAGES)
    .map((s) => String(s || "").replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "").trim())
    .filter(Boolean);
  if (!images.length) {
    return json(400, { error: { message: "图片数据为空" } });
  }

  const key =
    String(payload.key || "").trim() ||
    String(env.BIGMODEL_API_KEY || env.GLM_API_KEY || "").trim() ||
    BUILTIN_KEY;

  const body = {
    model,
    messages: [
      {
        role: "user",
        content: [
          ...images.map((b64) => ({ type: "image_url", image_url: { url: b64 } })),
          { type: "text", text: prompt },
        ],
      },
    ],
    temperature: 0,
    max_tokens: 6000,
  };

  const chain = modelChain(model);
  const problems = [];

  for (let i = 0; i < chain.length; i += 1) {
    const m = chain[i];
    const attemptBody = {
      ...body,
      model: m,
      // glm-4v-flash 的 max_tokens 上限是 1024，超限会报「max_tokens参数非法」
      max_tokens: m === FALLBACK ? 1024 : 6000,
    };
    try {
      const res = await fetch(`${BASE}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(attemptBody),
      });
      const text = await res.text();

      if (!res.ok) {
        let msg = text.slice(0, 200);
        try {
          const j = JSON.parse(text);
          msg = (j.error && (j.error.message || j.error.code)) || msg;
        } catch (e) {}
        problems.push(`${m}: ${res.status} ${msg}`);
        continue; // 换下一个免费模型
      }

      const j = JSON.parse(text);
      const out = messageOf(j);
      if (!out.trim()) {
        problems.push(`${m}: 返回内容为空`);
        continue;
      }
      return json(200, { ok: true, text: out, model: m, usage: j.usage || null });
    } catch (err) {
      problems.push(`${m}: 请求失败 ${err.message}`);
    }
  }

  return json(502, {
    error: {
      message: `所有免费视觉模型都不可用（${problems.join("；")}）。请稍后重试。`,
    },
  });
}
