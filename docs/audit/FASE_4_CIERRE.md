# AulaCO₂ — cierre de la Fase 4: datos observados de terceros

## 1. Resumen y dictamen

Sobre `milestone/phase-3` (`53d04d3289b56a6d3c99e258f3166dc7a5a01627`) se obtuvieron dos fuentes CC BY 4.0: **Bangladesh v1**, principal con evaluación cronológica, y **Castellón**, reservado para evaluación externa. En conjunto: **125.718 filas crudas**, **125.136 observaciones normalizadas**, **125.116 referencias de rejilla**, **13 aulas en tres emplazamientos**. Los horizontes **5, 10, 15 y 20 min** tienen objetivos observados y auditados. El cierre prepara el entrenamiento futuro y la comparación en los dominios muestreados. No hubo entrenamiento, selección de hiperparámetros, validación física propia ni evaluación sobre aulas peruanas.

## 2. Búsqueda, matriz y selección

Búsqueda dirigida realizada el 6 de diciembre de 2026. Se priorizaron Perú y Latinoamérica con consultas en castellano, portugués e inglés por combinaciones de `CO2`, `concentración`, `aula`, `calidad del aire`, `série temporal`, `classroom`, `indoor air quality`, `time series`, `ppm`, `dataset` y `CSV`. Se filtraron resultados de emisiones, medición exterior, estimaciones eCO₂ y tablas sin series descargables. Se contrastaron fichas de Zenodo, Mendeley, DataCite, repositorios académicos (UTP/LACCEI, IUB, Universidad de Lima, Universidad Distrital), Figshare/NLM, UCI, *Data in Brief* y *Scientific Data*. Es una búsqueda reproducible por fuentes y criterios, no una revisión bibliográfica exhaustiva.

La [matriz comparativa CSV](../../ml/configs/candidates.csv) separa campos declarados y verificados. `NI` = no inspeccionado a nivel de archivo completo; no significa cero. El cribado revisó metadatos, licencia/acceso y catálogo de archivos de los cinco DOI iniciales; solo se descargaron las fuentes que entraron al protocolo.

