# AulaCO₂ / Aire CO₂ — Fase 2: cierre científico

## 1. Dictamen y resumen ejecutivo

**La Fase 2 cumple los criterios científicos aprobados.** Se implementó y ejecutó una campaña nueva de **9 000 sesiones sintéticas y 327 000 lecturas** por corrida. Las dos ejecuciones finales coincidieron en **21 archivos deterministas**. Se aprobaron **9/9 pruebas del evaluador** y el oráculo independiente coincidió en **2 528 pares lectura–perfil**. Sigue sin comprobarse la suite funcional del producto; este informe no certifica su integración ni la operación física.

El detector fijo de 800 ppm dio **200/200 falsas alarmas** en las dos combinaciones históricas de 194/200. También apareció otra discrepancia relevante: el perfil artículo de tendencia dio **162/200 falsas alarmas a 3 ppm/min y tope 950 ppm**, frente a 0/200 publicado para esa celda. Estos resultados son evidencia nueva; no se encontraron las series, semillas ni ejecuciones originales. Tampoco se recuperó el corpus histórico de 926 lecturas.

## 2. Protocolo definitivo y alcance

Antes de ejecutar quedó fijada la especificación [PROTOCOLO_V1.md](../../evaluation/configs/PROTOCOLO_V1.md) y su [configuración](../../evaluation/configs/aulaco2-v1.json). Cada σ (4, 8 y 12 ppm) tiene 1 200 sesiones de rampa y 1 800 de rampa–meseta. La latente empieza en 450 ppm; se aplica el tope antes del ruido y se perturba cada muestra, incluida la inicial. La malla es de 5 min. Las positivas se extienden al menos 20 min después del cruce teórico; las negativas, 150 min desde la primera muestra de meseta. El patrón de ruido se deriva por SHA-256 de la clave de sesión y la semilla maestra 42; las tres σ comparten innovaciones estandarizadas. Ningún detector cambia la serie ni la duración.

El cruce interpolado es primario; se guardan bracket, cruce teórico e instante de la primera muestra ≥1000 ppm. Se evalúa la primera entrada preventiva por sesión y se conservan las reaperturas sin contarlas como oportunidades nuevas. Los avisos reactivos (1000 ppm), preventivos (800 ppm) y por tendencia son estrategias separadas. Se informa acierto por aviso evaluable y detección correcta por positivo con denominadores independientes. El MAE agrupa por lectura y también se exporta el promedio con igual peso por sesión. Los cuantiles son tipo 7.

## 3. Arquitectura, archivos y reproducción

`evaluation/src/` contiene generación, detectores, métricas, exportación, comprobación de hashes y un puente hacia `evaluation/reference/oracle.py`. Se reutilizaron `linearTrend`, `etaToThreshold` y `classify` del producto sin editarlos. El evaluador no arranca Express, no usa MQTT, no accede a SQLite y no requiere instalar dependencias. Las pruebas Node están en `evaluation/checks/evaluation-checks.mjs`; `evaluation/test/check_artifacts.py` contrasta las salidas completas leyendo los CSV.

Evidencia principal: [campaña canónica](../../data/evaluation/evidence/convencionales-v1/) y sus [trazas comprimidas](../../data/evaluation/evidence/convencionales-v1-traces.zip). La [guía de conservación](CONSERVACION_EVIDENCIA_FASE_2.md) explica cómo reconstruir y comprobar la ejecución completa.

- [Manifiesto canónico](../../data/evaluation/evidence/convencionales-v1/manifest.json), [huellas](../../data/evaluation/evidence/convencionales-v1/checksums.sha256), `sessions.csv`, `readings.csv`, `detections.csv` y `preventive_episodes.csv`.
- `eta_errors.csv`, `comparison.csv`, `profile_comparison.csv`, `summary.csv`, `criteria.csv` y `historical_cases.csv`.
- [`tables/`](../../data/evaluation/evidence/convencionales-v1/tables/): V, VI, VII, robustez, criterios por escenario, comparación de perfiles e histórico frente a nuevo.
- [`figures/`](../../data/evaluation/evidence/convencionales-v1/figures/): Figura 2 en SVG, puntos y resúmenes fuente. Se usaron las réplicas 1 de las tasas 6 y 12 ppm/min; no se seleccionaron por su desempeño.

