// ── Module imports ───────────────────────────
const express = require('express');
const path = require('path');

// .env 로드 (로컬용. Vercel에서는 대시보드 환경변수 사용)
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* .env 없음 */ }

// ── App init & config ────────────────────────
const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = (process.env.OPENWEATHER_API_KEY || '').trim();
const OWM = 'https://api.openweathermap.org';
const CACHE_TTL = 10 * 60 * 1000; // OpenWeather 데이터 갱신 주기(약 10분)에 맞춘 캐시

// ── In-memory data stores ────────────────────
const weatherCache = new Map(); // "lat,lon" → { at, data }
const geoCache = new Map();     // 검색어 → { at, data }

// ── Helpers ──────────────────────────────────
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const WIND_DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
const round1 = (n) => Math.round(n * 10) / 10;
const pad = (n) => String(n).padStart(2, '0');
const regionNames = new Intl.DisplayNames(['ko'], { type: 'region' });
const countryName = (code) => { try { return code ? regionNames.of(code) : ''; } catch { return code; } };

// OpenWeather 날씨 코드 → 앱의 condition 키
function toCondition(id) {
  if (id >= 200 && id < 300) return 'storm';
  if (id >= 300 && id < 600) return id === 511 ? 'snow' : 'rain';
  if (id >= 600 && id < 700) return 'snow';
  if (id >= 700 && id < 800) return 'fog';
  if (id === 800) return 'clear';
  if (id <= 802) return 'partly';
  return 'cloudy';
}

