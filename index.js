const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

// CORS 허용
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

  const url = `https://www.koreaap.com/vl/valuation01_01/bondRates?ymd=${ymd}&type=Y&searchType=0&lang=kor`;

  try {
    const response = await fetch(url);

    if (!response.ok) {
      return res.status(response.status).json({ error: `KAP 서버 응답 오류: ${response.status}` });
    }

    const data = await response.json();
    res.json(data);
  } catch (err) {
    console.error('KAP fetch error:', err.message);
    res.status(500).json({ error: '한국자산평가 데이터를 가져올 수 없습니다: ' + err.message });
  }
});

// 여러 날짜를 한번에 시도하는 엔드포인트 (영업일 자동 탐색)
app.get('/api/bond-rates/find', async (req, res) => {
  const { ymd } = req.query;

  if (!ymd || !/^\d{8}$/.test(ymd)) {
    return res.status(400).json({ error: 'ymd 파라미터가 필요합니다 (YYYYMMDD 형식)' });
  }

  // 입력일로부터 최대 7일 전까지 영업일 탐색
  const baseDate = new Date(ymd.slice(0, 4) + '-' + ymd.slice(4, 6) + '-' + ymd.slice(6, 8));
  
  for (let i = 0; i < 7; i++) {
    const d = new Date(baseDate);
    d.setDate(d.getDate() - i);
    const dow = d.getDay();
    if (dow === 0 || dow === 6) continue; // 주말 건너뛰기

    const tryYmd = d.toISOString().slice(0, 10).replace(/-/g, '');
    const url = `https://www.koreaap.com/vl/valuation01_01/bondRates?ymd=${tryYmd}&type=Y&searchType=0&lang=kor`;

    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      
      const data = await response.json();
      
      // 유효한 데이터인지 확인 (M036 값이 있는 행이 존재하는지)
      const hasData = Array.isArray(data) && data.some(
        d => d.M036 && d.M036.trim() !== '-' && d.M036.trim() !== ''
      );

      if (hasData) {
        return res.json({ data, queryDate: tryYmd, requestedDate: ymd });
      }
    } catch (err) {
      continue;
    }
  }

  res.status(404).json({ error: '유효한 채권수익률 데이터를 찾을 수 없습니다 (7일 이내)', requestedDate: ymd });
});

app.listen(PORT, () => {
  console.log(`KAP Proxy Server running on port ${PORT}`);
});
