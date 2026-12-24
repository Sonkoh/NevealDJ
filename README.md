# Neveal 3

Controlador de iluminación DMX y pantallas con visualizador 3D en tiempo real. Es una app de escritorio hecha con Tauri 2, TypeScript y Rust.

- **Construir:** armas el escenario (truss, tarimas, pantallas LED, público) y agregas equipos reales de cualquier marca, tomados de la Open Fixture Library (653 modelos). Además hay 16 genéricos Neveal.
- **Asistente de sala** (Construir → Asistente): dibujas la habitación, haces una lista de lo que tienes sin colocarlo y eliges entre propuestas de distribución según lo que buscas (fiesta, concierto, boda, charla o vídeo). Propone hasta 8 montajes distintos (dedos, en V, portal, tres planos, pasarela, torres en el público...) y, si quieres, un escenario más grande. También eliges si quieres luces en el piso fuera del escenario.
- **Programar:** controlas las luces con valores reales (colores, grados, Hz, gobos, prismas) en vez de canales 0–255. Puedes seleccionar por FID (`1 thru 10 + 15`), apuntar luces a un punto del escenario, usar 21 plantillas de efectos y abanicos, y guardar presets.
- **Calibrar puntería** (Programar → Posición): con las luces reales encendidas llevas cada cabeza móvil a unos puntos conocidos y el programa calcula dónde está y cómo está girada de verdad. No hace falta medir el montaje al milímetro.
- **Show:** cue lists con tracking, executors con fader y GO/ATRÁS/FLASH, una grilla de lanzamiento, TAP de tempo, gran master y blackout.
- **Autoshow:** el programa escucha la música en tiempo real (sonido del equipo, micrófono o línea, archivos) y hace el show solo. Tú mueves los controles manuales (tipo de show, momento, intensidad, oscuridad, sincronización, foco, repetibilidad, simetría, luz del salón, variación de color, inhumanidad…), él regula el resto y te sugiere cambios. Con el **marco del show** delimitas dónde ocurre, y los haces solo apuntan ahí dentro. Si activas los láseres, dibuja figuras con ellos en los momentos fuertes y mantiene apagados los que en el modelo apuntan al público. **Aprende las canciones** que escucha: cuando vuelve a sonar una, sabe dónde están el 1, las pausas y los drops, y se adelanta (guarda solo datos numéricos en este equipo, nunca audio). Cuando la música lo pide **toca frases**: golpes, respuestas de lado a lado, subidas lentas y silencios escritos sobre los acentos de la canción y repetidos cada dos compases. También deja a ratos solo unos pocos haces moviéndose, ilumina las palmas que suenan solas y reconoce los redobles que aceleran para anticipar el drop. Con las mismas luces, quietas y en un color, va cambiando cuáles se encienden (alternas, de punta a punta, del centro afuera, llenando, con un hueco que viaja…). Los PAR LED no se quedan de fondo: tocan a contratiempo, en las palmas, corriendo por la fila, respondiendo al final de la frase… y se callan. Con pocas luces (hasta unas 10) cada una actúa por su cuenta: se turnan, cambian de sitio mientras están apagadas y usan prisma y zoom en los momentos grandes. El fader **Escena** (abajo a la izquierda) decide lo movida que es la escena: se mueve solo con la música, para que una parte lenta no reciba escenas a tope, y si lo mueves tú se queda donde lo dejes hasta que pulses **A**. Con **Bloquear escena** la que está en marcha se queda, latiendo con la música, hasta que la sueltes. Si se detiene la música o el concierto, **Pausar luces** lo deja todo quieto con luz fija hasta que lo reanudes. **AUTO** mueve los controles manuales según la música (el que toques pasa a ser tuyo) y **Mantén: blanco** ilumina todo en blanco fijo para los aplausos. En `examples/Demo Festival.nveal` tienes el show de demostración para abrirlo. Lo que programes a mano siempre manda sobre él.
- **Media:** pantallas LED con videos, imágenes y generadores, capas y FX. Se envían a pantalla completa en otros monitores y sirven como fuente de pixel mapping.
- **Salida DMX** en un hilo dedicado de Rust, por Enttec DMX USB Pro (o compatibles), Enttec Open DMX / FTDI, Art-Net o sACN.
- **Rendimiento:** con 1000 cabezas móviles con haz volumétrico, humo y láseres se mantiene en 60 fps en una GPU media. El motor tarda ~1 ms por ciclo.

## Requisitos

- Node 24 o superior
- Rust 1.92 o superior (MSVC en Windows)
- WebView2 (ya viene en Windows 11)

## Uso

```bash
npm install
npm run tauri dev        # app de escritorio en modo desarrollo
npm run tauri build      # instalador / ejecutable de release
npm run dev              # solo la interfaz web, en el navegador (sin DMX real)
```

Para probar todo sin armar nada, usa **Archivo → Cargar show de demostración**.

### Controles del visor 3D

- **WASD:** moverse. **Q/E:** bajar/subir. **Shift:** más rápido. **Clic derecho (mantener):** mirar alrededor y volar hacia donde miras.
- **Botón medio o Alt + clic:** orbitar. **Rueda:** acercar o alejar.
- **V / G / R:** seleccionar, mover, rotar. **N:** activar/desactivar snap.
- **F1–F7:** cambiar de espacio de trabajo. **Ctrl+Z / Ctrl+S / Ctrl+D:** deshacer, guardar, duplicar.

