const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());

// 헬스체크
app.get('/', (req, res) => {
  res.json({ status: 'ok', service: 'KAP Bond Rate Proxy' });
});

// 채권수익률 프록시 엔드포인트
app.get('/api/bond-rates', async (req, res) => {
  const { ymd } = req.query;
  if (!ymd || !/^\d{8}$/.test(ymd)) {
    return res.status(400).json({ error: 'ymd 파라미터가 필요합니다 (YYYYMMDD 형식)' });
  }
  try {
    const response = await fetch(`https://www.koreaap.com/vl/valuation01_01/bondRates?ymd=${ymd}&type=Y&searchType=0&lang=kor`);
    if (!response.ok) return res.status(response.status).json({ error: `KAP 서버 응답 오류: ${response.status}` });
    const data = await response.json();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: '한국자산평가 데이터를 가져올 수 없습니다: ' + err.message });
  }
});

// 영업일 자동 탐색 엔드포인트
app.get('/api/bond-rates/find', async (req, res) => {
  const { ymd } = req.query;
  if (!ymd || !/^\d{8}$/.test(ymd)) {
    return res.status(400).json({ error: 'ymd 파라미터가 필요합니다 (YYYYMMDD 형식)' });
  }
  const baseDate = new Date(ymd.slice(0, 4) + '-' + ymd.slice(4, 6) + '-' + ymd.slice(6, 8));
  for (let i = 0; i < 7; i++) {
    const d = new Date(baseDate);
    d.setDate(d.getDate() - i);
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    const tryYmd = d.toISOString().slice(0, 10).replace(/-/g, '');
    try {
      const response = await fetch(`https://www.koreaap.com/vl/valuation01_01/bondRates?ymd=${tryYmd}&type=Y&searchType=0&lang=kor`);
      if (!response.ok) continue;
      const data = await response.json();
      const hasData = Array.isArray(data) && data.some(d => d.M036 && d.M036.trim() !== '-' && d.M036.trim() !== '');
      if (hasData) return res.json({ data, queryDate: tryYmd, requestedDate: ymd });
    } catch { continue; }
  }
  res.status(404).json({ error: '유효한 채권수익률 데이터를 찾을 수 없습니다', requestedDate: ymd });
});

