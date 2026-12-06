# AulaCO₂ / Aire CO₂ — cierre de la Fase 3

## Resumen y dictamen

La fase produjo la especificación de AulaCO₂, una actualización de Aire CO₂ con calidad temporal y acceso local endurecido, un simulador reproducible de balance de masa, dos campañas científicas en lazo abierto y un contrato para predictores futuros. **Pasaron 49 comprobaciones sin servidor**, incluida una migración de SQLite en una base descartable. El cierre no certifica integración REST/WebSocket/MQTT con sockets, revisión visual en navegador, compilación ESP32 ni operación física.

| Bloque | Dictamen | Evidencia |
|---|---|---|
| **3.1 Protección de la línea base** | Verificado | `main` inició en `97f7929ef31ec92926e370c0b0aa52aebf8a7c28`, etiqueta anotada `milestone/phase-2` sobre el mismo commit; sin cambios locales versionables iniciales. |
| **3.2 Robustez y seguridad** | Implementado; integración de red pendiente | Reglas temporales, migración aditiva, configuración segura, mitigaciones HTTP/WS/MQTT, lockfile y separación del firmware. Políticas y SQLite comprobadas offline. |
| **3.3 Formalización** | Entregado | Especificación reutilizable con seis diagramas independientes. |
| **3.4 Simulación** | Implementado y probado | Ocho perfiles nuevos, cinco condiciones de enlace (incluida referencia nominal), ruido independiente, parámetros y prueba del ventilador en ambos modos. |
| **3.5 Evaluación avanzada** | Ejecutada y reproducida | 960 sesiones principales y 640 suplementarias, cada campaña repetida con coincidencia de huellas. |
| **3.6 Contrato predictivo** | Implementado y probado sin ML | Tendencia/persistencia convencionales, cuatro horizontes, cruce anticipado y respaldo. |
| **3.7 Pruebas y cierre** | Parcial en integración | 49 comprobaciones aprobadas/0 fallidas/0 omitidas en el comando offline. `npm test`, broker, navegador y compilación física pendientes. |

## Línea base y procedencia

Se consultaron el manuscrito local, la [auditoría 1/1.1](FASE_1_1_CIERRE.md), el [protocolo de Fase 2](../../evaluation/configs/PROTOCOLO_V1.md) y su [informe de cierre](FASE_2_CIERRE.md). El manuscrito mantiene SHA-256 `27ad2a66acfb2f90f3cf054637899149740e902e40b80c9673f82c8dcfd1987f`; sigue siendo un borrador local sin resultados físicos.

Se verificó de nuevo el paquete archivado de Fase 2 y la pareja histórica (**21 huellas**, índice `caf9543b6360fac697ce5b85c9ec045770c4f83e3363cbae6cde6da43c53ef10`). Sus archivos respaldan 9000 sesiones y 327000 lecturas por corrida, 3000 base/6000 de robustez, 9 pruebas específicas, 2528 pares lectura–perfil, 1004/1200 correctas y 812/1800 falsas de tendencia, 1200/1800 falsas del fijo de 800, 200/200 en ambas celdas 850/950 a 3 ppm/min y 162/200 falsas de tendencia en la celda 3/950. Estas **no** confirman 194/200 ni 926/926 históricos.

Además, se regeneró la campaña en un clon local descartable de `milestone/phase-2`, sin ejecutar el producto: **20/20 archivos científicos idénticos** respecto del archivo canónico. El manifiesto nuevo tiene la procedencia del clon y por diseño es diferente. Los módulos históricos `evaluation/src`, `configs`, `checks` y `reference`, y las funciones `linearTrend`, `etaToThreshold`, `classify` y sus parámetros de Fase 2 permanecen intactos. El pipeline actual sí aplica ventana completa y control de calidad; no debe confundirse con el perfil backend histórico de arranque parcial.

## Correcciones H05–H12 y arquitectura