// 도시 현지 시각 (UTC 초 + 시차 초) → UTC 메서드로 읽는 Date
const localDate = (unixSec, tzSec) => new Date((unixSec + tzSec) * 1000);
const hhmm = (d) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
const dateKey = (d) => `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function owmFetch(endpoint, params) {
  const qs = new URLSearchParams({ ...params, appid: API_KEY });
  let res;
  try {
    res = await fetch(`${OWM}${endpoint}?${qs}`, { signal: AbortSignal.timeout(8000) });
  } catch (err) {
    console.error('OpenWeather 연결 실패:', err.cause?.code || err.name);
    throw new HttpError(502, 'OpenWeather 서버에 연결할 수 없어요. 네트워크를 확인해 주세요.');
  }
  if (res.status === 401) throw new HttpError(502, 'OpenWeather API 키가 유효하지 않거나 아직 활성화되지 않았어요.');
  if (res.status === 404) throw new HttpError(404, '해당 위치의 날씨 정보를 찾을 수 없어요.');
  if (res.status === 429) throw new HttpError(503, 'OpenWeather 호출 한도를 넘었어요. 잠시 후 다시 시도해 주세요.');
  if (!res.ok) throw new HttpError(502, `OpenWeather 응답 오류 (${res.status})`);
  return res.json();
}

// 세 API 응답을 클라이언트가 쓰는 하나의 구조로 합친다
function normalize(cur, fc, air) {
  const tz = cur.timezone;
  const now = localDate(Math.floor(Date.now() / 1000), tz);
  const isNight = (icon) => icon.endsWith('n');

  // 시간별: 3시간 간격 8개 (=24시간)
  const hourly = fc.list.slice(0, 8).map((h) => {
    const d = localDate(h.dt, tz);
    return {
      label: `${d.getUTCHours()}시`,
      temp: round1(h.main.temp),
      condition: toCondition(h.weather[0].id),
      night: isNight(h.weather[0].icon),
      pop: Math.round((h.pop || 0) * 100),
    };
  });
  hourly.unshift({
    label: '지금', temp: round1(cur.main.temp), condition: toCondition(cur.weather[0].id),
    night: isNight(cur.weather[0].icon), pop: hourly[0]?.pop ?? 0,
  });

  // 일별: 현지 날짜로 묶어서 최저/최고, 대표 날씨(낮 시간대 우선), 최대 강수확률
  const groups = new Map();
  for (const h of fc.list) {
    const d = localDate(h.dt, tz);
    const key = dateKey(d);
    if (!groups.has(key)) groups.set(key, { date: d, items: [] });
    groups.get(key).items.push({ ...h, hour: d.getUTCHours() });
  }
  const todayKey = dateKey(now);
  if (!groups.has(todayKey)) groups.set(todayKey, { date: now, items: [] });

  const daily = [...groups.entries()]
    .sort((a, b) => a[1].date - b[1].date)
    .map(([key, { date, items }], i) => {
      const temps = items.flatMap((h) => [h.main.temp_min, h.main.temp_max]);
      if (key === todayKey) temps.push(cur.main.temp);
      const daytime = items.filter((h) => h.hour >= 9 && h.hour <= 18);
      const pool = daytime.length ? daytime : items;
      const counts = {};
      pool.forEach((h) => { const c = toCondition(h.weather[0].id); counts[c] = (counts[c] || 0) + 1; });
      const condition = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || toCondition(cur.weather[0].id);
      return {
        label: i === 0 ? '오늘' : i === 1 ? '내일' : `${WEEKDAYS[date.getUTCDay()]}요일`,
        short: `${date.getUTCMonth() + 1}/${date.getUTCDate()}`,
        condition,
        min: Math.round(Math.min(...temps)),
        max: Math.round(Math.max(...temps)),
        pop: Math.round(Math.max(0, ...items.map((h) => h.pop || 0)) * 100),
      };
    })
    .slice(0, 6);

  const sunrise = localDate(cur.sys.sunrise, tz);
  const sunset = localDate(cur.sys.sunset, tz);
  const pm = air?.list?.[0]?.components;

  return {
    current: {
      temp: round1(cur.main.temp),
      feels: round1(cur.main.feels_like),
      condition: toCondition(cur.weather[0].id),
      description: cur.weather[0].description,
      night: isNight(cur.weather[0].icon),
      min: daily[0].min,
      max: daily[0].max,
      humidity: cur.main.humidity,
      wind: round1(cur.wind.speed),
      windDir: WIND_DIRS[Math.round(((cur.wind.deg || 0) % 360) / 45) % 8],
      pressure: cur.main.pressure,
      visibility: round1((cur.visibility ?? 10000) / 1000),
      clouds: cur.clouds?.all ?? 0,
      pm10: pm ? Math.round(pm.pm10) : null,
      pm25: pm ? Math.round(pm.pm2_5) : null,
      pop: hourly[0].pop,
      sunrise: hhmm(sunrise),
      sunset: hhmm(sunset),
      localTime: hhmm(now),
      localMinutes: now.getUTCHours() * 60 + now.getUTCMinutes(),
    },
    hourly,
    daily,
    fetchedAt: new Date().toISOString(),
  };
}

function parseCoord(value, limit) {
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

// ── Middleware ───────────────────────────────
app.use(express.json());
// 서버 폴더에는 .env·server.js가 있으므로 static 폴더 통째 공개 대신 index.html만 서빙한다
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.use('/api', (_req, res, next) => {
  if (!API_KEY) {
    return res.status(500).json({ success: false, message: '서버에 OPENWEATHER_API_KEY 환경변수가 설정되지 않았어요.' });
  }
  next();
});

// ── API routes ───────────────────────────────
// GET /api/weather?lat=37.57&lon=126.98  → 현재 + 시간별 + 일별 + 미세먼지
app.get('/api/weather', async (req, res, next) => {
  try {
    const lat = parseCoord(req.query.lat, 90);
    const lon = parseCoord(req.query.lon, 180);
    if (lat === null || lon === null) {
      return res.status(400).json({ success: false, message: 'lat(-90~90), lon(-180~180) 쿼리가 필요해요.' });
    }
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    const hit = weatherCache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL && req.query.refresh !== '1') {
      return res.json({ success: true, data: hit.data, cached: true });
    }
    const p = { lat, lon, units: 'metric', lang: 'kr' };
    const [cur, fc, air] = await Promise.all([
      owmFetch('/data/2.5/weather', p),
      owmFetch('/data/2.5/forecast', p),
      owmFetch('/data/2.5/air_pollution', { lat, lon }).catch(() => null), // 미세먼지는 실패해도 계속
    ]);
    const data = normalize(cur, fc, air);
    weatherCache.set(key, { at: Date.now(), data });
    res.json({ success: true, data });
  } catch (err) { next(err); }
});

// GET /api/geocode?q=서울  → 도시 후보 목록
app.get('/api/geocode', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ success: false, message: '검색어(q)가 필요해요.' });
    if (q.length > 60) return res.status(400).json({ success: false, message: '검색어가 너무 길어요.' });
    const hit = geoCache.get(q);
    if (hit && Date.now() - hit.at < 24 * 60 * 60 * 1000) return res.json({ success: true, data: hit.data });

    const list = await owmFetch('/geo/1.0/direct', { q, limit: 5 });
    const seen = new Set();
    const data = list
      .map((c) => ({
        id: `${c.lat.toFixed(2)},${c.lon.toFixed(2)}`,
        name: c.local_names?.ko || c.name,
        region: [c.state, countryName(c.country)].filter(Boolean).join(', '),
        lat: Math.round(c.lat * 10000) / 10000,
        lon: Math.round(c.lon * 10000) / 10000,
      }))
      .filter((c) => (seen.has(c.id) ? false : seen.add(c.id)));
    geoCache.set(q, { at: Date.now(), data });
    res.json({ success: true, data });
  } catch (err) { next(err); }
});

// 없는 API 경로
app.use('/api', (_req, res) => res.status(404).json({ success: false, message: 'API 경로를 찾을 수 없어요.' }));

// ── SPA fallback (Express 5 문법) ─────────────
app.get('/{*splat}', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));

// ── Error handler ────────────────────────────
app.use((err, _req, res, _next) => {
  if (!(err instanceof HttpError)) console.error(err);
  res.status(err.status || 500).json({
    success: false,
    message: err instanceof HttpError ? err.message : '서버에서 오류가 발생했어요.',
  });
});

// ── Startup & export ─────────────────────────
if (require.main === module) {
  app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
}
module.exports = app;
