# Simulación avanzada: ambiente, sensor y transporte

Desde Dashboard → Simulación ambiental, seleccionar perfil, modo, transporte y semilla. Los cuatro perfiles clásicos conservan su comportamiento; el motor avanzado tiene un estado latente separado de la observación ruidosa. El API acepta los mismos campos en `POST /api/simulator/scenario`; `GET /api/simulator/status` devuelve configuración y los 12 eventos recientes. Iniciar un escenario nuevo reinicia su estado físico y ventana predictiva sin borrar historial.

| Perfiles | Régimen |
|---|---|
| `constante`, `acelerada`, `desacelerada`, `cambio_pendiente` | Generación constante o por escalones; la pendiente resultante depende también del intercambio exterior. |
| `estabilizacion` | Reducción de generación y aumento de renovación; aproximación a un equilibrio. |
| `ventilacion_repentina`, `ventilacion_gradual` | Aumento brusco o escalonado del recambio. |
| `generacion_intermitente` | Alternancia de generación y renovación con posibilidad de repetir cruces. |

Las opciones de transporte `nominal`, `faltantes`, `duplicados`, `retrasados` e `interrupcion` controlan pérdidas programadas, retransmisiones, demora de dos pasos y caída con recuperación. Se registra la referencia temporal simulada y la hora real de recepción. Los eventos de transporte no alteran la latente salvo que dejen sin renovar una orden en lazo cerrado. Semilla por escenario, parámetros y calendario determinan el ruido; reproducir lazo cerrado exige también las mismas decisiones y entregas. No se restauran modelado ni cola pendiente tras reiniciar el proceso.

## Modelo matemático

Con mezcla homogénea, `C` y `Cext` en ppm, `V` en m³, `G` en L/s de CO₂ y `ACH` en renovaciones por hora:

\[
\frac{dC}{dt} = s + \lambda(C_\mathrm{ext}-C),\qquad
s=\frac{60\,000\,G}{V}\;\mathrm{ppm/min},\quad
\lambda=\frac{\mathrm{ACH}}{60}\;\mathrm{min^{-1}}.
\]

El factor 60.000 resulta de `60 s/min × 1 m³/1000 L × 10⁶ ppm`. `G` es la tasa por persona multiplicada por la ocupación sintética y por el factor del tramo. Para \(\lambda=0\), \(C(t+\Delta)=C(t)+s\Delta\). Si \(\lambda>0\), \(C(t+\Delta)=C(t)+(1-e^{-\lambda\Delta})(C_\mathrm{ext}-C(t)+s/\lambda)\). Se usa `expm1` y se integra en cada frontera del perfil; no se aplica Euler ni se vuelve a inyectar ruido en la latente. `RoomScenario` aplica ruido gaussiano aditivo; temperatura y humedad de la demo avanzada son constantes sintéticas (22 °C y 46 %).

La generación base `0,0042 L/s·persona` aparece como referencia ilustrativa para una categoría de aula universitaria en [Persily y de Jonge, *Indoor Air*, DOI 10.1111/ina.12383](https://doi.org/10.1111/ina.12383), tabla de tasas por tipo de espacio; el artículo describe también los supuestos de balance de zona única. No es una estimación para el aula del proyecto. El volumen de 160 m³, exterior de 420 ppm, arranque de 450 ppm, 16 ocupantes sintéticos, 0,35 h⁻¹ base, aporte del ventilador de 2 h⁻¹, ruido y eventos son **supuestos ilustrativos**, no mediciones ni valores normativos. No se modelan gradientes, dinámica de abertura de ventanas, presencia medida, calibración ni retardo de sensor. No es un gemelo digital validado.

## Actuación

- **Abierto:** los actuadores pueden mostrar estado, pero no afectan el ambiente. Es el modo de ambas campañas comparativas.
- **Cerrado:** el último estado válido de ventilador modifica la renovación siguiente mediante `fan_ach`. La orden deja de aplicarse si transcurren más de dos pasos desde la última entrega utilizable. Las configuraciones, eventos, lecturas latentes/observadas y actuación aplicada quedan asociados a la ejecución. El cambio resultante es una intervención **simulada**, no eficacia de ventilación físicamente medida. El firmware local y el actuador remoto virtual siguen siendo independientes.