Versión del producto `bca2c095cdd48fc924737497ee1d9b345c28259c`; el manifiesto registra el árbol de trabajo y hashes del módulo aún sin commit. Windows x64 `10.0.26200`, Node `22.20.0`, V8 `12.4.254.21-node.33`, Python `3.12.10`, npm `10.9.3` (no interviene en la corrida). El hash del DOCX permanece `27ad2a66acfb2f90f3cf054637899149740e902e40b80c9673f82c8dcfd1987f`. No se modificaron `package.json`, `src/`, `public/`, `test/`, el DOCX ni la base operativa.

Desde la raíz, usar destinos nuevos:

```powershell
node --test evaluation/checks/evaluation-checks.mjs
node evaluation/src/run.js --out data/evaluation/simulation/repro-a
node evaluation/src/run.js --out data/evaluation/simulation/repro-b
python -I -S -B evaluation/test/check_artifacts.py data/evaluation/simulation/repro-a data/evaluation/simulation/repro-b
node evaluation/src/verify.js data/evaluation/simulation/repro-a data/evaluation/simulation/repro-b
```

La [guía técnica](../../evaluation/README.md) documenta la ejecución, requisitos y formato de cada salida.

## 4. Resultados base, σ=4 ppm

Cada fila positiva tiene 200 sesiones; el perfil artículo emitió una alerta previa en todas. Para este subconjunto, el acierto entre avisos evaluables y la detección a tiempo por sesión tienen el mismo denominador. Los 196 avisos de tendencia incorrectos en positivas fueron anteriores al cruce, pero fuera del horizonte de 20 min.

| Tasa (ppm/min) | Tendencia correctas (H=20) | L tendencia mediana [Q1–Q3], min | MAE ETA, min | L fijo 800 mediana, min | Fijo 800 correctas H=20/30/60 |
|---:|---:|---:|---:|---:|---:|
| 3 | 125/200 (62,5 %) | 18,88 [16,86–22,75] | 2,65 | 63,56 | 0 / 0 / 3 |
| 6 | 171/200 (85,5 %) | 16,67 [16,29–17,13] | 1,10 | 31,64 | 0 / 1 / 200 |
| 9 | 155/200 (77,5 %) | 16,17 [15,92–16,71] | 0,77 | 21,08 | 3 / 200 / 200 |
| 12 | 158/200 (79,0 %) | 15,93 [15,68–16,26] | 0,55 | 15,81 | 200 / 200 / 200 |
| 15 | 195/200 (97,5 %) | 16,66 [16,50–16,82] | 0,43 | 11,65 | 200 / 200 / 200 |
| 20 | 200/200 (100 %) | 17,53 [17,42–17,60] | 0,36 | 7,53 | 200 / 200 / 200 |

En el conjunto positivo, a 20 min la tendencia del artículo obtuvo **1 004/1 200 (83,7 %)** y el fijo 800 **603/1 200 (50,3 %)**. El fijo 1000 detectó las 1 200 positivas reactivamente; su demora mediana respecto del cruce interpolado fue de **1,71–4,19 min según tasa**. No se cuenta esa respuesta como anticipación ni se calcula ETA para los fijos. El sesgo ETA de tendencia por tasa fue de −1,12 a −0,006 min. A 12 ppm/min la diferencia de anticipación mediana frente al fijo 800 fue de aproximadamente 0,12 min; es pequeña frente a la cadencia de 5 min.

| Tasa | Tendencia: falsas a topes 750 / 850 / 950 | Fijo 800: falsas a topes 750 / 850 / 950 |
|---:|---:|---:|
| 3 | 0 / 0 / 162 | 0 / 200 / 200 |
| 6 | 0 / 0 / 200 | 0 / 200 / 200 |
| 12 | 50 / 200 / 200 | 0 / 200 / 200 |

