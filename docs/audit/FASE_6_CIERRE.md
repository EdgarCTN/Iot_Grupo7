# AulaCO₂ — Fase 6: Ridge en paralelo y dashboard Aire CO₂

**Resultado:** Ridge `aulaco2-ml-v1` se ejecuta directamente en Node.js con el [artefacto congelado de Fase 5](../../data/evaluation/evidence/ml-v1/model/ridge_parameters.json); el control operativo sigue siendo convencional. Línea base: `milestone/phase-5` (`44113029`). No se reentrenó el modelo ni se actualizaron métricas científicas.

## Integración y dashboard

`src/core/ridge.js` verifica el SHA-256 `8d00d85b04b54063c60082e7f52037257b8668e65b45dc9336004ab8ad72ceb0` y el esquema antes de usar medias, escalas, pesos e interceptos. El pipeline evalúa dos ventanas independientes: tendencia configurable (por defecto, tres observaciones) y Ridge (cuatro puntos a 300 s exactos; 15 min entre extremos). Se conserva el orden de las 11 características de la [ficha](FASE_5_MODEL_CARD.md). Los huecos, reinicios y cambios de fuente o reloj no se cruzan. Con una secuencia temporal irregular o un artefacto inválido, Ridge se abstiene y las reglas convencionales siguen disponibles según su ventana. El aviso reactivo conserva el umbral operativo, **1.000 ppm por defecto**; las propuestas experimentales usan 1.000 ppm fijos.

En SQLite, REST y WebSocket, `forecast` conserva la proyección convencional; `forecast.ridge` incorpora resultado experimental por horizonte, versión, procedencia, vigencia, hash y motivo de indisponibilidad. `forecast.comparison` guarda ambas decisiones y su relación; con umbrales distintos informa que no son comparables. `/api/health` informa si se cargó el artefacto. Ridge no escribe eventos operativos ni actúa en el LED, buzzer o ventilador.

El panel distingue histórico, proyección lineal, Ridge y referencia de 1.000 ppm por trazos y etiquetas; los valores y ETA están también en una tabla. Se retiran las proyecciones vencidas, de otro dispositivo/referencia o sin conexión. En simulación y reproducción, se separa vigencia lógica de caducidad para el panel. La ficha desplegable cita Bangladesh y Castellón, incluida la **menor anticipación externa de Ridge**, y distingue la evidencia de Fase 5 de los KPIs en vivo. El panel conserva escenarios, actuadores virtuales, historial, alertas y ajustes. [Contrato técnico](../arquitectura/PREDICTORES.md).

## Verificación y evidencia

