// ── Module imports ───────────────────────────
const express = require('express');
const path = require('path');

// .env 로드 (로컬용: 이 폴더부터 위로 올라가며 가장 가까운 .env를 씀. Vercel에서는 대시보드 환경변수 사용)
for (let dir = __dirname; ; dir = path.dirname(dir)) {
  try { process.loadEnvFile(path.join(dir, '.env')); break; } catch { /* 없으면 상위 폴더로 */ }
  if (path.dirname(dir) === dir) break;
}

// ── App init & config ────────────────────────
const app = express();
const PORT = process.env.PORT || 3000;
const FAL_KEY = (process.env.FAL_API_KEY || process.env.FAL_KEY || '').trim();
const FAL_MODEL = 'google/nano-banana-3/edit';       // 사진 + 지시문 → 이미지 편집
const FAL_APP = 'google/nano-banana-3';              // 큐 상태 조회는 앱 단위 경로를 씀
const FAL_QUEUE = 'https://queue.fal.run';
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;             // data URL 기준 (클라이언트가 1024px로 줄여서 보냄)

// ── In-memory data stores ────────────────────
// requestId → { createdAt, preset } : 서버리스에서는 인스턴스가 바뀌면 비어 있을 수 있어 조회 시 필수로 쓰지 않음
const jobs = new Map();

// ── Prompt presets ───────────────────────────
const STYLE_PROMPTS = {
  pastel: 'soft pastel claymation figure, matte plasticine with gentle fingerprint texture, rounded chubby proportions, creamy muted pastel colors',
  toy: 'glossy vinyl toy figure, smooth shiny plastic surface with bright specular highlights, vivid saturated colors, chibi proportions',
  terracotta: 'hand-sculpted terracotta clay figure, warm baked reddish-brown earth tones, visible tool marks and slightly rough fired-clay texture',
  stopmotion: 'stop-motion animation puppet made of plasticine, handcrafted look with tiny imperfections, warm retro film lighting, miniature set feel',
};
const BACKGROUND_PROMPTS = {
  peach: 'a smooth soft peach-orange studio backdrop',
  mint: 'a smooth soft mint-green studio backdrop',
  sky: 'a smooth soft sky-blue studio backdrop',
  lilac: 'a smooth soft lilac-purple studio backdrop',
};

function buildPrompt(style, background, strength) {
  const level = strength < 0.34
    ? 'Keep the face shape and proportions very close to the photo, only change the material to clay.'
    : strength < 0.67
      ? 'Simplify the features a little into a cute sculpted figure while keeping the person clearly recognizable.'
      : 'Exaggerate into a very cute, big-headed, round sculpted figurine while keeping hairstyle, clothing colors and key features recognizable.';
  return [
    `Transform the person in this photo into a 3D ${STYLE_PROMPTS[style]}.`,
    level,
    'Keep the same pose, framing, hairstyle, outfit and colors as the original photo.',
    `Place the figure in front of ${BACKGROUND_PROMPTS[background]} with soft studio lighting, gentle shadows and shallow depth of field, like a high-quality 3D render.`,
    'No text, no watermark, no logos.',
  ].join(' ');
}

// ── Helpers ──────────────────────────────────
async function falFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { Authorization: `Key ${FAL_KEY}`, 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 300) }; }
  return { ok: res.ok, status: res.status, body };
}

function falErrorMessage(status, body) {
  if (status === 401 || status === 403) return 'fal API 키가 올바르지 않아요. .env의 FAL_API_KEY를 확인해 주세요.';
  if (status === 402) return 'fal 크레딧이 부족해요. fal.ai에서 잔액을 확인해 주세요.';
  if (status === 422) return '사진이나 요청 형식을 fal이 받아들이지 않았어요. 다른 사진으로 시도해 주세요.';
  if (status === 429) return '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.';
  const detail = body && (body.detail?.[0]?.msg || body.detail || body.message);
  return typeof detail === 'string' ? `이미지 생성 실패: ${detail}` : '이미지 생성 서버에서 오류가 났어요.';
}

const REQUEST_ID_RE = /^[0-9a-f-]{16,64}$/i;

// ── Middleware ───────────────────────────────
app.use(express.json({ limit: '8mb' }));
// 정적 파일은 index.html 하나뿐이라 폴더 전체를 열지 않음 (server.js·.env·node_modules 노출 방지)
// → 아래 SPA fallback이 index.html을 내려 줌

