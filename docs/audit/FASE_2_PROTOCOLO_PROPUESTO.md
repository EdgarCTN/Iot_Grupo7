# AulaCO₂ — Propuesta de protocolo experimental para la Fase 2

**Estado: propuesta para aprobación; no implementada ni ejecutada.** Basada en las secciones II-C, III-B–E, Tablas III–VII y ec. (3) del manuscrito identificado en [el cierre de auditoría](FASE_1_1_CIERRE.md).

## 1. Definiciones del artículo y decisiones pendientes

| Concepto | Regla explícita del manuscrito | Propuesta para lo que falta acordar |
|---|---|---|
| Unidad de análisis | III-A: sesión simulada. Tabla IV: la primera alerta cuando hay varias en una misma subida. | Una sesión de rampa o rampa–meseta representa una oportunidad, aunque el ruido genere oscilaciones. No crear episodios nuevos por reapertura. Registrar todas las transiciones y cuántas se ignoraron. |
| Detector de tendencia | II-C/III-D: estado `Alerta temprana` bajo `Cu=1000`, `m>mr` y `η≤Ta`; la ETA requiere `m>0,5`. Base: `N=3`, `mr=2`, `Ta=20 min`. | Definir arranque de ventana completa para perfil de ecuaciones; para paridad, preservar que el backend ya calcula con dos puntos. Usar el primer inicio de la alerta preventiva y distinguir el aviso reactivo. |
| Comparador fijo 800 | III-D: primer `800≤Ck<1000` sin tendencia. Evaluar a 20, 30 y 60 min. | Horizontes solo califican el mismo aviso, no cambian el inicio del comparador. Una sesión cuyo primer salto llega directo a 1000 puede quedar sin aviso preventivo. |
| Detector fijo 1000 | III-D: avisa en el cruce, referencia sin anticipación. | Registrar instante de primera muestra `Ck≥1000`. Reportar demora sobre el cruce interpolado; puede ser positiva aun si no hay anticipación. Mantener separada la referencia ideal puntual de la detección muestreada. |
| Alerta correcta | Tabla IV: el cruce ocurre dentro de `Ta` desde el inicio, `tc−ta≤Ta`; la métrica de anticipación parte de una lectura bajo `Cu`. | Exigir aviso estrictamente anterior al primer cruce válido y etiquetar `0<L≤H`; la coincidencia en tiempo se registra como reactiva/tardía. Conservar otra columna para la variante literal si se quiere auditar la frontera. |
| Incorrecta, cruce posterior | Tabla IV: hay cruce, pero después del horizonte. | Si se observa `L>H`, contar incorrecta por cruce tardío **respecto al horizonte del aviso**, distinta de haber emitido el aviso tarde. |
| Falsa alarma | Tabla IV: hubo alerta, no hubo cruce y se observó el horizonte completo. | Clasificar con la referencia declarada y registrar el fin. Mantener la tasa por sesiones negativas, separada de la fracción de falsas entre avisos. |
| No evaluable | Tabla IV: la observación termina antes de completar `Ta` sin cruce; se excluye y se cuenta. | Caso de aviso censurado cuando `tfin<ta+H` sin cruce observado. Marcar aparte series inválidas y referencias sin bracket; no convertir una referencia ausente en negativa observada. |
| Tardía | Tabla IV: alerta declarada con `Ck≥Cu`, ni correcta ni incorrecta. | Reportar avisos reactivos y su demora por separado. Etiquetar avisos que ocurran después del primer cruce válido aunque la lectura haya vuelto a bajar; excluirlos del conteo preventivo. |
| Cruces no detectados | IV-B afirma que ningún cruce ocurrió sin alerta previa; no hay definición formal en Tabla IV. | Un positivo con cruce válido sin aviso anterior queda como «sin detección anticipada», con subtipos: aviso reactivo, aviso posterior, o sin aviso. Si hubo alerta anterior fuera de horizonte, contar como aviso temprano fuera de plazo, no como ausencia de alerta. |
| Anticipación | III-D: \(L=t_c-t_a\); Tabla IV reporta mediana e IQR. | Para la distribución de anticipación incluir avisos preventivos con cruce confirmado, dentro o fuera del horizonte; además mostrar el subconjunto correcto con tamaño. Publicar Q1/mediana/Q3, cuantiles lineales tipo 7. |
| Error ETA | Ec. (3): \(e_k=\eta_k-(t_c-t_k)\) para cada lectura de la alerta con ETA definida. Promedio firmado y MAE. | Primario: lecturas anteriores al cruce de la primera alerta preventiva continua, con ETA definida; fijar si se incluyen alertas fuera de horizonte. Reportar `n` de lecturas y sesiones, MAE agrupado por lecturas y resumen por sesión como contraste de ponderación. No asignar ETA a los detectores fijos. |
| Cruce interpolado | III-D: entre las dos lecturas que delimitan 1000 ppm; no detalla múltiples cruces. | Primer par adyacente ordenado \(y_i<1000\le y_{i+1}\), \(t_c=t_i +(t_{i+1}-t_i)(1000-y_i)/(y_{i+1}-y_i)\). Registrar empate y bracket; sin interpolación a través de huecos no autorizados ni antes de la primera muestra. |
| Cruce teórico | III-C define rampas y mesetas, sin dar una regla explícita de etiquetado del cruce teórico. La derivación `200/m` de IV-E es nominal, no una definición del evaluador. | En rampa \(t^*=(1000-450)/m\) si el tramo alcanza el objetivo; en rampas con tope <1000 no hay cruce latente. Guardar ambos cruces; usar **interpolado como análisis primario para tiempos del artículo** y latente como contraste. Para tasas por clase mostrar ambas etiquetas y sus desacuerdos, no reemplazar una silenciosamente. |
| Denominador de correctas | III-E dice «7 aciertos de cada 10 alertas»; Tabla V usa `/200` por tasa y IV-B dice que todas las sesiones tuvieron aviso. | Reportar desempeño entre avisos previos evaluables **y** entre sesiones positivas evaluables. Aunque ambos sean iguales en un caso, declarar los dos conjuntos. |