| Comprobación | Resultado |
|---|---|
| Paridad Python–Node | **25 casos**: 7 de Bangladesh, 7 de Castellón y 11 de frontera. Diferencia absoluta máxima observada **0** en características, vectores escalados, ppm y ETA; misma disponibilidad, primer horizonte de cruce y causas de invalidez. Tolerancia absoluta `1e-8` en cada unidad verificada, para redondeo `float64`; el cruce y sus etiquetas deben coincidir exactamente. Se corrigió el oráculo de frontera para usar `float64` también en CO₂ actual, como en el evaluador de Fase 5. No se modificó el modelo ni el código de Fase 5. |
| Pruebas offline dirigidas | **20 aprobadas**, 0 fallidas, 0 omitidas en la corrida final. Incluyen artefacto alterado/ausente, expiración, ventanas inválidas, respaldo, discrepancia sin actuación, trayecto SQLite → handler REST/emisor WS sin sockets, reproducción y series del gráfico. |
| Simulador sin servidor | Acumulación, cambio de pendiente, estabilización y ventilación repentina: cada pasada con 24 lecturas, 22 pronósticos lineales y 21 Ridge. Con interrupción: 20 lecturas, 16 lineales y 14 Ridge; dos reinicios de ventana, incluido el inicio de escenario. |
| Reproducción de extractos reales | 48/48 filas aceptadas por fuente. Bangladesh: 46 lineales y 45 Ridge. Castellón: 40 lineales y 36 Ridge. Prueba de reloj verifica que todavía no se entrega la fila siguiente durante un hueco. |
| Servidor, WS de red y navegador | **Pendientes.** No se inició el producto ni `npm test` completo: el entorno no ofrece el [aislamiento con loopback](FASE_1_1_CIERRE.md#5-verificación-funcional-registro-real). Se confirmó que WSL no tiene distribución instalada y que no hay ejecutor de Windows Sandbox disponible. Los dobles de gráfico/WS no son una prueba visual ni de red. |

Casos trazables en [`test/fixtures/phase6-parity.json`](../../test/fixtures/phase6-parity.json) (`21efef433ea35d2e04e5591f5c69a414a6a69dea34df541c08d843229c594a15`), atribuidos a los depósitos CC BY 4.0 del [cierre de Fase 4](FASE_4_CIERRE.md). Se verifica la salida del modelo congelado, sin revaluar su desempeño. Desde la raíz:

```powershell
node --test test/phase6.test.js test/storage.test.js test/forecast.test.js test/temporal.test.js
# Opcional: regenerar el oráculo en un destino nuevo con el entorno Python de Fase 5.
$oracle = Join-Path $env:TEMP ('ridge-oracle-' + [guid]::NewGuid() + '.json')
.\.venv\Scripts\python.exe -B ml/src/phase6_reference.py $oracle
Get-FileHash $oracle, test/fixtures/phase6-parity.json
```

## Demostración y verificación pendiente

En un ejecutor autorizado con loopback, dependencias disponibles y almacenamiento temporal, correr `npm test` y luego iniciar el producto. Ejemplo PowerShell para que la demostración no toque la base operativa:

```powershell
$env:APP_MODE = 'local'
$env:DATA_SOURCE = 'simulator'
$env:PORT = '3000'
$env:SEED = 'false'
$env:DB_PATH = ':memory:'
npm start
```

Abrir `http://127.0.0.1:3000`. En otra consola, consultar `Invoke-RestMethod http://127.0.0.1:3000/api/health` y `Invoke-RestMethod http://127.0.0.1:3000/api/readings/latest`. En el navegador, confirmar los mensajes `reading` de `/ws`, las etiquetas/ETA de ambas curvas y los estados desconectado/vencido. Verificar teclado, contraste y ancho de 375 px en ambos temas. En el simulador elegir `constante`, `cambio_pendiente`, `estabilizacion` y `ventilacion_repentina`; después `constante` con `interrupcion`. Tras reanudarse el flujo, la tendencia estará lista con tres lecturas continuas y Ridge con cuatro. Probar pausa y pérdida de conexión: el panel debe retirar las proyecciones al vencer.

Para reproducción, partir de los `phase4-a` locales o regenerarlos según el cierre de Fase 4. El exportador escribe **una sola serie**, conserva la marca observada y su referencia causal, nunca rellena valores, y omite filas incompatibles con el filtro operativo. La base de reproducción es siempre en memoria. Ningún dataset se sirve como archivo estático.

```powershell
# Sustituir bangladesh por castellon para la segunda fuente, en una consola nueva.
$dataset = 'bangladesh'
$out = Join-Path $env:TEMP ("aulaco2-$dataset-" + [guid]::NewGuid() + '.csv')
python -B ml/src/export_replay.py $dataset $out --rows 48
if ($LASTEXITCODE) { throw 'Falló la preparación del extracto' }
$env:APP_MODE = 'local'
$env:DATA_SOURCE = 'replay'
$env:REPLAY_FILE = $out
npm start
```

El adaptador entrega una fila cada `SIM_INTERVAL_SECONDS` por paso de 5 min y conserva los huecos. Al terminar cesan las emisiones; el panel no reutiliza sus pronósticos. MQTT/HTTP representan telemetría no verificada, no datos físicos propios. La cadencia real con jitter puede dejar Ridge indisponible aunque la tendencia siga operativa.

**Preparación para Fase 7:** el flujo en paralelo, la paridad, el respaldo y los DTO están listos para validación de producto. Antes de cualquier activación operativa quedan la verificación de red/navegador y las pruebas físicas de cadencia, calibración, latencia y operación. No se inició la Fase 7.
