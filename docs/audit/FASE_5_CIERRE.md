# AulaCO₂ — Fase 5: entrenamiento, evaluación y selección

## Resumen ejecutivo y dictamen

Se entrenaron **Ridge, Random Forest, HistGradientBoosting y XGBoost** para 5, 10, 15 y 20 min sobre la línea base `milestone/phase-4` (`a75ae697`). **Ridge con 15 min de CO₂** fue el único candidato que pasó los criterios preventivos de validación. En Bangladesh detectó **30/40 episodios** frente a **27/40** de la tendencia original y redujo falsas propuestas de **35 a 12** sobre 6.048 oportunidades negativas. En Castellón igualó la detección (**26/41**), redujo falsas propuestas (**272 a 173** sobre 36.688), pero dio menos anticipación mediana y perdió contra persistencia en error de concentración a los cuatro horizontes.

**Dictamen:** Ridge es un candidato reproducible para **evaluación en paralelo** en Fase 6. Los resultados externos no respaldan cambiar la decisión operativa de Aire CO₂. La tendencia y el aviso reactivo se conservan como respaldo. No hubo integración, modificación del backend/dashboard, ensayos físicos ni cambios en el DOCX.

## Protocolo, particiones y búsqueda

[Protocolo preespecificado](../../ml/configs/PHASE5_PROTOCOL.md) y [configuración](../../ml/configs/phase5.json). Entrenamiento y validación de Bangladesh se decodificaron antes del sellado; las pruebas no se usaron para fit, escalado, ventana, familia, parámetros ni política. Se reutilizaron los artefactos de Fase 4, sin reconstruirlos; se verificaron los manifiestos, hashes, claves, ventanas de serie, fronteras, timestamps reales de objetivos y ausencia de columnas futuras en el diseño. Las dos fronteras son **2025-02-08 y 2025-03-09 UTC**. Las 36.085/8.331/7.843 referencias de train/validation/test y las 72.857 externas se mantienen; el train no se combinó con validación. Los datos fuente y sus licencias se citan en el [cierre de Fase 4](FASE_4_CIERRE.md).

Se ensayaron 15/30/60 min, CO₂ actual/rezagos/variaciones/estadísticos/pendientes, y una extensión T/HR por familia. No se usaron aula, dispositivo, calendario, ocupación ni una marca futura como entrada. Cuatro modelos directos por configuración; Ridge aplica escalado solo de train y los árboles reciben datos sin escalado. Sin imputación, búsqueda aleatoria por filas ni entrenamiento simulado. Se completaron **20 configuraciones y 80 ajustes**, sin errores. El [CSV por ajuste](../../data/evaluation/evidence/ml-v1/development/validation_fits.csv) conserva semilla, hiperparámetros, tiempos, disponibilidad y métricas por horizonte. El mínimo MAE medio entre todas las variantes fue **21,17 ppm** (ventana CO₂ de 30 min); el desempate preespecificado de 1 ppm retuvo la más corta en cada familia. Ninguna ampliación T/HR justificó sustituir a su variante CO₂ según esa regla.

| Finalista | Parámetros para los cuatro regresores | MAE validación 5/10/15/20 (ppm) | Aciertos preventivos (de 28) | Falsas propuestas (de 7.436) |
|---|---|---|---:|---:|
| Ridge | α=10, escalado estándar | 14,25 / 22,46 / 29,96 / 37,44 | **23** | **8** |
| Random Forest | 36 árboles, profundidad 9, hoja ≥16, `max_features=0.8` | 11,73 / 18,22 / 24,65 / 31,07 | 21 | 27 |
| HistGradientBoosting | 75 iteraciones, 15 hojas, hoja ≥30, tasa 0,08, L2=2 | 12,21 / 18,67 / 25,30 / 31,89 | 22 | 31 |
| XGBoost | 85 árboles, profundidad 4, tasa 0,08, submuestreo 0,85, columnas 0,9, λ=3 | 12,21 / 18,62 / 25,25 / 31,65 | 23 | 26 |
| Tendencia original | Pendiente de tres lecturas, reglas del producto | Pronóstico: tendencia común | 19 | 15 |

Cada finalista usa **15 min CO₂** y se ajustó con **35.276 / 35.179 / 35.093 / 35.010** objetivos, respectivamente. La tendencia tuvo **31,36 ppm** de MAE medio; Ridge **26,03 ppm** y los otros ML **21,42–22,02 ppm**. Ridge ganó por utilidad preventiva: +4 episodios frente a la regla original, **8 en vez de 15** falsas propuestas, precisión **79,31 %** y anticipación mediana **15 min**. Los árboles fallaron el criterio de FAR no mayor que el convencional; sus mejores MAE no sustituyeron ese requisito.