// ★ 원클릭 복사 도우미 페이지
app.get('/copy', async (req, res) => {
  const { ymd } = req.query;
  if (!ymd || !/^\d{8}$/.test(ymd)) {
    return res.send(errorPage('날짜 파라미터가 올바르지 않습니다.'));
  }

  // 영업일 자동 탐색
  const baseDate = new Date(ymd.slice(0, 4) + '-' + ymd.slice(4, 6) + '-' + ymd.slice(6, 8));
  let foundData = null;
  let foundDate = null;

  for (let i = 0; i < 7; i++) {
    const d = new Date(baseDate);
    d.setDate(d.getDate() - i);
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    const tryYmd = d.toISOString().slice(0, 10).replace(/-/g, '');
    try {
      const response = await fetch(`https://www.koreaap.com/vl/valuation01_01/bondRates?ymd=${tryYmd}&type=Y&searchType=0&lang=kor`);
      if (!response.ok) continue;
      const data = await response.json();
      const hasData = Array.isArray(data) && data.some(d => d.M036 && d.M036.trim() !== '-' && d.M036.trim() !== '');
      if (hasData) { foundData = data; foundDate = tryYmd; break; }
    } catch { continue; }
  }

  if (!foundData) {
    return res.send(errorPage('해당 기간의 채권수익률 데이터를 찾을 수 없습니다.'));
  }

  const fmtDate = (s) => s.slice(0,4) + '.' + s.slice(4,6) + '.' + s.slice(6,8);
  const jsonStr = JSON.stringify(foundData);

  res.send(`<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>채권수익률 데이터 복사</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: -apple-system, 'Malgun Gothic', sans-serif; background: #f4f6f8; min-height: 100vh; display: flex; align-items: center; justify-content: center; }
  .card { background: #fff; border-radius: 16px; box-shadow: 0 4px 24px rgba(0,0,0,0.1); padding: 40px; max-width: 480px; width: 90%; text-align: center; }
  h1 { font-size: 18px; color: #1a1a2e; margin-bottom: 8px; }
  .sub { font-size: 13px; color: #888; margin-bottom: 24px; }
  .info { background: #f0f7ff; border-radius: 8px; padding: 12px 16px; margin-bottom: 24px; font-size: 13px; color: #333; }
  .info span { font-weight: 700; color: #1565c0; }
  .btn { display: inline-block; padding: 14px 48px; border-radius: 8px; border: none; font-size: 16px; font-weight: 700; cursor: pointer; transition: all 0.2s; }
  .btn-copy { background: #1a1a2e; color: #fff; }
  .btn-copy:hover { background: #2a2a4e; transform: scale(1.02); }
  .btn-done { background: #4caf50; color: #fff; }
  .success { display: none; margin-top: 20px; }
  .success.show { display: block; }
  .success p { font-size: 14px; color: #4caf50; font-weight: 600; margin-bottom: 8px; }
  .success small { font-size: 12px; color: #888; }
  .check { font-size: 48px; margin-bottom: 8px; }
</style>
</head>
<body>
<div class="card">
  <div id="step1">
    <h1>📊 채권수익률 데이터</h1>
    <p class="sub">한국자산평가 기준수익률</p>
    <div class="info">
      <div>요청일: <span>${fmtDate(ymd)}</span></div>
      ${ymd !== foundDate ? `<div style="margin-top:4px;font-size:12px;color:#e65100;">→ 조회일: <span style="font-weight:700">${fmtDate(foundDate)}</span> (직전 영업일 적용)</div>` : ''}
      <div style="margin-top:4px;">데이터: <span>${foundData.length}개 항목</span></div>
    </div>
    <button class="btn btn-copy" onclick="copyData()">📋 클립보드에 복사</button>
  </div>
  <div id="step2" class="success">
    <div class="check">✅</div>
    <p>복사 완료!</p>
    <small>리스할인율 산정 시스템으로 돌아가서<br/>붙여넣기(Ctrl+V) 해주세요.</small>
    <div style="margin-top:20px;">
      <button class="btn btn-copy" onclick="copyData()" style="padding:10px 24px;font-size:13px;">다시 복사</button>
    </div>
  </div>
</div>
<textarea id="data" style="position:absolute;left:-9999px;">${jsonStr.replace(/</g, '\\u003c').replace(/"/g, '&quot;')}</textarea>
<script>
function copyData() {
  const text = document.getElementById('data').value;
  navigator.clipboard.writeText(text).then(() => {
    document.getElementById('step1').style.display = 'none';
    document.getElementById('step2').classList.add('show');
  }).catch(() => {
    // fallback
    const ta = document.getElementById('data');
    ta.style.left = '0'; ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.width = '100%'; ta.style.height = '200px';
    ta.select(); document.execCommand('copy');
    ta.style.left = '-9999px'; ta.style.position = 'absolute';
    document.getElementById('step1').style.display = 'none';
    document.getElementById('step2').classList.add('show');
  });
}
</script>
</body>
</html>`);
});

function errorPage(msg) {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>오류</title>
<style>body{font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f4f6f8;}
.card{background:#fff;border-radius:16px;box-shadow:0 4px 24px rgba(0,0,0,0.1);padding:40px;max-width:400px;text-align:center;}
h1{font-size:18px;color:#c62828;margin-bottom:12px;}</style></head>
<body><div class="card"><h1>⚠️ 오류</h1><p style="font-size:14px;color:#555;">${msg}</p></div></body></html>`;
}

app.listen(PORT, () => {
  console.log(`KAP Proxy Server running on port ${PORT}`);
});
