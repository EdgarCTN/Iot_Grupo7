"""Verificación visual reproducible del dashboard (Playwright + Chromium).

Uso (desde la raíz del proyecto, con `npm ci` hecho y Playwright instalado):
    python docs/audit/qa/qa_visual.py [--root RUTA] [--out DIRECTORIO] [--no-shots]

Arranca el backend con el simulador en un puerto libre y una BD temporal, cambia al escenario avanzado
"acelerada" en lazo cerrado, espera CO2 >= umbral y, a 1366 y 375 px, mide desbordes horizontales y de
tarjetas y guarda capturas. Solo lectura sobre el proyecto: no toca data/app.db ni .env.
"""
import argparse, json, os, socket, subprocess, sys, tempfile, time, urllib.request, re
from pathlib import Path
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument('--root', default='.')
ap.add_argument('--out', default='docs/audit/qa')
ap.add_argument('--no-shots', action='store_true')
ap.add_argument('--tag', default='')
args = ap.parse_args()
root = Path(args.root).resolve()
out = Path(args.out).resolve(); out.mkdir(parents=True, exist_ok=True)

with socket.socket() as s:
    s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
tmp = tempfile.mkdtemp()
env = {**os.environ, 'PORT': str(port), 'DB_PATH': f'{tmp}/qa.db', 'SIM_INTERVAL_SECONDS': '2',
       'DATA_SOURCE': 'simulator', 'APP_MODE': 'local'}
env.pop('MQTT_URL', None)
server = subprocess.Popen(['node', 'src/server.js'], cwd=root, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
base = f'http://127.0.0.1:{port}'

def call(path, body=None):
    req = urllib.request.Request(base + path, data=None if body is None else json.dumps(body).encode(),
                                 headers={'content-type': 'application/json'})
    with urllib.request.urlopen(req, timeout=5) as r:
        return json.load(r)

try:
    for _ in range(50):
        try: call('/api/health'); break
        except Exception: time.sleep(0.2)
    call('/api/simulator/scenario', {'scenario': 'acelerada', 'mode': 'closed'})
    latest = None
    for _ in range(90):
        time.sleep(1)
        latest = call('/api/readings/latest')
        if latest['co2_ppm'] >= 1000: break
    print('API latest:', {k: latest[k] for k in ('co2_ppm', 'status', 'trend_ppm_min', 'eta_min')})
    result = {'api_latest_co2_ppm': latest['co2_ppm'], 'views': []}
    JS = """() => {
      const vw = document.documentElement.clientWidth;
      const cards = [...document.querySelectorAll('.card')];
      const bad = cards.filter(c => { const v = c.querySelector('.card-value'); const r = c.getBoundingClientRect();
        return (v && v.scrollWidth > v.clientWidth + 1) || r.right > vw + 1 || c.scrollWidth > c.clientWidth + 1; }).length;
      return { vw, docScrollWidth: document.documentElement.scrollWidth, cards: cards.length, cardsOverflowing: bad,
        co2Card: document.querySelector('#v-co2')?.textContent ?? null, etaCard: document.querySelector('#v-eta')?.textContent ?? null,
        etaSub: document.querySelector('#s-eta')?.textContent ?? null, banner: document.querySelector('#banner')?.textContent ?? null }; }"""
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for width, height in ((1366, 768), (375, 812)):
            ctx = browser.new_context(viewport={'width': width, 'height': height})
            page = ctx.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            for view in ('dashboard', 'historial', 'alertas', 'kpis', 'config'):
                page.goto(f'{base}/#/{view}')
                page.wait_for_function("document.querySelector('#view .state-box.loading') === null", timeout=10000)
                if view == 'dashboard':
                    page.wait_for_function("document.querySelector('#v-co2') && document.querySelector('#v-co2').textContent !== '—'", timeout=10000)
                page.wait_for_timeout(1200)
                m = page.evaluate(JS)
                m.update(view=view, width=width)
                result['views'].append(m)
                if not args.no_shots:
                    page.screenshot(path=str(out / f'{args.tag}{view}-{width}.png'), full_page=True)
            result.setdefault('console_errors', {})[str(width)] = errors
            ctx.close()
        browser.close()
    print(json.dumps(result, indent=1, ensure_ascii=False))
    (out / f'{args.tag}qa_metrics.json').write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding='utf-8')
finally:
    server.terminate(); server.wait(timeout=10)
