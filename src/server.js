import express from 'express';
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ZodError } from 'zod';
import { loadConfig, ROOT } from './config.js';
import { openDb } from './db.js';
import { Pipeline } from './pipeline.js';
import { startSource } from './sources/index.js';
import { createRouter } from './api/routes.js';
import { attachWs } from './api/ws.js';
import { requestAccess } from './api/access.js';

export async function start(overrides = {}) {
  const config = loadConfig(overrides);
  const db = openDb(config.dbPath);
  const bus = new EventEmitter();
  const pipeline = new Pipeline({ db, bus, config });
  const ctx = { db, pipeline, bus, config, source: null };

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const status = requestAccess(req, config, { ingest: req.method === 'POST' && req.path === '/api/ingest' });
    if (status) return res.status(status).json({ error: 'acceso denegado' });
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '100kb' }));
  app.use(express.static(join(ROOT, 'public')));
  app.use('/vendor/chart', express.static(join(ROOT, 'node_modules', 'chart.js', 'dist')));
  app.use('/api', createRouter(ctx));
  app.use('/api', (req, res) => res.status(404).json({ error: 'no encontrado' }));
  app.get('/', (req, res) => res.type('text').send('API activa. El frontend se agrega en la Fase 2 (carpeta public/).'));
  app.use((err, req, res, next) => {
    if (err instanceof ZodError) {
      return res.status(400).json({ error: 'parametros invalidos', detail: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON invalido' });
    console.error('Error de operación:', err.code ?? err.name);
    res.status(500).json({ error: 'error interno' });
  });

  const server = createServer(app);
  const wss = attachWs({ server, bus, db, config });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(config.port, '127.0.0.1', resolve);
    });
    ctx.source = await startSource({ config, db, pipeline });
  } catch (error) {
    wss.close();
    server.close();
    db.close();
    throw error;
  }
  pipeline.startMonitor();

  const close = async () => {
    pipeline.stopMonitor();
    ctx.source.stop();
    for (const c of wss.clients) c.terminate();
    wss.close();
    await new Promise((resolve) => { server.close(resolve); server.closeAllConnections?.(); });
    db.close();
  };
  return { config, db, pipeline, server, source: ctx.source, close };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  start()
    .then((app) => {
      const { config } = app;
      console.log(`Aire CO2 -> http://127.0.0.1:${app.server.address().port}  (fuente: ${config.dataSource})`);
      const stop = () => app.close().then(() => process.exit(0));
      process.on('SIGINT', stop);
      process.on('SIGTERM', stop);
    })
    .catch((e) => {
      console.error(e.code === 'EADDRINUSE' ? 'Puerto en uso: cambia PORT en .env' : e.message);
      process.exit(1);
    });
}