La selección se selló antes de abrir los holdouts (SHA-256 `62090bd54c3dd048b34f4c1d74e9946520b74e583ab348679db7e3e367576a90`). En la revisión de paridad se detectó que el backend redondea ETA a una décima **antes** de llamar a `classify`. Se aplicó esa misma operación a `trend_original` y se volvió a sellar desde desarrollo: **ninguna decisión de validación cambió**, ningún modelo se reentrenó y los cuatro hashes serializados quedaron idénticos. La corrección afecta algunas referencias externas (tres a 20 min; la métrica canónica usa el redondeo), no el protocolo ni el criterio de selección. Sello utilizado para la evaluación publicada: `92b03586b86d7ca662ae06d285991c703f2043aa20bb4addc0f881631156ecc4`.

## Concentración en los dos conjuntos reservados

**MAE / RMSE en ppm** en la cohorte compartida. Los conteos del encabezado son los denominadores de todos los métodos. La política original y los comparadores fijos no agregan pronósticos de concentración.

| Bangladesh — método | 5 min (7.627) | 10 min (7.613) | 15 min (7.599) | 20 min (7.585) |
|---|---:|---:|---:|---:|
| Persistencia | 23,49 / 54,78 | 40,57 / 99,01 | 56,51 / 136,38 | 71,25 / 168,25 |
| Tendencia lineal | 21,31 / 50,58 | 40,14 / 104,33 | 60,76 / 157,68 | 82,16 / 206,03 |
| **Ridge** | **18,92 / 40,69** | **33,09 / 77,63** | **47,38 / 110,28** | **60,91 / 137,98** |
| Random Forest | 16,76 / 40,10 | 29,38 / 76,52 | 42,73 / 109,30 | 54,95 / 135,82 |
| HistGradientBoosting | 16,97 / 39,17 | 29,55 / 75,42 | 42,61 / 108,21 | 54,82 / 135,08 |
| XGBoost | 17,18 / 39,92 | 29,47 / 75,91 | 42,39 / 108,30 | 54,84 / 135,17 |

| Castellón — método | 5 min (41.150) | 10 min (39.725) | 15 min (38.369) | 20 min (37.117) |
|---|---:|---:|---:|---:|
| Persistencia | 8,76 / 24,49 | 13,18 / 36,92 | 16,73 / 46,77 | 19,73 / 55,16 |
| Tendencia lineal | 10,42 / 28,64 | 17,91 / 48,39 | 25,19 / 67,00 | 32,52 / 85,47 |
| **Ridge** | **9,83 / 27,29** | **15,99 / 43,21** | **21,74 / 56,18** | **27,65 / 67,73** |
| Random Forest | 9,37 / 25,74 | 14,81 / 41,60 | 19,68 / 56,30 | 24,74 / 70,95 |
| HistGradientBoosting | 9,77 / 26,18 | 15,43 / 42,25 | 20,55 / 56,63 | 25,95 / 71,84 |
| XGBoost | 10,07 / 26,44 | 15,48 / 42,65 | 20,68 / 57,05 | 25,97 / 71,87 |

En `[900,1000)` a 20 min, Ridge tuvo **92,18 ppm** de MAE en Bangladesh (n=166, persistencia 144,97, tendencia 142,66) y **168,75 ppm** en Castellón (n=158, persistencia 162,24, tendencia 221,73). Su sesgo en ese régimen cambió de **−38,54 a +120,56 ppm**. En Castellón, **36.412 de 37.117** referencias compartidas a 20 min están por debajo de 800 ppm; la prevalencia, la instrumentación y el nivel educativo no coinciden con Bangladesh. El MAE externo menor en términos absolutos no demuestra que sea más fácil anticipar un cambio relevante en cualquier aula. Ver [regresión por aula/escuela, régimen, horizonte y disponibilidad](../../data/evaluation/evidence/ml-v1/final/regression.csv), incluidos sesgo, mediana, p90, R² y cobertura propia frente a la cohorte compartida.

## Alertas a 20 min y emparejamiento