Cada celda usa 200 negativas evaluables. La tendencia del artículo dio **812/1 800 falsas alarmas (45,1 %)**, el fijo 800 **1 200/1 800 (66,7 %)**, y el fijo 1000 no produjo avisos en las negativas de la campaña base. El cero del fijo 1000 se explica por la ausencia de cruce observado; no es capacidad predictiva. Los resultados no sostienen que la tendencia evite las falsas alarmas en *toda* subida lenta: el tope condiciona el resultado.

### Celdas históricas 194/200

| Tope, tasa 3 ppm/min | Histórico | Campaña nueva | Primera observación en banda | Máximo observado por sesión, rango |
|---:|---:|---:|---:|---:|
| 850 ppm | 194/200 | **200/200** | 115–125 min | 854,42–863,48 ppm |
| 950 ppm | 194/200 | **200/200** | 115–125 min | 953,18–965,31 ppm |

Las 400 sesiones tienen horizonte completo, sin cruces de 1000 ppm. Inicio teórico de meseta: 133,33 y 166,67 min; primera muestra en meseta: 135 y 170 min. Se observaron 150 min completos desde esa primera muestra, equivalentes a 151,67 y 153,33 min efectivos desde el inicio latente. La evidencia por semilla, máximo, primer aviso y motivo está en [historical_cases.csv](../../data/evaluation/evidence/convencionales-v1/historical_cases.csv). A tope 950, una pendiente de 3 ppm/min implica un umbral nominal de disparo de tendencia de 940 ppm y ETA cercana a 16,7 min a 950 ppm si la pendiente reciente se mantiene. Esto explica por qué el detector puede avisar antes de reconocer la meseta, sin demostrar qué produjo los conteos del estudio original.

## 5. Robustez y sensibilidad

| σ (ppm) | Tendencia dentro de H=20 / positivas | Falsas de tendencia / negativas evaluables | Falsas del fijo 800 / negativas | A 3 ppm/min: correctas; MAE ETA |
|---:|---:|---:|---:|---:|
| 4 | 1 004/1 200 | 812/1 800 | 1 200/1 800 | 125/200; 2,65 min |
| 8 | 840/1 200 | 881/1 799 | 1 200/1 800 | 70/200; 6,14 min |
| 12 | 763/1 200 | 955/1 800 | 1 200/1 800 | 48/200; 10,29 min |

La única censura de tendencia en las negativas fue a σ=8, tasa 3 y tope 950: el primer aviso dejó menos de 20 min de seguimiento. Ocurrió en ambos perfiles, que evalúan esa misma sesión. No hubo invalidaciones de serie ni discrepancias de **clase** latente/observada. Las diferencias de tiempo sí importan: con el cruce teórico como contraste, los aciertos de tendencia a σ=4/8/12 fueron **1 019/839/730**, en lugar de **1 004/840/763** con la referencia interpolada. A σ=12 la diferencia observada menos teórica abarcó aproximadamente −9,72 a +7,89 min.

Sensibilidad de tendencia, σ=4. Cada celda muestra **correctas/200; mediana de anticipación en min**. La [Tabla VII generada](../../data/evaluation/evidence/convencionales-v1/tables/table-vii.csv) contiene las seis tasas; aquí se reproducen las tres visibles en el artículo.

| Regla y horizonte de evaluación | 3 ppm/min | 6 ppm/min | 12 ppm/min |
|---|---:|---:|---:|
| Base, H=20 | 125; 18,88 | 171; 16,67 | 158; 15,93 |
| N=4, H=20 | 145; 18,45 | 171; 16,69 | 168; 15,91 |
| N=5, H=20 | 159; 18,45 | 180; 16,67 | 177; 15,87 |
| mr=1, H=20 | 125; 18,88 | 171; 16,67 | 158; 15,93 |
| mr=3, H=20 | 123; 18,63 | 171; 16,67 | 158; 15,93 |
| Ta=10, H=10 | 152; 8,24 | 166; 6,72 | 178; 5,85 |
| Ta=10, H=20 | 198; 8,24 | 200; 6,72 | 200; 5,85 |
| Ta=30, H=30 | 124; 28,68 | 124; 26,94 | 141; 25,97 |
| Ta=30, H=20 | 4; 28,68 | 0; 26,94 | 0; 25,97 |

