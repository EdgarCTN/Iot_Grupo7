import { bearerMatches } from '../api/access.js';

/** POST /api/ingest con Authorization: Bearer <INGEST_TOKEN> */
export function ingestHandler({ pipeline, config }) {
  return (req, res) => {
    if (config.dataSource !== 'http') return res.status(409).json({ error: 'DATA_SOURCE no es http' });
    if (!bearerMatches(req.get('authorization'), config.ingestToken)) return res.status(401).json({ error: 'token invalido' });
    const r = pipeline.ingest(req.body, { source: 'http' });
    if (!r.ok) return res.status(422).json({ ok: false, reason: r.reason, detail: r.detail });
    res.status(202).json({ ok: true, status: r.reading.status, disposition: r.reading.disposition });
  };
}