## 2. Diseño y generación propuesta

1. **Ruta histórica.** Si se recuperan archivos: congelar hash, procedencia y commit de cada archivo; ejecutar el procedimiento original en un entorno aislado autorizado y comparar primero las dos celdas sospechosas. Mantener salidas históricas separadas de todo resultado nuevo. Si no aparecen: registrar la campaña como **nueva, basada en el protocolo documentado**, no como réplica de los números.
2. **Cuadrícula base, 3000 sesiones a σ=4 ppm.** Positivas: `6 tasas × 200 = 1200`, \(m\in\{3,6,9,12,15,20\}\). Negativas: `3 tasas × 3 topes × 200 = 1800`, \(m\in\{3,6,12\}\), \(P\in\{750,850,950\}\). Origen común latente 450 ppm, rejilla recomendada `t=0,5,10,…` en minutos.
3. **Trayectorias y duración.** Positivas: \(C^*(t)=450+mt\). Como la duración no está indicada, se propone incluir la malla hasta el primer múltiplo de cinco que cubra \(t^*+20\) min y guardar la regla en el manifiesto. Esto da margen para observar el bracket sin detenerse a partir de la señal ruidosa. Negativas: \(C^*(t)=\min(450+mt,P)\) y fin latente \(t_p+150\) con \(t_p=(P-450)/m\); registrar muestras de malla hasta el último instante no posterior a ese fin. Si se necesita una lectura adicional para observar los 150 minutos completos en la malla, aprobar y declarar esa extensión antes de generar. Distinguir inicio latente de meseta y primera muestra en meseta. Si la serie observada no cruza cuando la latente sí, registrar la discordancia; no forzar el cruce.
4. **Ruido y cuantización.** Interpretación propuesta, no confirmada históricamente: \(y_k=C^*(t_k)+\sigma Z_k\), con \(Z_k\sim N(0,1)\) independientes por lectura. Aplicar el tope a la **latente antes del ruido**. Preservar observaciones en precisión flotante y decidir si \(t=0\) también se perturba; se recomienda perturbar todas las muestras y documentar que 450 es el estado latente. No limitar ruido, redondear CO₂ o sustituir muestras inválidas sin una regla aprobada. Si se reproduce un perfil instrumental cuantizado, exportarlo como variante. La demo actual integra ruido sobre el estado y no sirve como sustituto.
5. **Semillas y versiones.** Aprobar por anticipado una semilla maestra fija y publicarla. Derivar una semilla por clave estable `campaña/régimen/tasa/tope/réplica`, mediante SHA-256 con serialización especificada; si se aprueba `mulberry32` de 32 bits con Box–Muller, fijar orden, inicialización y política determinista de colisión antes de correr. Recomendación: usar las mismas innovaciones estandarizadas dentro de cada clave al escalar σ para sensibilidad pareada; no reutilizar una semilla entre sesiones distintas. Almacenar clave, semilla efectiva, runtime, algoritmo/versiones, commit, hashes y formato de salida. No seleccionar semillas por concordancia con la Tabla VI.
6. **Robustez y sensibilidad.** Propuesta: repetir la cuadrícula con σ=8 y 12 bajo idéntica política; estas campañas se reportan aparte de las 3000 base. Para Tabla VII, reutilizar las mismas sesiones a σ=4 y variar únicamente `N∈{3,4,5}`, `mr∈{1,2,3}` o `Ta∈{10,20,30}` respecto de la base. Publicar las tasas 3, 6, 12 exigidas por la tabla y cualquier otra tasa como extensión predeclarada. Para `Ta` variable, mostrar el resultado con su propio `Ta` (manuscrito) y opcionalmente con horizonte común de evaluación, pues cambiar regla y puntuación a la vez afecta comparabilidad.
7. **Sensibilidad de señales variadas.** Cambios de pendiente, ventilación, ocupación intermitente, huecos, ruido correlacionado y realimentación del ventilador son extensiones posteriores o anexos expresamente aprobados. No incorporar esas señales a las 3000 de referencia ni atribuir escenarios sintéticos a ocupantes reales.