Con σ=4, las seis tasas positivas cumplen los criterios de mediana ≥10 min y MAE ≤5 min; solo 3 ppm/min no cumple el acierto ≥70 %. A σ=8 fallan en acierto las tasas 3, 9 y 12; a σ=12, las tasas 3, 6, 9 y 12. A 3 ppm/min también falla el criterio MAE con ambos ruidos mayores. La [tabla de 318 filas](../../data/evaluation/evidence/convencionales-v1/criteria.csv) explicita soportes, categorías no evaluables y latencia física pendiente. Los efectos de `N` solo se observaron sobre rampas; la variante `Ta=10` mejora ciertos conteos a H=20, pero deja menos de 10 min de mediana. No se cambia ningún parámetro operativo a partir de este resultado.

## 6. Oráculo, perfiles y pruebas

El oráculo Python calcula OLS por diferencias entre pares, sin importar JavaScript. Con 60 series de campaña (10 por tasa) y 9 fixtures, evaluó **1 264 lecturas por perfil** (1 230 de campaña y 34 de frontera), es decir, **2 528 pares lectura–perfil**. No hubo discrepancias de estado ni de tolerancia. La mayor diferencia numérica observada fue aproximadamente `7,1×10⁻¹⁵ ppm/min` en pendiente y `2,84×10⁻¹⁴ min` en ETA literal. Tolerancias fijadas previamente: absoluta `1e-9`, relativa `1e-10`; estado exacto. El [archivo por lectura](../../data/evaluation/evidence/convencionales-v1/comparison.csv) distingue Node y Python, y no se interpreta como réplica de las 926 lecturas.

| σ | Lecturas con estado distinto artículo/backend (sobre 109 000) | Primer aviso distinto (sobre 3 000 sesiones) | Categoría final distinta |
|---:|---:|---:|---:|
| 4 | 2 877 | 27 | 17 |
| 8 | 2 729 | 54 | 43 |
| 12 | 2 597 | 66 | 58 |

El arranque parcial cambia estados iniciales; el redondeo a 0,1 antes de decidir puede adelantar el inicio, y la saturación a cero afecta la ETA sobre umbral. Las diferencias se reportan como propiedades del perfil, no como fallos del oráculo. A σ=4 el backend dio 990/1 200 aciertos en positivas y 815/1 800 falsas en negativas; el perfil artículo dio 1 004 y 812, respectivamente. El [reporte por perfil](../../data/evaluation/evidence/convencionales-v1/tables/profiles.csv) conserva por separado disponibilidad y valor de ETA, estado, primer aviso y categoría.