| Hallazgo | Cambio y verificación | Pendiente |
|---|---|---|
| H05 — temporalidad | ISO 8601 con zona, reloj explícito, rechazo futuro/duplicado, historia tardía separada, ventana coherente y cierre monótono. Reapertura tras hueco no extiende artificialmente el evento previo. Pruebas del pipeline y reinicio. | Política de consenso para varios escritores no implementada; operación definida con uno. |
| H06 — credenciales y acceso | Eliminado el Bearer de DTO/UI; controles de `Host`/`Origin`, solo loopback, acceso remoto sujeto a proxy HTTPS autenticado. Descartes sin cuerpos expuestos. Pruebas de política sin sockets. | Integración completa de HTTP/WS y proxy en entorno autorizado. |
| H07 — MQTT | Broker local predeterminado; TLS y credenciales para conexiones remotas; tópico e identidad coherentes; ACL documentadas. | Validación con broker/ACL/certificados reales y TLS en el sketch. |
| H08 — referencia física | Adquisición y aviso local en bucle independiente de tarea de red; CO₂ válido decide aunque falle DHT. Cola de último paquete, identificación de errores y configuración local separada. | Arduino CLI/core ESP32 no disponibles en este entorno. Compilación, calibración, autonomía y tiempos físicos pendientes. |
| H09 — operación y almacenamiento | CSV rechaza >50.000 filas; escape de celdas de texto, WS limitado, KPI declara truncamiento de lecturas. SQLite conserva registros históricos y pruebas migran una base anterior con duplicados. | Cuotas de almacenamiento, retención y pruebas de carga no implementadas. |
| H10 — dependencias y configuración | Lockfile npm v3 con los 138 paquetes resueltos coincidentes con el entorno observado. Defaults de UI desde backend y snapshot por alerta. | `npm ci` limpio multiplataforma no ejecutado; puede requerir distribución o compilador del binario SQLite. |
| H11 — reconexión | Snapshot REST al volver WS, orden y deduplicación del rango visible, aviso de datos vencidos. Prueba de reconciliación y recuperación de simulador sin sockets. | Sin cursor durable ni entrega exactamente una vez. Falta prueba de navegador conectado. |
| H12 — demostración | Guion con BD independiente, procedencia sintética y terminología oficial. Manual local sin broker público ni borrado de historial. | Verificar accesibilidad y presentación interactiva con navegador. |

**AS-IS de Fase 2:** adaptadores → validación → tendencia/ETA → estado/evento → SQLite y dashboard; un simulador de rampas operativo separado de la cuadrícula científica. **Implementado en Fase 3:** calidad temporal e historia independiente entre recepción y analítica; modelo de ambiente y transporte explícitos; persistencia con snapshots y readaptación de WS. **TO-BE:** incorporar datos externos y eventualmente predictores entrenados mediante el contrato, sin abrir una tercera capa funcional ni un servicio de inferencia.

[Especificación oficial y seis diagramas](../arquitectura/AULACO2.md) · [Operación, seguridad y política temporal](../arquitectura/OPERACION.md) · [Modelo, unidades y escenarios](../arquitectura/SIMULADOR.md) · [Contrato predictivo](../arquitectura/PREDICTORES.md).

## Modelo y escenarios