## 3. Evaluación, denominadores y verificación

- Guardar una fila por `sesión × detector × horizonte` con números latentes y observados trazables, bracket, inicio del primer aviso, estado final, recuento de reaperturas, motivo de exclusión y clase. El detector 800 se evalúa sobre las mismas lecturas que los otros dos; no usar `classify` con umbral 800 como sustituto.
- Métricas primarias: **acierto por aviso** = correctas / (correctas + posteriores al horizonte + falsas); **detección a tiempo por positivo** = positivos con aviso correcto / positivos evaluables; **cobertura anticipada** = positivos con cualquier aviso anterior / positivos evaluables; **tasa de falsas por negativo** = negativos con aviso y falsa alarma evaluable / negativos evaluables. Reportar las exclusiones y censuras por separado para cada denominador; sin avisos o sin casos usar «no evaluable», no 0 %. Registrar reactivas, avisos posteriores, sin detección, sin aviso en negativos, y tiempo de observación. Cada tabla debe explicar si los denominadores son iguales a 200 y por qué.
- Criterios exploratorios del artículo: mediana de anticipación ≥10 min, alertas correctas ≥70 %, MAE ETA ≤5 min; indicar `cumple / no cumple / no evaluable`, con numerador y denominador para el porcentaje y soporte para mediana/MAE. La latencia física ≤5 s, entrega, reanudación y detección de desconexión quedan **pendientes de validación física**. Añadir, si se aprueba, intervalos descriptivos agrupados por sesión y conservar diferencias pareadas, sin inferir representatividad de aulas.
- **Paridad con software.** Proponer perfil `articulo` con ecuaciones literales sin redondeo antes de decidir, y perfil `backend` con clamp, redondeo de ETA, arranque de ventana y reglas del commit. Usar `linearTrend`, `etaToThreshold` y `classify` en la ruta operativa; verificar la ruta que los compone con ejemplos de `Pipeline.ingest`. Para el oráculo usar cálculo independiente (por ejemplo, Python estándar con la forma OLS de sumas), sin importar módulos del producto. Congelar tolerancias de pendiente y ETA y exigir coincidencia exacta de estados/eventos para el mismo perfil; diferencias entre perfiles quedan documentadas, no ocultas con tolerancias.
- **Cotejo histórico de 926.** Obtener 60 series, fronteras de reset, 926 registros esperados, outputs de referencia, tolerancias, comando y commit. Preservar el resultado por lectura, incluidas entradas, diferencias y motivo. Si falta algo decisivo, generar casos nuevos de tamaño derivado del protocolo, sin forzar el número 926.
- **Generación editorial.** Validar los resultados por sesión antes de producir tablas V–VII, Fig. 2 (incluidos IDs de corridas y escala del eje), cuadro de robustez y cumplimiento. Regenerarlos con un único comando desde manifiesto y resultados. Conservar datos que alimentan el gráfico, etiquetas, redondeos y política de selección de casos fijada antes de la corrida.

## 4. Estructura de archivos propuesta