| Candidato | Evidencia consultada y decisión |
|---|---|
| [Bangladesh](https://doi.org/10.17632/dhgv95vfgf.1) | Zihan, Islam, Mahir, Sadman, Zahid y Hasan, Mendeley Data, 2025. [Inventario oficial](https://data.mendeley.com/public-api/datasets/dhgv95vfgf/files?folder_id=root&version=1) y [registro DataCite](https://api.datacite.org/dois/10.17632/dhgv95vfgf.1). Aula universitaria y nodo NDIR MH-Z19B, 5 min, hora local declarada y episodios suficientes para programar una primera evaluación. El [documento institucional enlazado por Mendeley](https://ar.iub.edu.bd/handle/11348/992) no se pudo recuperar; la instrumentación se atribuye a la ficha de los autores. **Principal**. |
| [Castellón](https://zenodo.org/api/records/5062837) | Dataset de Sergio Trilles, 2021. S. Trilles, P. Juan, S. Chaudhuri y A. B. Vicente Fortea, [*Data in Brief*, 39, 107489](https://pmc.ncbi.nlm.nih.gov/articles/PMC8520590/). CO₂ SCD30, dos escuelas, cambio de nivel educativo, sensor y país respecto del principal. Se fijó el DOI de versión pedido: el artículo también menciona otro DOI en su tabla. **Externo**, íntegro como partición separada. |
| [Limassol](https://zenodo.org/api/records/18385830) | Kakoulli, Michaelides y Kyriacou, 2026. CC BY 4.0; tres salas, un curso, frecuencias declaradas 2/5 min, tres CSV de medidas y uno de características, 26,0 MB. El catálogo no fija zona horaria; la [publicación de escuelas chipriotas de 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC9057936/) corresponde a otra campaña. **Reserva externa**: prometedor si se comprueban el reloj, la cadencia efectiva y la cobertura; sin inspección fila a fila. |
| [COLLECTiEF](https://zenodo.org/api/records/16810954) | Campodonico Avendano et al., 2025; [proyecto asociado](https://cordis.europa.eu/projects/101033683). Declara 82 zonas en 14 edificios mixtos, 1 min y 2,81 GB comprimidos. API sin archivos públicos; NDA, no redistribución, acceso limitado. **Excluido**; no se solicitó acceso. |
| [Urbino](https://zenodo.org/api/records/17487080) | Università di Urbino, Lattanzi, Calisti y Capellacci, 2025; [notebooks enlazados](https://github.com/IoTUniurb/classroom_dataset_scripts). CC BY 4.0; tres CSV separados; 10 min nominales. Un [artículo instrumental del mismo grupo](https://thesai.org/Downloads/Volume15No11/Paper_6-A_Low_Cost_IoT_Sensor_for_Indoor_Monitoring.pdf) documenta un despliegue educativo; no se certificó identidad con esta campaña. **Excluido de la cohorte de cuatro horizontes**: 10/20 min son potenciales, 5/15 no se obtienen directamente de una rejilla regular de 10 min. |
| [Arequipa, Perú](https://doi.org/10.18687/LACCEI2025.1.1.721) | Gonzales Medina et al., 2025, cinco aulas de secundaria. Tablas de medición en el artículo; no se verificó un corpus completo descargable ni su licencia. La licencia CC BY-NC-SA 4.0 del artículo no acredita acceso ni licencia de los originales. Prioridad si se libera una serie adecuada. |
| Otras pistas | [Universidad de Lima](https://repositorio.ulima.edu.pe/bitstream/20.500.12724/20543/1/T018_70928707_T.pdf), [estudio de escuelas de Buenos Aires](http://jorgealiaga.com.ar/wp-content/uploads/2021/09/Mediciones-de-CO2-en-las-escuelas-de-la-PBA-6-9.pdf) y [laboratorios de Universidad Distrital](https://repository.udistrital.edu.co/bitstreams/ca0af1e6-be89-4f7a-b4d4-92dcc2a1a86a/download): no se verificaron series abiertas completas aptas. [UPC/Zenodo](https://doi.org/10.5281/zenodo.14621677): valioso por ocupación y configuración de ventilación; ficha insuficiente para comprobar continuidad de un reloj absoluto. [UCI](https://archive.ics.uci.edu/dataset/357/occupancy+detection): oficina. [Figshare/NLM](https://datasetcatalog.nlm.nih.gov/dataset?q=0001250579): laboratorio, MQ135 y cadencia de ficha inconsistente. [Scientific Data, aulas belgas](https://doi.org/10.1038/s41597-026-06545-4): investigación prometedora pero la ficha usa encuestas fusionadas con datos IEQ; no se verificó una serie continua independiente. |

La selección se basó en procedencia, instrumento, continuidad utilizable, licencia y disponibilidad de los cuatro horizontes. También permite una prueba externa con cambio de dominio. La búsqueda regional no produjo un dataset que cumpliera todos los requisitos **en esta revisión**.

## 3. Originales, licencia y conservación

Cuatro archivos oficiales preservados en `data/evaluation/external/<id>/raw/`, **12.038.202 bytes**. La descarga valida tamaño y huella publicados antes de escribir el nombre original de forma exclusiva. No se empaquetan originales ni tablas masivas en Git; los recibos incluyen URL, DOI, versión, fecha UTC, licencia, referencia, SHA-256 y checksum del editor. Se distribuye evidencia reducida con atribución bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), indicando que son transformaciones de AulaCO₂.

| Archivo original | Bytes | SHA-256 local |
|---|---:|---|
| `device2_air_quality_2024-09-25_to_2025-04-07.csv` | 3.475.079 | `1f5490e1236ca13850cb4be2d0f3eaba8fb89d5dbc5e54cd1706c320bbb72f09` |
| `MendeleyData_data_dictionary.csv` | 618 | `c897b4d4a5f36fb8638273380fb35d8ac89a37eec9d64a56fae00079b5187c68` |
| `CEIP_LAlbea_ValldAbav2.csv` | 3.824.935 | `147f898b1e80ab2c07b6dc806e7470ca4fbd0fd7691359937ce6a15d74ce8186` |
| `CEIP_SantMiquel_Vilafames.csv` | 4.737.570 | `6670fcf85d3de8c098b033a3aedcb1af248415c4b2aafca4e1736bcbbcb5fc58` |

Descarga: **2026-12-06 UTC**. Mendeley declara los SHA-256 de la tabla; Zenodo declara los MD5 `ab271a9b62c704b42478ad8c925f250b` y `57c0602051696393521f1b335a8d05dd`, respectivamente. Inventarios con URL y hora exactas: [Bangladesh](../../data/evaluation/evidence/external-v1/bangladesh/metadata/) · [Castellón](../../data/evaluation/evidence/external-v1/castellon/metadata/).

## 4. Auditoría y análisis exploratorio

| Comprobación en archivos | Bangladesh | Castellón |
|---|---:|---:|
| Crudas → normalizadas → rejilla | 52.259 → 52.259 → 52.259 | 73.459 → 72.877 → 72.857 |
| Aulas / emplazamientos | 1 / 1 | 12 / 2 (seis etiquetas de nodo reutilizadas; 12 claves distintas por escuela) |
| Cobertura del calendario de cada serie | 93,51 % (3.626 intervalos vacíos) | 86,66 % (11.211 intervalos vacíos) |
| Fecha inicial / final UTC | 25 sep 2024 / 7 abr 2025 | 3 may 2021 / 23 jun 2021 |
| Moda y proporción de intervalos nativos 300 ± 30 s | 300 s; 99,23 % | 300 s; 94,65 % |
| Intervalos >6 min / hueco mayor | 404 / 43 h 10 min | 3.872 / ≈96 h 10 min |
| Timestamps inválidos / retrocesos por serie en el orden del archivo | 0 / 0 | 0 / 17.372 |
| Filas en claves duplicadas / excedentes eliminados / conflictos | 0 / 0 / 0 | 1.109 / 582 / 0 |
| CO₂ / temperatura / HR inválidos o faltantes | 0 / 0 / 0 | 0 / 1 / 0 |
| Segmentos de rejilla / tramos nativos ≥60 min | 407 / 85 | 3.901 / 1.473 |
| CO₂ mín / mediana / p95 / máx, ppm | 247 / 468 / 1.970 / 4.347 | 301 / 434 / 643 / 1.989 |
| Lecturas ±50 ppm de 800 / de 1.000 | 1.580 / 1.067 | 720 / 242 |
| Transiciones observadas al alza en 800 / 950 / 1.000 ppm | 227 / 256 / 273 | 220 / 104 / 77 |
| Lecturas ≥1.000 ppm | 10.139 (19,40 %) | 581 (0,80 %) |
| Excursiones observadas ≥1.000 / censura inicial / sin rearme observado | 338 / 98 / 102 | 98 / 29 / 30 |
| Saltos absolutos ≥200 ppm / giros de pendiente ≥5 ppm/min | 775 / 11.816 | 129 / 5.968 |
| Pasos de subida ≥2 / descenso ≤−2 ppm/min | 11.939 / 11.109 | 4.618 / 5.214 |
| Pasos con pendiente absoluta <2 ppm/min | 28.804 | 59.161 |
| Tramos de ≥30 valores de CO₂ iguales / mayor tramo igual | 1 / 40 | 0 / 6 |
| Mediana temperatura / HR | 27,36 °C / 59,78 % | 28,00 °C / 43,69 % |

Los conteos del catálogo de Castellón suman 73.461, mientras que sus dos CSV contienen **73.459** (38.890 y 34.569). Ambos contienen fechas de 2021, pese a la inconsistencia de años del artículo y del depósito. Se usa el tiempo verificable del archivo y se conserva la discrepancia como limitación de procedencia. `published_at` tiene sufijo `Z`; no se relocaliza a España. El CSV de Vilafamés encapsula cada fila en un único campo CSV; se aplica un segundo parseo con preservación del número de línea. Los nombres de aulas de Castellón son identificadores derivados de escuela más etiqueta, no el serial físico. Bangladesh declara `Asia/Dhaka`; se convierte a UTC sin DST. Un timestamp ambiguo/inexistente se rechazaría en cualquier fuente con reloj local sin resolución documentada.

Los CSV y SVG de [Bangladesh](../../data/evaluation/evidence/external-v1/bangladesh/quality/) y [Castellón](../../data/evaluation/evidence/external-v1/castellon/quality/) incluyen cuantiles y cobertura por aula/dispositivo, autocorrelación, histograma y series de ejemplo. En Castellón, la mediana por aula oscila entre **417 y 450 ppm**; la correlación con rezago de 5 min va de **0,922 a 0,992** y con 60 min de **0,442 a 0,708**. Bangladesh: **0,995** y **0,816**. Los Pearson de CO₂ con temperatura/HR son **−0,331/−0,013** y **0,030/0,090**. No se atribuyen causas a los patrones, ni se infiere ocupación o ventilación de estas señales. Los saltos, límites instrumentales y rachas constantes se diagnostican; no justifican por sí solos excluir lecturas. Se conservó incluso el valor de 247 ppm de Bangladesh; ninguna lectura llegó al límite nominal configurado. La auditoría de columnas auxiliares y su cobertura se conserva en `measured_schema` de los manifiestos; PM, presión y batería no entran al predictor común.

La [comparación con Fase 3](../../data/evaluation/evidence/external-v1/comparison/summary.csv), con [figura](../../data/evaluation/evidence/external-v1/comparison/distributions.svg) y sus datos fuente, usa ambas campañas simuladas como poblaciones separadas: mediana **1.426 ppm / 614 ppm** y proporción ≥1000 **80,79 % / 0 %**, frente a **468 ppm / 434 ppm** y **19,40 % / 0,80 %** en las reales. Las simulaciones se diseñaron para condiciones de interés; estas composiciones no estiman prevalencias en escuelas. Los histogramas contienen también las colas; la gráfica se limita a valores inferiores a 5.000 ppm. El ejemplo temporal es el primer tramo elegible definido por el protocolo, sin elegir a partir del resultado de un método.

## 5. Esquema, información disponible y objetivos

El [protocolo v1](../../ml/configs/PROTOCOL.md) desarrolla las reglas. Se conservan `dataset_id`, `building_id`, `classroom_id`, `device_id`, `timestamp` UTC, `co2_ppm`, `temperature_c`, `humidity_pct`, `source_type`, `quality_flags`, `segment_id`, `source_file`, `source_row` y `timestamp_original`. `source_type=third_party_observed`; `building_id`, zona, marcas de rejilla/partición, segmentos y características son derivados; concentraciones y auxiliares proceden de observaciones. **No se imputó**. El manifiesto da esquema fuente, tipos efectivos, faltantes, y mínimos, medianas y máximos de columnas numéricas. El único auxiliar inválido se deja vacío conservando CO₂. Las copias de una clave con valores contradictorios serían descartadas en conjunto; la auditoría no halló ninguna. El mecanismo de selección por intervalo reduce otras 20 observaciones de Castellón en la rejilla, pero todas siguen en `observed.csv.gz`.

Cada `reference_at` en la rejilla UTC representa la **última muestra disponible** en `(t−5,t]`; Bangladesh cierra en el minuto nominal y Castellón 30 s después del múltiplo. No se usan promedios centrados, datos siguientes, relleno ni interpolación. Si falta un intervalo o la separación nativa supera 6 min, se reinicia el tramo. El contrato de [predictores](../arquitectura/PREDICTORES.md) admite esta ventana cronológica y los cuatro horizontes; se trata de una vista de evaluación de 5 min, sin cambios al producto ni equivalencia demostrada de latencia.

El conjunto principal de predictores contiene CO₂ actual, rezagos hasta 15/30/60 min según candidato, diferencia de 5 min, media, desviación estándar poblacional, mínimo, máximo, pendiente OLS y cambio de pendiente entre mitades de la ventana. El manifiesto ofrece listas de columnas explícitas para cada tamaño. Temperatura y HR actuales forman una extensión; las máscaras de cobertura exigen ambos auxiliares en toda la ventana. Antigüedad, hora y día local son contexto opcional; uso de reloj/identidades como entradas queda fuera del conjunto principal. `valid_*` y `aux_complete_*` sirven de indicadores de calidad. Ni la disponibilidad futura ni el tipo de partición ni los identificadores son características.

Los cuatro `co2_target_*min` se almacenan **separados** de las entradas, con timestamp real, archivo, fila e indicador de disponibilidad. Tolerancia máxima: 90 s **antes** del extremo; error observado de **0 s** en Bangladesh; medianas **24,186–24,220 s** y máximo **26,731 s** en Castellón. Esta tolerancia describe tiempo de publicación, no tiempo real de adquisición anterior, que no se pudo reconstruir. Las etiquetas `event_*`, `first_crossing_*`, `episode_id_*` y `crosses_1000_*` se calculan por observaciones, sin interpolar el instante del cruce. Una anticipación positiva exige un cruce futuro observado; una negativa exige tramo disponible según la tolerancia; los casos a la derecha de un hueco se censuran si no se conoció el cruce; una referencia ya ≥1.000 se clasifica como reactiva. Un episodio se rearma ≤950 ppm. Así pueden evaluarse cruces breves observados en la serie nativa aunque no aparezcan en la fila de regresión.

## 6. Particiones, ventanas y episodios

Bangladesh usa cortes fijos de tiempo transcurrido antes de crear ventanas, a medianoche UTC de **2025-02-08** y **2025-03-09**: 36.085/8.331/7.843 referencias antes de filtrar ventanas (≈69,1/15,9/15,0 % de las filas de rejilla). Cada partición se segmenta de forma independiente: en la cohorte común se purgan hasta **60 min** de historia al comienzo y hasta **20 min** de futuro al final. Se excluyen además las ventanas cortadas por pérdidas. Castellón se conserva por aula/dispositivo y solo en `external`. No hay estadísticas globales para transformar entradas, escalado, imputación ni ajustes usando prueba. La frontera temporal no se movió a partir de los conteos de episodios.

**Ventanas comunes / episodios positivos distintos evaluables** por horizonte. Ventana común de regresión = 60 min completos y objetivo observado. Para eventos se usa el mismo requisito de historia y su máscara de resultado observable; los dos denominadores pueden diferir.

| Partición (registros de rejilla / aulas) | 5 min | 10 min | 15 min | 20 min |
|---|---:|---:|---:|---:|
| Bangladesh entrenamiento (36.085 / 1) | 34.597 / 162 | 34.537 / 162 | 34.479 / 162 | 34.421 / 162 |
| Bangladesh validación (8.331 / 1) | 8.207 / 26 | 8.198 / 26 | 8.189 / 26 | 8.180 / 28 |
| Bangladesh prueba (7.843 / 1) | 7.627 / 40 | 7.613 / 40 | 7.599 / 40 | 7.585 / 40 |
| Castellón externo (72.857 / 12) | 41.150 / 41 | 39.725 / 41 | 38.369 / 41 | 37.117 / 41 |

Las 13 aulas tienen ejemplos de regresión en todos los horizontes. Intersección de cuatro horizontes: **34.421 / 8.180 / 7.585 / 37.117**. Ejemplo a 20 min en prueba Bangladesh: 161 referencias positivas, 6.048 negativas, 14 censuradas, 1.419 reactivas y 201 sin historia de 60 min; en Castellón: 151 / 36.688 / 5.503 / 352 / 30.163. Varias referencias pueden apuntar al mismo episodio; no son éxitos independientes. Las oportunidades válidas de 15/30/60 min, cobertura auxiliar, y recuentos por categoría y horizonte figuran en los [resúmenes de Bangladesh](../../data/evaluation/evidence/external-v1/bangladesh/splits/summary.csv) y [Castellón](../../data/evaluation/evidence/external-v1/castellon/splits/summary.csv).

`evaluation_index.csv.gz` fija las claves y las máscaras comunes por horizonte y multihorizonte para persistencia, tendencia, Ridge, Random Forest o XGBoost. Conserva además la elegibilidad de cada ventana y de auxiliares. `targets.csv.gz` conserva eventos censurados y reactivos; `episodes.csv` permite agregar por episodio. La cobertura particular por **método** queda para cuando exista una salida de ese método: medirla y conservarla junto al resultado de la cohorte común.

## 7. Pruebas y reproducción

**13 pruebas Python aprobadas, 0 fallidas, 0 omitidas**. Cubren unidades (sin conversión de masa a ppm no justificada), zona, DST, codificación CSV, duplicados, extremos conservados, segmentación, selección causal, invariancia de entradas ante cambios futuros, ventanas, objetivos reales, cruces/censura, purga, integridad/recibos, gzip determinista y horizontes de Aire CO₂. En los archivos reales, `verify_runs.py` revalida las salidas contra sus manifiestos, identidad/tiempo por fila fuente, continuidad, partición, objetivos, denominadores y separación externa. Se reconciliaron adicionalmente las **125.136** filas normalizadas con el dispositivo, timestamp y CO₂ de su CSV original. También pasaron las 49 comprobaciones offline de la línea base; se verificó que ni la evidencia previa ni el DOCX cambiaron.

Dos corridas por dataset produjeron **15 salidas idénticas** y manifiestos idénticos byte a byte. SHA-256 de los manifiestos:

| Campaña | SHA-256 |
|---|---|
| Bangladesh | `83bfdf17c383e91d92ca6589c1107bf1695d0f53a786ccc9dc0cab331821bc4a` |
| Castellón | `463cf63d4eea910aafd4f117ccddeb5926704a72a1b29b61999cdddbf39db551` |

La comparación real/simulada produjo de nuevo **4 archivos idénticos**, incluido el manifiesto. La única fecha volátil, la de descarga, figura en recibos separados del procesamiento. La [evidencia compacta](../../data/evaluation/evidence/external-v1/) incluye 26 archivos y su [índice SHA-256](../../data/evaluation/evidence/external-v1/checksums.sha256), de huella `e44969ebfbe9ae9b4e1a0c9a64604d27611d08cd85cdc635e47fc9e159b81c1b`. CSV y figuras de muestra citan el depósito original; el resto de evidencia se regenera con los originales oficiales.

Ejecutado en Windows x64 con **Python 3.12.10**, pandas **3.0.3** y NumPy **2.1.3**; `tzdata` fija las reglas IANA en Windows. En un entorno virtual nuevo se instalaron las versiones fijadas, `pip check` no encontró conflictos y se repitieron las 13 pruebas y la verificación de corridas. Sin bibliotecas de entrenamiento ni dependencias en Node. Desde la raíz, en PowerShell, para configurar un entorno separado y producir dos ejecuciones en rutas nuevas:

```powershell
py -3.12 -m venv .venv
$py = '.\.venv\Scripts\python.exe'
& $py -m pip install -r ml/requirements.txt
if ($LASTEXITCODE) { throw 'No se pudo instalar el entorno de preparación' }
& $py -B ml/src/acquire.py
if ($LASTEXITCODE) { throw 'No se pudieron verificar los originales' }
& $py -B -m unittest discover -s ml/tests -v
if ($LASTEXITCODE) { throw 'Fallaron las pruebas de preparación' }
$root = 'data/evaluation/external'
foreach ($dataset in ('bangladesh','castellon')) {
    foreach ($suffix in ('a','b')) {
        & $py -B ml/src/prepare.py $dataset "$root/$dataset/repro-$suffix"
        if ($LASTEXITCODE) { throw "Falló el procesamiento de $dataset" }
    }
    & $py -B ml/src/verify_runs.py "$root/$dataset/repro-a" "$root/$dataset/repro-b"
    if ($LASTEXITCODE) { throw "Falló la verificación de $dataset" }
}
foreach ($suffix in ('a','b')) {
    & $py -B ml/src/compare_simulation.py "$root/comparison-repro-$suffix" `
      "$root/bangladesh/repro-$suffix" "$root/castellon/repro-$suffix"
    if ($LASTEXITCODE) { throw 'Falló la comparación' }
}
Get-FileHash "$root/comparison-repro-a/manifest.json","$root/comparison-repro-b/manifest.json"
```

Archivos de código en `ml/src/`: adquisición, preparación, calidad/gráficos, verificación y comparación con simulaciones. `ml/configs/` guarda los DOI/URLs fijados, matriz y protocolo; `ml/tests/` las pruebas. Las salidas completas están en `data/evaluation/external/{bangladesh,castellon}/phase4-a/`, con repeticiones `phase4-b/`, y `comparison-a/` / `comparison-b/`. Cada corrida separa `processed/`, `quality/` y `splits/` y nunca reemplaza una ruta existente.

## 8. Límites y propuesta para Fase 5

El principal representa una sola aula universitaria y el externo dos escuelas de una provincia en un periodo de medidas sanitarias. Los dos dominios tienen distintas prevalencias, sensores y relojes; no estiman el desempeño en Perú. El cruce real puede haber ocurrido entre mediciones o durante un hueco. Los timestamps del dataset principal no distinguen recepción de medición. Los extremos y el sesgo instrumental requieren sensibilidad posterior, no conclusiones causales. La validación en red, navegador, ESP32 y hardware de Fase 3 permanece fuera de este alcance.

Propuesta de trabajo, **sin iniciar Fase 5**:

1. Congelar el índice común, las particiones, la regla de alerta, los estimandos y las métricas por horizonte antes de ajustar. Medir MAE/RMSE de concentración, anticipación por episodio, falsas alarmas, cobertura y abstención por separado. Conservar error temporal real del objetivo y alertas reactivas aparte.
2. Establecer persistencia y tendencia lineal convencional sobre exactamente las mismas referencias. Comparar primero Ridge y después árboles/boosting si aportan valor. Ajustar transformadores, selección entre 15/30/60 min y parámetros solo con entrenamiento y validación temporal por bloques. La variante CO₂/T/HR se informa como sensibilidad sin cambiar la cohorte común.
3. Evaluar una vez en prueba cronológica y en Castellón, sin reajustar con el conjunto externo. Reportar por aula/escuela y agregado con denominadores, comparaciones pareadas e incertidumbre por bloques/días o episodios. No tratar ventanas solapadas como ocurrencias independientes. Ante el número de episodios, no garantizar potencia ni extrapolar mejoras.
4. Antes de cualquier integración operativa, verificar latencia/recursos del contrato de predictor, política de respaldo y comportamiento con reloj de recepción. Para evidencia peruana, buscar liberación documentada de series regionales o adquirir datos locales calibrados bajo protocolo propio.

**Criterio de preparación:** datos, objetivos, índices y controles listos para la siguiente evaluación computacional. La validez externa se podrá medir entre estas dos fuentes; sigue pendiente cualquier conclusión sobre escuelas peruanas o rendimiento físico de AulaCO₂.