Se usa balance de masa en zona homogénea. Para generación \(G\) en L/s, volumen \(V\) en m³ y ACH en h⁻¹, la fuente es \(60\,000G/V\) ppm/min y la pérdida tiene \(\lambda=\mathrm{ACH}/60\) min⁻¹. La solución exponencial se evalúa con `expm1` por tramos; en \(\lambda=0\) se usa la solución lineal. Los tests verifican equilibrio, ausencia de fuente y ventilación, estabilidad para λ pequeño, transiciones, entradas inválidas y semillas. La tasa ilustrativa de generación por persona se referencia a [Persily y de Jonge, DOI 10.1111/ina.12383](https://doi.org/10.1111/ina.12383); volumen, concentración exterior, ocupación y ACH son supuestos sintéticos, no estimaciones de un aula real.

Se mantienen los cuatro perfiles clásicos y se añaden acumulación constante, acelerada, desacelerada, cambio de pendiente, estabilización, ventilaciones repentina/gradual y generación intermitente. Ruido, fallos de transporte, reloj lógico y recepción se registran por separado. En lazo cerrado, la orden virtual cambia el ACH del paso siguiente y caduca tras perder entregas. La actuación física sigue independiente y no se midió eficacia de intervención.

## Campaña avanzada y resultados

Los protocolos [principal](../../evaluation/advanced/PROTOCOL.md) y [suplementario](../../evaluation/advanced/PROTOCOL_LOW_LOAD.md) se fijaron antes de sus respectivas corridas. El principal compara tres métodos en 8 perfiles × 2 ruidos × 2 transportes × 30 réplicas. Son 960 sesiones, 29.760 observaciones generadas, 27.840 recibidas y 3.240 filas episodio–detector. Se usa cruce latente interpolado a 1 min y contraste observado sin interpolar a través de pérdidas; rearme latente en 950 ppm. Los resultados son descriptivos y pareados. El lazo permanece abierto durante ambas campañas.

| Condición | Fijo 800: correctas / positivas | Tendencia: correctas / positivas | Tendencia: omitidas preventivas | MAE ETA de tendencia |
|---|---:|---:|---:|---:|
| σ=4, nominal | 270/270 | 240/270 | 30 | 0,51 min |
| σ=4, interrupción | 240/270 | 210/270 | 60 | 0,48 min |
| σ=12, nominal | 264/270 | 240/270 | 30 | 0,79 min |
| σ=12, interrupción | 236/270 | 210/270 | 60 | 0,76 min |

El fijo 1000 tiene **cero avisos anticipados por definición**, y sus respuestas reactivas y demoras se reportan en `summary.csv`. La tendencia perdió **30/30** detecciones anticipadas del cambio de pendiente bajo la interrupción, con ambos niveles de ruido; en generación intermitente acertó **30/60** aun en nominal. El MAE durante interrupciones está condicionado a los avisos/lecturas que pudieron medirse: una media menor en los casos restantes no mejora la cobertura. La configuración principal no generó oportunidades negativas completas; su tasa de falsas alarmas se deja no evaluable.

El suplemento de **640 sesiones** (19.840 observaciones generadas) se añadió para caracterizar falsas alarmas con menor carga, sin ajustar ni sustituir el resultado principal. Dio:

| Ruido y transporte | Fijo 800: falsas / negativas evaluables | Tendencia: falsas / negativas evaluables | Censura fijo 800 / tendencia |
|---|---:|---:|---:|
| σ=4, nominal | 35/140 | 0/160 | 20 / 0 |
| σ=4, interrupción | 35/140 | 0/160 | 20 / 0 |
| σ=12, nominal | 36/139 | 0/154 | 21 / 6 |
| σ=12, interrupción | 36/139 | 0/154 | 21 / 6 |

En el suplemento no hubo positivos; el fijo 1000 registró 0/160 negativas con alerta preventiva por diseño, en cada condición. No se deben mezclar las tasas de ambas campañas ni atribuir al umbral de 800 ppm una superioridad general. Los cruces múltiples, cambios rápidos y ventanas tras pérdidas justifican estudiar predicción multihorizonte, sin asumir que ML resuelva el problema. No se entrenó ningún modelo.

[Resultados principales](../../data/evaluation/evidence/advanced-v1/principal/) · [Tabla por condición](../../data/evaluation/evidence/advanced-v1/principal/tables/by-condition.csv) · [Figura editable](../../data/evaluation/evidence/advanced-v1/principal/figures/illustration.svg) · [Suplemento](../../data/evaluation/evidence/advanced-v1/carga-baja/) · [Guía de conservación y recuperación](CONSERVACION_EVIDENCIA_FASE_3.md). Cada campaña contiene manifiesto, huellas, valores latentes a un minuto, observaciones y episodios individuales. Las dos trazas más grandes de cada campaña están en el ZIP de conservación. El principal también contiene avisos, errores ETA individuales y fuentes de figura. Los segundos directorios quedaron en el temporal de OpenCode; el índice del principal es `9db959a03d4c3a5016d15fb6a5d4697d838fb5effc65f5e4ec273968b47cb64d` (**11 archivos**); el del suplemento es `87c2d07134b6fba159fa3abc5763fcd81e7397f563724dadef54155d6e262bed` (**6 archivos**).

## Dashboard, pruebas y operación

El panel identifica Aire CO₂ como implementación de AulaCO₂, muestra procedencia, latente/renovación en simulación, lazo, parámetros, actuadores, huecos y datos vencidos, y distingue aviso reactivo de alerta preventiva. Identifica los indicadores como operativos. No se activó un modelo de IA.

Windows x64, Node 22.20.0, npm 10.9.3, Python 3.12.10. Comandos comprobados (usar nuevos destinos):

```powershell
node --test test/access.test.js test/actuators.test.js test/alerts.test.js test/environment.test.js test/filter.test.js test/forecast.test.js test/kpis.test.js test/migration.test.js test/status.test.js test/storage.test.js test/temporal.test.js test/trend.test.js evaluation/advanced/episodes-checks.mjs evaluation/checks/evaluation-checks.mjs
node evaluation/advanced/run.js data/evaluation/advanced/repro-a
node evaluation/advanced/run.js data/evaluation/advanced/repro-b
node evaluation/advanced/run-low.js data/evaluation/advanced/low-repro-a
node evaluation/advanced/run-low.js data/evaluation/advanced/low-repro-b
node evaluation/src/verify.js data/evaluation/advanced/repro-a data/evaluation/advanced/repro-b
node evaluation/src/verify.js data/evaluation/advanced/low-repro-a data/evaluation/advanced/low-repro-b
python -I -S -B evaluation/advanced/check_artifacts.py data/evaluation/advanced/repro-a data/evaluation/advanced/low-repro-a
```

También se comprobaron sintaxis JS, enlaces y huellas de los archivos fuente de ambos manifiestos. La suite de sockets `npm test` no se invocó: sigue sin poder establecerse el entorno aislado con loopback y límites documentado en Fase 1.1; no se encontró ejecutor alternativo disponible. En ese entorno, ejecutar `npm test` y verificar adicionalmente broker privado y reconexión real del panel. Para firmware, cuando existan Arduino CLI, core y bibliotecas, compilar el sketch en una carpeta de Arduino con el mismo nombre base usando `arduino-cli compile --fqbn esp32:esp32:esp32 <carpeta-del-sketch>`. No se comprobó compilación ni se ensayó hardware.

### Archivos y recomendaciones posteriores

- Producto: `src/core/{time,forecast}.js`, `src/api/access.js`, `src/simulation/environment.js`, `src/sources/random.js`, y cambios de integración en pipeline, persistencia, servidor/adaptadores, `public/js`, firmware, `.env.example`, `.gitignore` y `package-lock.json`.
- Verificación: pruebas de acceso, ambiente, pronóstico, migración, almacenamiento y tiempo en `test/`; actualización de `test/api.test.js`; evaluador, protocolos y pruebas en `evaluation/advanced/`. Originales de Fase 2 y DOCX intactos.
- Documentación y evidencia: `docs/arquitectura/`, este informe, README, manual y guion, y dos directorios canónicos bajo `data/evaluation/evidence/advanced-v1/`, con sus trazas en `data/evaluation/evidence/advanced-v1-traces.zip`. Los originales locales permanecen bajo `data/evaluation/advanced/`.

**Artículo:** separar alcance computacional, ventana del producto y perfil histórico. Presentar resultados del nuevo estudio por régimen, con denominadores, censura y MAE condicionado; incluir arquitectura y fases como figuras separadas. Mantener latencia, calibración y eficacia física como pendientes; conservar el límite de siete páginas. El DOCX no se editó.

**Propuesta para Fase 4:** preparar un inventario de posibles datasets con licencia y esquema de identificación, zona horaria, resolución, metadatos de ventilación/ocupación si existen y control de calidad. Acordar criterios de exclusión, partición cronológica por recinto, compatibilidad de horizontes 5/10/15/20 min y conservación de originales con hashes. No se descargó ningún dataset ni se inició esa fase.