```text
evaluation/
  README.md
  configs/                      # protocolo versionado y escenarios
  src/                          # generación, evaluación y exportación
  reference/                    # oráculo independiente y su entorno
  test/                         # fixtures pequeños y casos de frontera
data/evaluation/
  original/                     # solo si se recupera; inventario y hashes
  simulation/
    <run-id>/
      manifest.json
      sessions.csv
      readings.csv               # latente, observada, tiempo y semilla/ID
      detections.csv             # métricas y categorías por detector/sesión
      eta_errors.csv
      comparison.csv             # paridad y diferencias por lectura
      summary.csv
      criteria.csv
      tables/
      figures/
      checksums.sha256
  castellon/raw/                 # origen externo futuro, separado
docs/research/                   # ubicación propuesta para manuscritos/artefactos editoriales
docs/audit/                      # revisión, protocolo y registro de decisiones
```

La ubicación propuesta de `docs/research/` no mueve el DOCX actual. Las corridas deben escribir en un destino nuevo, nunca sobre archivos de entrada ni sobre la base operativa. Definir antes cuáles archivos grandes se versionan y cuáles se conservan externamente con hash y ruta reproducible.

## 5. Pruebas del futuro evaluador

| Área | Casos de aceptación |
|---|---|
| Generador | Misma configuración/semilla → mismos datos; distintas claves generan secuencias propias; 1200/1800 y 200 por celda; extremos de la malla y meseta; separación señal/ruido; σ=0 coincide con la latente; σ=4/8/12 se comprueba sin tolerancias elegidas después del resultado. |
| Detector | Umbrales 800/1000 inclusivos según regla; salto directo al objetivo; pendiente exacta en límites `0,5` y `mr`; ETA exactamente en el horizonte y en ambos lados del redondeo; dos puntos frente a ventana completa; timestamps repetidos, tardíos y huecos. |
| Cruces/etiquetas | Interpolación exacta en rampa, ausencia teórica en meseta, cruce observado espurio, observación que inicia por encima, múltiples cruces ruidosos, empate, censura antes del horizonte y repetición en la misma subida. |
| Contabilidad | Casos verdaderos, posteriores al horizonte, falsas, tardías, sin aviso y censurados; sumas por sesión y denominadores coherentes; métricas vacías sin porcentajes artificiales. |
| Control 800/850 | Rampa sin ruido a 3 ppm/min, meseta 850 y seguimiento completo: activación preventiva y falsa alarma frente a 1000. Control de tope 750 sin activación; control 950 con activación. Prueba de contrato, no reconstrucción del 194/200. |
| Oráculo y reportes | Comparación numérica y discreta con fronteras de sesión; diferencias trazables; consistencia entre tabla, figura y resumen; segunda corrida idéntica en salidas deterministas. |

## 6. Plan, decisiones y criterios de aceptación

| Orden | Implementación después de aprobación | Criterio de aceptación |
|---|---|---|
| 1 | Inventariar originales o autorizar ruta de campaña nueva; congelar especificación y versión base. | DOCX, artefactos y faltantes identificados con fuentes y hashes; cualquier campaña nueva se distingue del resultado histórico. |
| 2 | Fijar entorno y obtener TAP funcional en un ejecutor autorizado. | Comando y registro con commit, versiones, duración, aprobadas/fallidas/omitidas y cobertura; sin escribir en BD operativa ni usar broker público. |
| 3 | Implementar generador, reglas, oráculo y pruebas del módulo. | Casos de frontera pasan y la fuente de cada etiqueta se puede reconstruir. Perfil backend y perfil literal comparables y versionados. |
| 4 | Auditar 194/200 y 926; correr cuadrícula base, robustez y sensibilidad aprobadas. | Originales conciliados fila a fila, o cifras marcadas históricamente no reproducibles; ninguna semilla ajustada para coincidir. 3000 sesiones base trazables y métricas derivadas con denominadores. |
| 5 | Regenerar tablas/figuras y resumen; preparar revisión editorial. | Repetibilidad demostrada mediante checksums de salidas deterministas. Criterio por escenario y discrepancias explícitas. Plan editorial mantiene siete páginas y distingue hardware pendiente. |

**Decisiones que requieren aprobación:** (1) continuar con originales, campaña nueva o ambas; (2) regla exacta de rejilla, duración, ruido, cuantización y semilla maestra; (3) primer cruce, pertenencia a clases, inicio/rearme de episodio, censura, denominadores y agregación ETA; (4) perfiles de paridad, tolerancias y alcance de sensibilidad; (5) entorno autorizado para la suite y lugar de conservación de artefactos. Los horizontes 5/10/15/20, el entrenamiento ML y la validación física quedan fuera de este protocolo de detectores.