La tendencia lineal usa tres lecturas y tiempos observados; su alerta original exige pendiente >2 ppm/min y ETA redondeada ≤20 min. La política común toma el primer horizonte con CO₂ previsto ≥1.000 bajo el umbral actual, incluso si decrece después. La ETA interpolada es una **estimación**. Las reglas fijas de 800/1.000 ppm no producen ETA. El aviso reactivo es independiente del pronóstico; el protocolo distingue propuestas, emisiones con rearme, episodios, casos sin evidencia suficiente y abstención. Una detección se empareja una sola vez por episodio. La **FAR** se calcula con propuestas negativas; precisión/F1 utilizan detección por episodio y falsas emisiones.

| Método | Bangladesh detectados/40 | Falsas emisiones / propuestas (6.048 neg.) | Castellón detectados/41 | Falsas emisiones / propuestas (36.688 neg.) |
|---|---:|---:|---:|---:|
| Persistencia | 0 | 0 / 0 | 0 | 0 / 0 |
| Tendencia (común) | 27 | 21 / 36 | 26 | 163 / 270 |
| Tendencia (original) | 27 | 21 / 35 | 26 | 163 / 272 |
| Fijo preventivo 800 | 29 | 9 / 251 | 24 | 83 / 313 |
| Fijo reactivo 1.000 | 0 | 0 / 0 | 0 | 0 / 0 |
| **Ridge** | **30** | **7 / 12** | **26** | **114 / 173** |
| Random Forest | 28 | 25 / 40 | 32 | 165 / 228 |
| HistGradientBoosting | 29 | 20 / 32 | 32 | 217 / 292 |
| XGBoost | 29 | 20 / 30 | 33 | 185 / 246 |

Ridge: Bangladesh **10 omitidos**, precisión **81,08 %**, F1 **0,779**, anticipación **10 min** (IQR 10–15), error absoluto ETA **2,63 min** (30 aciertos). Castellón **15 omitidos**, precisión **18,57 %**, F1 **0,287**, anticipación **9,61 min** (IQR 9,58–14,61), error ETA **4,00 min** (26 aciertos). La tendencia original tuvo anticipación mediana **10,00 y 14,57 min**, respectivamente. Ridge hizo **59/124** propuestas repetidas suprimidas y **0/4** emisiones positivas duplicadas; **7/20** falsas emisiones tenían un cruce observable posterior al horizonte en el mismo tramo. Se observaron **1.419/352** referencias reactivas y **40/42** emisiones reactivas; **14/5.503** referencias se censuraron y **201/30.163** quedaron sin historia común. Las emisiones censuradas de Ridge fueron **0/21**, sin clasificarlas como falsas. Cobertura de las oportunidades evaluables comunes a 20 min: **6.209/6.209** y **36.839/36.839**.

No todos los horizontes mejoran: en Bangladesh Ridge detectó **24/28/29/30** episodios para 5/10/15/20 contra **23/30/27/27** de tendencia original; en Castellón **16/23/26/26** contra **17/23/27/26**. El estado de emisión se reproduce por horizonte, por lo que el recuento de detecciones no tiene por qué ser monótono. Los [resultados completos](../../data/evaluation/evidence/ml-v1/final/alerts.csv) separan oportunidades comunes y propias. Los índices por episodio y por aula están en [`final/alerts/`](../../data/evaluation/evidence/ml-v1/final/alerts/); los archivos completos de emisiones e individuales permanecen en la corrida local. La mayor detección externa de XGBoost y otros árboles es descriptiva: no se usó para cambiar el modelo.

## Incertidumbre, robustez e interpretación

Bootstrap pareado, 1.000 réplicas, semilla 53017 y bloques aula×semana UTC, tanto para error/FAR como para detección agrupada por semana del cruce. No se informa IC cuando hay menos de diez bloques informativos. En Bangladesh, a 20 min hay **6 bloques** de regresión/FAR y **4** de episodio: diferencias puntuales de Ridge frente a tendencia **−21,25 ppm de MAE**, **+7,5 puntos de recall** y **−0,38 puntos de FAR**. No se concluye significancia con esos tamaños.

En Castellón a 20 min, Ridge frente a tendencia: diferencia MAE **−4,86 ppm** (IC 95 % **[−5,87; −3,93]**; 53 bloques); frente a persistencia, **+7,93 ppm** (**[6,96; 9,18]**). Frente a la política original, diferencia de recall **0,0 puntos** (**[−12,50; +11,91]**; 16 bloques con episodios); diferencia FAR **−0,27 puntos** (**[−0,35; −0,20]**; 53 bloques). Los [intervalos pareados](../../data/evaluation/evidence/ml-v1/final/uncertainty.csv) son condicionales a estas aulas y semanas, no a poblaciones de escuelas.