## Desarrollo

```bash
npm run typecheck                                       # TypeScript
node --test "tests/engine/*.test.ts" "tests/viz/*.test.ts" "tests/planner/*.test.ts"   # tests del motor y la cinemática
cd src-tauri && cargo test                              # tests de salida DMX
npm run library -- --ofl <ruta-a-open-fixture-library>  # regenerar la librería de equipos
```

- **Red neuronal de Autoshow:** `node scripts/autoshow/dataset.ts 1000 80 <carpeta>/tr0.bin` crea canciones sintéticas etiquetadas (otra tanda como `va.bin` para validar) y `python scripts/autoshow/train.py <carpeta> 60 src/auto/earWeights.ts` la entrena (solo necesita numpy). El modelo que encuentra el 1 del compás mezcla canciones sintéticas (`node scripts/autoshow/bar-data.mjs 3000 3160 <trabajo>/barsyn.0.bin`) y reales (`node scripts/autoshow/bar-real.mjs <trabajo> 0 1`): `python scripts/autoshow/train_bar.py <trabajo> write`.
- **Detector de drops:** se entrena con música real, que se queda en tu equipo. `python scripts/autoshow/drops-ref.py <música> <trabajo>` busca los drops con la canción entera a la vista, `node scripts/autoshow/drops-dump.mjs <trabajo>` saca lo que oye el programa en directo y `python scripts/autoshow/drops-fit.py <trabajo> <ruta completa de src/auto/dropWeights.ts>` lo entrena. Para medir el motor completo: `node scripts/autoshow/drops-run.mjs <trabajo> prueba` y `python scripts/autoshow/drops-score.py <trabajo> prueba`. Necesita ffmpeg y numpy.
- **Género y predicción de drops:** con la misma carpeta de trabajo del detector de drops, y desde `scripts/autoshow`: `python listen-exact.py <trabajo>`, `node listen-dump.mjs <trabajo>`, `node listen-syn.mjs <trabajo> 0 1 84`, `node listen-rows.mjs <trabajo>` y `python listen-fit.py <trabajo> ../../src/auto/foresightWeights.ts 2 2000`. Las canciones con `"exam": true` en `inv.json` no se usan para entrenar: `node listen-run.mjs <trabajo> prueba 0 1 exam` y `python listen-score.py <trabajo> prueba exam` examinan el motor con ellas.
- **Demo del visualizador:** corre `npx vite` y abre `/viz-demo.html?n=1000&quality=high`.
- **Arquitectura y contratos entre módulos:** ver [DESIGN.md](DESIGN.md).

## Neveal Debug

`debug.bat` abre un programa aparte con Claude dentro. Pulsa **Abrir Neveal** (en modo desarrollo; la primera vez tarda unos minutos en compilar) y cuéntale lo que ves en el show.

- **Ve y oye el show:** con cada mensaje recibe los 10 segundos anteriores al momento en que empezaste a escribir: fotogramas del visor 3D y el sonido como espectrograma y medidas. Claude no admite audio, así que no reconoce melodías ni letras. También puede mirar por su cuenta, esperar a un drop y consultar cada luz. El visor 3D tiene que estar a la vista.
- **Cambia el código:** mientras edita, el show sigue con el código anterior. Al terminar se comprueba y Neveal usa el código nuevo sin reiniciarse: si el cambio es de Autoshow, solo se cambia el motor, que ya ha escuchado los últimos 40 segundos y sigue con el mismo compás; las luces se apagan alrededor de un segundo. Un cambio en la interfaz o en el visor recarga la ventana con el mismo show (un archivo de música hay que volver a elegirlo). Con **Aplicar solo** desactivado decides tú cuándo.
- **Bucle de mejora:** escribe el foco y pulsa **Empezar bucle**. En cada vuelta Claude observa, puntúa seis aspectos con pruebas, plantea una causa, cambia lo mínimo y verifica. El programa mide antes y después en seis escenarios, pasa las pruebas, deshace lo que no mejora y lo apunta en `LOOP.md`. Para tras dos vueltas sin mejora, cuando todo está en 2, al llegar al máximo de vueltas o cuando pulsas **Detener bucle**. Puedes escribirle mientras tanto. Una vuelta tarda unos 10 a 15 minutos y consume bastante de tu plan.
- **Escenarios de prueba:** cada cierto número de vueltas el asistente de construcción monta otro, de 6 a más de 150 luces. No envían DMX (las luces reales se quedan sin señal mientras dura) y tu escenario vuelve al terminar.
- **Deshacer** quita cada cambio; **Guardar y subir** lo guarda en Git y lo sube.
- **Límites:** solo escribe en este proyecto, sin terminal ni Git, y no puede modificar el propio programa de debug.
- **Cuenta:** usa la sesión de Claude Code de este equipo y consume de tu plan. Los mensajes, las imágenes del visor, las medidas del sonido y el código que lee se envían a Claude.

El ejecutable que crea `abrir.bat` no contiene nada de esto.

## Licencias

La librería de equipos viene de la [Open Fixture Library](https://github.com/OpenLightingProject/open-fixture-library) (MIT); ver `public/library/LICENSE-OFL.txt`.