// ── API routes ───────────────────────────────
// GET: 서버 상태 (키 설정 여부만 알려 줌, 키 값은 절대 내보내지 않음)
app.get('/api/health', (_req, res) => {
  res.json({ success: true, data: { aiReady: Boolean(FAL_KEY), model: FAL_MODEL } });
});

// GET: 생성 작업 상태 조회 → 완료되면 이미지 URL 반환
app.get('/api/generate/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!REQUEST_ID_RE.test(id)) return res.status(400).json({ success: false, message: '잘못된 작업 ID예요.' });
    if (!FAL_KEY) return res.status(503).json({ success: false, message: '서버에 FAL_API_KEY가 설정되지 않았어요.' });

    const st = await falFetch(`${FAL_QUEUE}/${FAL_APP}/requests/${id}/status`);
    if (!st.ok) return res.status(502).json({ success: false, message: falErrorMessage(st.status, st.body) });

    const status = st.body?.status; // IN_QUEUE | IN_PROGRESS | COMPLETED
    if (status !== 'COMPLETED') {
      return res.json({ success: true, data: { status, queuePosition: st.body?.queue_position ?? null } });
    }

    const result = await falFetch(`${FAL_QUEUE}/${FAL_APP}/requests/${id}`);
    if (!result.ok) return res.status(502).json({ success: false, message: falErrorMessage(result.status, result.body) });

    const image = result.body?.images?.[0];
    if (!image?.url) return res.status(502).json({ success: false, message: '결과 이미지가 비어 있어요. 다시 시도해 주세요.' });

    jobs.delete(id);
    res.json({
      success: true,
      data: {
        status: 'COMPLETED',
        imageUrl: image.url,
        width: image.width ?? null,
        height: image.height ?? null,
        cost: result.body?.usage?.cost ?? null,
      },
    });
  } catch (err) { next(err); }
});

// POST: 사진 + 스타일 → fal 큐에 생성 작업 등록
app.post('/api/generate', async (req, res, next) => {
  try {
    if (!FAL_KEY) return res.status(503).json({ success: false, message: '서버에 FAL_API_KEY가 설정되지 않았어요.' });

    const { image, style = 'pastel', background = 'peach', strength = 0.6 } = req.body || {};
    if (typeof image !== 'string' || !/^data:image\/(png|jpe?g|webp);base64,/.test(image)) {
      return res.status(400).json({ success: false, message: '사진(data URL, PNG/JPG/WEBP)이 필요해요.' });
    }
    if (image.length > MAX_IMAGE_BYTES) {
      return res.status(413).json({ success: false, message: '사진이 너무 커요. 더 작은 사진으로 시도해 주세요.' });
    }
    if (!STYLE_PROMPTS[style]) return res.status(400).json({ success: false, message: '알 수 없는 스타일이에요.' });
    if (!BACKGROUND_PROMPTS[background]) return res.status(400).json({ success: false, message: '알 수 없는 배경이에요.' });
    const s = Number(strength);
    if (!Number.isFinite(s) || s < 0 || s > 1) return res.status(400).json({ success: false, message: 'strength는 0~1 사이여야 해요.' });

    const prompt = buildPrompt(style, background, s);
    const sub = await falFetch(`${FAL_QUEUE}/${FAL_MODEL}`, {
      method: 'POST',
      body: JSON.stringify({
        prompt,
        image_urls: [image],
        num_images: 1,
        aspect_ratio: '1:1',
        resolution: '1K',
        output_format: 'png',
      }),
    });
    if (!sub.ok || !sub.body?.request_id) {
      console.error('fal submit failed', sub.status, JSON.stringify(sub.body).slice(0, 500));
      return res.status(502).json({ success: false, message: falErrorMessage(sub.status, sub.body) });
    }

    jobs.set(sub.body.request_id, { createdAt: Date.now(), style });
    res.status(201).json({ success: true, data: { requestId: sub.body.request_id, prompt } });
  } catch (err) { next(err); }
});

// ── SPA fallback (Express 5 문법) ─────────────
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── Error handler ────────────────────────────
app.use((err, _req, res, _next) => {
  console.error(err);
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: '사진이 너무 커요. 더 작은 사진으로 시도해 주세요.' });
  }
  res.status(500).json({ success: false, message: '서버 내부 오류가 났어요.' });
});

// Local: 서버 시작 / Vercel: app export
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`말랑공방 서버: http://localhost:${PORT}`);
    console.log(FAL_KEY ? 'fal API 키 확인됨 (AI 생성 사용 가능)' : '⚠️ FAL_API_KEY 없음 (데모 필터만 사용 가능)');
  });
}
module.exports = app;