- **Pruebas específicas:** `node --test evaluation/checks/evaluation-checks.mjs`: 9 aprobadas, 0 fallidas, 0 omitidas, 511,66 ms en la ejecución registrada. Incluye repetibilidad, semillas, rampas, mesetas, cruces, límites, repeticiones, censura, soportes y cotejo Python.
- **Comprobación de archivos completos:** `python -I -S -B evaluation/test/check_artifacts.py …` validó las dos corridas finales: 9 000 sesiones, 327 000 lecturas, 318 resúmenes, recuentos reconciliados con detecciones, correspondencia de tablas y fuentes de figura. Cada corrida contiene 63 600 filas de detección, 53 759 errores ETA y 33 444 episodios preventivos registrados entre detectores y variantes.
- **Suite funcional del producto:** `npm test` sigue pendiente conforme al bloqueo de aislamiento descrito en [Fase 1.1](FASE_1_1_CIERRE.md#5-verificación-funcional-registro-real). El entorno disponible no establece el aislamiento con loopback requerido por esas pruebas de servidor. Comando para ejecutor autorizado: `npm test`, desde la raíz con dependencias ya disponibles, conservando TAP. Las pruebas científicas quedan fuera de su descubrimiento automático y no se contabilizan como integración REST/MQTT/WebSocket.

## 7. Evidencia de repetibilidad

Primera ejecución final: `data/evaluation/simulation/convencionales-v1-final`, **4 022 ms** observados por el ejecutor. Segunda: `aulaco2-convencionales-v1-final-repeticion` en el directorio temporal de OpenCode, **4 030 ms**. Se verificaron las huellas contra los archivos de cada ejecución y después entre ejecuciones. Resultado: **21 coincidencias de 21**, índice SHA-256 `caf9543b6360fac697ce5b85c9ec045770c4f83e3363cbae6cde6da43c53ef10`. Solo se excluyeron ruta, fecha de inicio y tiempo del manifiesto. La ejecución previa `convencionales-v1-a` se conserva: sus salidas científicas son idénticas; su manifiesto corresponde al estado anterior a separar el descubrimiento de pruebas.

## 8. Matriz histórica y trabajo editorial posterior

| Afirmación original | Contraste de la Fase 2 | Estado histórico |
|---|---|---|
| 194/200 en 800 ppm, 3 ppm/min, topes 850 y 950 | 200/200 en cada celda nueva, con trazas y seguimiento completos. | Discrepante frente a la campaña nueva; experimento original no verificable. |
| 0/200 en tendencia, 3 ppm/min y tope 950 | 162/200 en perfil artículo; a 850 se observa también 0/200. | Discrepancia a 950; coincidencia numérica a 850 sin confirmación histórica. |
| Tabla V: 68 % a 3 ppm/min, mediana global por tasa 16,8–18,3 min, MAE 0,3–2,3 min | 62,5 % a 3; medianas por tasa 15,93–18,88 y MAE 0,36–2,65. Se conserva el patrón de menor acierto a baja tasa. | Magnitudes discrepantes. Comparación de celdas y precisión de publicación en `tables/historical-vs-new.csv`. |
| Cero cruces sin alerta previa de tendencia en las 1 200 positivas | También cero en ambos perfiles y a las tres σ, en la campaña nueva. | Coincidencia de patrón; no valida el conteo anterior. |
| Tabla VII: N=5 beneficia la tasa 3; Ta=10 recorta anticipación | A 3: 159/200 frente a 125/200 de base; con Ta=10 la mediana es 8,24 min. | Patrón coincidente con magnitudes nuevas; sin evidencia histórica de las corridas. |
| 926/926 estados y 26 pruebas aprobadas | Nuevo cotejo 2 528/2 528 lectura–perfil; suite general pendiente. | Ambas afirmaciones históricas siguen sin verificar. |
| Aviso local ≤5 s, entrega/reanudación en aula | No se evaluaron físicamente. | Pendiente de validación física. |

Para la edición posterior: identificar explícitamente la nueva campaña en resumen/metodología; reemplazar las cifras por resultados trazables tras revisión editorial; separar aviso a tiempo, cobertura y falsa alarma; explicitar referencia interpolada, sensibilidad al horizonte y diferencias de perfiles. Corregir las afirmaciones sobre falsas alarmas de tendencia en rampas lentas y evitar usar resultados sintéticos como evidencia de ocupación o eficacia de la ventilación. Incorporar tablas y Figura 2 generadas, condensar el protocolo físico futuro y conservar el límite IEEE de siete páginas. No presentar 26 aprobaciones hasta tener registro.

## 9. Límites, pendientes y propuesta de Fase 3

La cuadrícula contiene rampas y mesetas con ruido aditivo iid, muestreo fijo y sin lazo de actuación. Favorece al método lineal y no mide error del sensor ni efectos de ocupación real. La misma innovación permite una comparación pareada entre ruidos, pero no convierte campañas o ventanas de una sesión en observaciones de aulas independientes. El software reporta métricas descriptivas; no se infirió rendimiento fuera de las condiciones generadas. La verificación del núcleo no evalúa transporte, persistencia ni actuadores físicos. Un entorno diferente puede alterar las últimas cifras de coma flotante; la igualdad de hashes se comprobó en el entorno registrado.

La Fase 3 propuesta debe priorizar integridad temporal y deduplicación, ventanas con huecos y edad máxima, versiones de configuración, distinción de fuente y transporte, protección de credenciales y autorización de HTTP/WS, MQTT privado con TLS/ACL, y resincronización del dashboard. En evaluación, añadir después un conjunto separado con cambios de pendiente, estabilización, ventilación y pérdidas, y definir criterios de importación de datos externos. Mantener pendiente la autonomía física del firmware y evitar que un actuador interfiera en la comparación sobre series comunes. Ninguno de estos cambios se inició.
