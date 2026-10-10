import { timingSafeEqual } from 'node:crypto';

const safeEqual = (a, b) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** POST /api/ingest con Authorization: Bearer <INGEST_TOKEN> */
export function ingestHandler({ pipeline, config }) {
  return (req, res) => {
    const h = req.get('authorization') || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!safeEqual(token, config.ingestToken)) return res.status(401).json({ error: 'token invalido' });
    if (config.dataSource !== 'http') return res.status(409).json({ error: 'DATA_SOURCE no es http' });
    const r = pipeline.ingest(req.body, { source: 'http' });
    if (!r.ok) return res.status(422).json({ ok: false, reason: r.reason, detail: r.detail });
    res.status(202).json({ ok: true, status: r.reading.status });
  };
}
