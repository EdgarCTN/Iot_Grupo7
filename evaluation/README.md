# Evaluación científica de AulaCO₂

Este módulo offline genera evidencia sintética para una **campaña nueva**. No inicia el servidor, no accede a SQLite ni usa un broker. Requiere Node.js 20+ y Python 3.10+ disponibles; no requiere `npm install` ni paquetes Python. El entorno usado debe constar en el manifiesto. Si el ejecutable de Python tiene otro nombre, pasar `--python` al ejecutor y `AULACO2_PYTHON` a las pruebas.

Desde la raíz del repositorio, con destinos que no existan:

```powershell
node --test evaluation/checks/evaluation-checks.mjs
node evaluation/src/run.js --out data/evaluation/simulation/convencionales-v1-a
node evaluation/src/run.js --out data/evaluation/simulation/convencionales-v1-b
python -I -S -B evaluation/test/check_artifacts.py data/evaluation/simulation/convencionales-v1-a data/evaluation/simulation/convencionales-v1-b
node evaluation/src/verify.js data/evaluation/simulation/convencionales-v1-a data/evaluation/simulation/convencionales-v1-b
```

También se acepta una ruta absoluta fuera del repositorio para la réplica. Reservar aproximadamente 200 MB para dos corridas. Si se omite `--out`, el nombre se genera con la hora UTC. El directorio se crea en forma exclusiva; un intento fallido deja su evidencia parcial y requiere otro destino para reintentar. El índice `checksums.sha256` usa el manifiesto canónico, por lo que para verificarlo se debe usar `verify.js`, no un verificador que trate el manifiesto como bytes sin normalizar. Los únicos campos volátiles ignorados son ruta, fecha y duración de la corrida. La huella Git excluye `data/evaluation/simulation/` para que emitir un resultado no cambie la huella de la siguiente corrida.

## Configuración y salidas

- Protocolo y configuración: [`PROTOCOLO_V1.md`](configs/PROTOCOLO_V1.md) y [`aulaco2-v1.json`](configs/aulaco2-v1.json).
- `manifest.json` identifica versiones, hashes, parámetros y comparaciones; `sessions.csv` conserva semillas, clases y los cruces; `readings.csv` contiene observaciones, latente e innovación; `detections.csv` contiene resultados, razones, horizontes y las dos referencias.
- `preventive_episodes.csv` registra primeras entradas y reaperturas; `eta_errors.csv`, el detalle previo al cruce; `comparison.csv`, el contraste con el oráculo Python; `profile_comparison.csv`, los contrastes artículo/backend por sesión.
- `summary.csv` contiene denominadores y métricas; `criteria.csv` sus umbrales exploratorios y soportes. `historical_cases.csv` contiene las 400 trazas resumidas de interés para 194/200. Una celda vacía es no aplicable o no evaluable; consultar la categoría y los soportes antes de interpretarla.
- `tables/` incluye V, VI, VII, robustez, perfiles, criterios y cifras transcritas frente a lo observado. `figures/` incluye el SVG vectorial y sus dos archivos fuente. Los datos de la ejecución no deben copiarse a la base de la demo.

`npm test` corresponde a la suite general. Las pruebas científicas Node están en `checks/` y se invocan explícitamente para que la suite del producto no herede un requisito de Python. Si se ejecuta en el entorno de aislamiento requerido, `npm test` permite verificar también el producto; los comandos científicos de arriba no abren puertos ni sustituirán esa prueba de integración. No se han recuperado los originales de las 926 lecturas ni de las celdas 194/200.