Estrés en Bangladesh test, manteniendo objetivos limpios: a 20 min Ridge pasó de **60,91 ppm** a **72,30** con σ=12 y **102,25** con σ=30; persistencia en ese último caso **83,63 ppm**. Al retirar 5 % aleatorio de lecturas, Ridge produjo **6.204/7.585** pronósticos y el respaldo de tendencia elevó disponibilidad a **6.525/7.585**. Con huecos programados de 4 lecturas, **7.016/7.585 → 7.097/7.585**. Los errores condicionados a predicciones disponibles no se interpretan como mejoras por perder datos. En el subconjunto local de **693** cambios de pendiente pronunciados a 20 min, Ridge dio **201,99 ppm**, tendencia **348,41** y persistencia **277,65**; en las **2.138** referencias equivalentes externas, **149,11 / 200,23 / 108,58**.

En la campaña **simulada** principal de Fase 3, a 20 min y con 60 min observados, Ridge/tendencia: **205,04/154,46 ppm** para el enlace nominal (7.200 referencias) y **203,22/49,48 ppm** bajo interrupción (1.920). Los denominadores son diferentes; quedarnos solo con tramos continuos cambia la composición, por lo que el MAE de tendencia menor bajo interrupción no significa una mejora por perder lecturas. La [tabla de estrés](../../data/evaluation/evidence/ml-v1/final/robustness.csv) conserva comparaciones sobre las mismas referencias y [cobertura/respaldo](../../data/evaluation/evidence/ml-v1/final/stress_coverage.csv) por régimen. No se fusionaron datos sintéticos con los reales.

Se conservaron [coeficientes estandarizados](../../data/evaluation/evidence/ml-v1/development/structural_importance.csv) y [permutación por bloques en validación](../../data/evaluation/evidence/ml-v1/development/permutation_validation.csv) (678 bloques de 12 referencias, 8.136 filas). A 20 min, permutar mínimo, valor actual y rezago de 5 min elevó el MAE en **57,83 / 44,03 / 40,10 ppm**, respectivamente. Las variables son correlacionadas y permutarlas por separado puede producir combinaciones atípicas; estos valores no identifican causas ni justifican cambiar el conjunto de entrada. Los [casos temporales](../../data/evaluation/evidence/ml-v1/figures/temporal_cases.svg) son los primeros por categoría y fuente, con datos fuente conservados.

## Eficiencia, paquete y reproducibilidad

Windows x64, Intel Core i5‑8300H (4 núcleos/8 hilos, ~17 GB RAM), Python 3.12.10, scikit-learn 1.9.0, XGBoost 3.1.3 y las [versiones fijadas](../../ml/requirements-phase5.txt). Un hilo por biblioteca y estimador, semilla 53017. **98,78 s** acumulados dentro de fit para los 80 ajustes, sin I/O ni búsqueda de alertas. Medición escalar sobre 128 ventanas de validación precalentadas:

| Modelo | Fit de cuatro horizontes (s) | Mediana / p95 (ms) | Bytes serializados |
|---|---:|---:|---:|
| Ridge | 0,054 | 1,15 / 1,41 | 2.466 |
| Random Forest | 11,105 | 10,47 / 11,53 | 2.013.318 |
| HistGradientBoosting | 0,866 | 2,89 / 3,38 | 231.923 |
| XGBoost | 1,532 | 0,98 / 1,25 | 135.866 |

El empaquetador observó un conjunto de páginas en memoria de **86.966.272 bytes antes de cargar el modelo** y **245.264.384 bytes tras la inferencia de validación** (proceso Python entero con librerías y tablas; no RAM incremental del modelo). No se midió latencia extremo a extremo ni tiempo de respuesta de actuadores. [Ficha del modelo](FASE_5_MODEL_CARD.md) y [paquete portable](../../data/evaluation/evidence/ml-v1/model/) con `joblib`, parámetros JSON, ejemplo UTC, semillas, dependencias y huellas. El JSON reprodujo las predicciones de las cuatro cabezas en **8.299** referencias de validación, diferencia máxima **0 ppm**.

**10 pruebas de Fase 5 aprobadas, 0 fallidas y 0 omitidas** en el resultado final. Incluyen paridad del comparador Node, causalidad y orden de características, ventana incompleta, ETA no monótona, abstención, rearmado, censura, denominadores, bloqueo temporal y ajuste/deserialización repetibles. Se repitió el entrenamiento real de Ridge una vez: **0 ppm** de diferencia máxima en validación (`atol=1e-8`); no se afirma igualdad de los binarios serializados. El verificador cotejó **12 artefactos del sello y 27 finales**, reconciliando las **80.700 filas** de referencias, MAE/RMSE/sesgo, episodios, emisiones y fuentes de figuras con sus tablas. Los tiempos, memoria y benchmarks no forman parte de la igualdad numérica.

## Archivos, comandos y conservación

Evidencia compacta: [manifiestos y tablas](../../data/evaluation/evidence/ml-v1/) y [35 huellas](../../data/evaluation/evidence/ml-v1/checksums.sha256), índice SHA-256 `3db62df8ac62bea38163710b0c1e406c94371f919464d9d0536a213bd58f11d7`. Las corridas completas quedan locales en `data/evaluation/ml/runs/aulaco2-v1-frozen` y `data/evaluation/ml/runs/aulaco2-v1-final-product`; incluyen los cuatro modelos y predicciones individuales comprimidas por fuente. Las corridas preliminares se conservaron separadas. Los originales de Fase 4 no se duplican. Las curvas, histogramas, dispersión, series y barras de incertidumbre llevan CSV fuente en [`figures/`](../../data/evaluation/evidence/ml-v1/figures/). Para regenerar desde la raíz con la implementación corregida, usar destinos nuevos:

```powershell
py -3.12 -m venv .venv
$py = '.\.venv\Scripts\python.exe'
& $py -m pip install -r ml/requirements-phase5.txt
if ($LASTEXITCODE) { throw 'Entorno no instalado' }
$env:OMP_NUM_THREADS = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:MKL_NUM_THREADS = '1'
$dev = 'data/evaluation/ml/runs/repro-development'
$eval = 'data/evaluation/ml/runs/repro-final'
& $py -B ml/src/phase5_train.py $dev
if ($LASTEXITCODE) { throw 'No se pudo sellar desarrollo' }
& $py -B ml/src/phase5_evaluate.py $dev $eval
if ($LASTEXITCODE) { throw 'Falló la evaluación' }
& $py -B ml/src/verify_phase5.py $dev $eval
& $py -B -m unittest discover -s ml/tests -p test_phase5.py -v
& $py -B ml/src/package_phase5.py $dev 'data/evaluation/ml/repro-model'
```

Se necesitan las salidas `phase4-a` recuperables según el [protocolo de Fase 4](FASE_4_CIERRE.md). El manifiesto de una nueva corrida identifica sus propios tiempos y hashes. Para reproducir la corrección histórica sin ajustar otra vez, `ml/src/reseal_phase5.py` verifica el sello preliminar y reproduce su validación a partir de los artefactos ya entrenados. Los scripts de Fase 5 están en `ml/src/`, el protocolo y espacios en `ml/configs/`, y las pruebas en `ml/tests/test_phase5.py`. El DOCX y las evidencias de Fases 2–4 conservan su contenido.

## Artículo IEEE y propuesta para Fase 6

Para siete páginas, priorizar **una tabla conjunta MAE/RMSE por horizonte y cohorte**, **una tabla preventiva a 20 min** con denominadores/precisión/anticipación y **una figura de error por horizonte** o un contraste temporal con detección, falsa alarma y omisión. Explicar elección en validación, cambio de dominio, bloques y diferencias entre alerta reactiva, pronóstico, ETA y cruce observado. No declarar mejoras universales, potencia suficiente, resultados peruanos ni validación física.

Fase 6 propuesta: implementar el JSON lineal en un adaptador en paralelo y comprobar paridad contra el paquete con las cuatro salidas. **Mantener dos ventanas**: `trend_n=3` para tendencia convencional y **4 puntos de rejilla a 5 min** para Ridge. La interfaz actual pasa solo tres puntos por configuración predeterminada; no se puede insertar el modelo sin resolver esa diferencia y el reloj de disponibilidad. Validar congelado el escalado, vigencia, huecos, abstención, respaldo y presupuesto de inferencia antes de incorporar el predictor a decisiones. Conservar umbral reactivo y registrar pronóstico, versión, calidad y política por separado. Evaluar primero en reproducción y en paralelo; la activación requerirá ensayos adicionales y evidencia de campo propia. **No se inició la Fase 6.**
