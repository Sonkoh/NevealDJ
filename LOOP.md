# Bucle de mejora de Autoshow

Lo escribe Neveal Debug: qué se probó en cada vuelta, con qué pruebas y qué se decidió.

## 24/12/2026, 15:33:10 · los drops se sienten débiles

### Vuelta 1 · se queda
- Escenario: el del usuario
- Teoría: El detector de huecos del ritmo confunde una melodía fuerte que tapa el bombo con un silencio y apaga toda la sala hasta un compás en pleno drop. Si es cierto, exigir que la música entera pierda fuerza quita ese apagón. (src/auto/director.ts)
- Cambio: En un drop, la sala ya no se queda a oscuras cuando entra una melodía fuerte que tapa el bombo; solo se apaga si la música entera baja.
- Evidencia: Pista 6, drop en 82,2 s. ANTES: en 3 de 3 pasadas la sala se apaga al entrar la melodía (~87,5 s): dos apagones vistos enteros, de unos 1,8 s, y en la tercera estado a los 88,20 s = blackout true, clapping false, audio a -5 dB. DESPUÉS, versión final: en las 2 pasadas en que Neveal reconoció el drop no hay apagón en ese punto; estado a los 88,19 s = blackout false, lit 0,94. En otra pasada llamó «ritmo» a ese tramo y el apagón falso siguió (~1,5 s): ese caso NO está arreglado. En una pasada más lo llamó «ritmo» y no hubo apagón. Una de las 2 buenas iba con la canción ya reconocida por la memoria, y la paleta y las escenas cambian entre pasadas, así que el brillo no es comparable. medir: todas las medidas idénticas; sus pistas no contienen este caso, no prueba la mejora, solo que no estropea nada ahí. Contraste 2: brillo 13,6 a 30,2 % al entrar el drop. Calma/break 60-67 s y subida 67-82 s vistas, brillo 11-17 %. Pruebas autoshow, claps, riff, memory y drops: bien. Probada y retirada la versión sin límite de sección: energía de medir 0,29 a 0,23 (dnb 0,60 a 0,32).
- Antes: Sincronía 1, Energía 0, Contraste 2, Variedad 1, Claridad 1, Escala 1
- Después: Sincronía 1, Energía 1, Contraste 2, Variedad 1, Claridad 1, Escala 1
- Medidas: iguales
- Decisión: mantener
- Para la próxima: El drop de la pista 6 se reconoce mal: suena en 82,2 s, pero en varias pasadas Neveal lo marca unos 3 s tarde, o lo marca y vuelve a «subida» o «ritmo», y el golpe se pierde. Mirar en director.ts la vuelta de drop a build (enter / hear / foresee) cuando los graves entran tapados por la melodía. No quitar sin más el límite de sección del arreglo de esta vuelta: empeora la energía en dnb.

**Bucle detenido por ti. Lo que estaba a medias se ha deshecho.**

## 24/12/2026, 15:56:30 · Evalua todo

**Bucle detenido por ti. Lo que estaba a medias se ha deshecho.**

## 24/12/2026, 15:59:06 · Al evaluar un show de luces, lo fundamental es analizar la sincronización precisa entre los cambios de intensidad, color y movimiento de los haces frente al ritmo o la narrativa del evento, asegurando que la iluminación potencie la emoción en lugar de distraer. También resulta clave la coherencia cromática y el contraste (evitar saturar el escenario con demasiados colores sin propósito y aprovechar la oscuridad para crear impacto), junto con la limpieza técnica de la programación: transiciones fluidas, ausencia de fallos o cues fuera de tiempo, y una correcta definición de los haces y gobos en el espacio sin perder visibilidad de los artistas o elementos centrales. Finalmente, conviene observar el diseño espacial y la cobertura —cómo interactúan las luminarias con la arquitectura o el público— y verificar que los niveles de brillo y efectos estroboscópicos estén equilibrados para resultar impactantes sin fatigar la vista ni comprometer la seguridad.

**Bucle detenido por ti. Lo que estaba a medias se ha deshecho.**

## 24/12/2026, 16:01:23 · Analiza el show por un tiempo, haz anotaciones, evalua y ahi recien haz los cambios.
Al evaluar un show de luces, lo fundamental es analizar la sincronización precisa entre los cambios de intensidad, color y movimiento de los haces frente al ritmo o la narrativa del evento, asegurando que la iluminación potencie la emoción en lugar de distraer. También resulta clave la coherencia cromática y el contraste (evitar saturar el escenario con demasiados colores sin propósito y aprovechar la oscuridad para crear impacto), junto con la limpieza técnica de la programación: transiciones fluidas, ausencia de fallos o cues fuera de tiempo, y una correcta definición de los haces y gobos en el espacio sin perder visibilidad de los artistas o elementos centrales. Finalmente, conviene observar el diseño espacial y la cobertura —cómo interactúan las luminarias con la arquitectura o el público— y verificar que los niveles de brillo y efectos estroboscópicos estén equilibrados para resultar impactantes sin fatigar la vista ni comprometer la seguridad.
Vamos a mejorar el Autoshow en bucle. Foco: [ej: los drops se sienten débiles]
Haz UNA vuelta por turno. Cuando te diga "sigue", haces la próxima.

1. OBSERVA. Lee LOOP.md (créalo en la raíz si no existe). Con "esperar" y
   "mirar", junta al menos 3 momentos: calma, subida y drop. Usa "estado"
   para los datos exactos.

2. EVALÚA de 0 a 2, con evidencia (segundo y dato). Sin evidencia: "no sé".
   - Sincronía: ¿los cambios caen con los golpes?
   - Energía: ¿la luz sube y baja con la música?
   - Contraste: ¿el drop se distingue de lo anterior?
   - Variedad: ¿cambia sin volverse caos?
   - Claridad: ¿se entiende una idea a la vez?
   - Escala: ¿aprovecha las luces que hay, sean 6 o 300?

3. TEORÍA. Toma el peor punto ligado al foco. Di una sola causa, en qué
   archivo está y qué debería verse distinto si tienes razón.

4. CAMBIA lo mínimo en src/auto. Nada hecho a medida de esta canción
   ni de este montaje.

5. VERIFICA. "comprobar" con las pruebas de esa parte y también "small" y
   "autoshow". Luego "aplicar" y mira los mismos momentos.

6. DECIDE. Si no mejoró claramente o empeoró otro punto, deshaz tu cambio.
   Anota en LOOP.md: teoría, notas antes/después, decisión.

No edites pruebas ni relajes límites de láser o destellos.
Para tras 2 vueltas seguidas sin mejora o si todo está en 2.

### Vuelta 1 · deshecha
- Escenario: el del usuario
- Teoría: El golpe del drop existe una sola vez, en Director.enter, y se gasta con el bombo suelto o redoble que anuncia el bajo; cuando los graves caen de verdad ya no queda golpe. Repetirlo una vez al volver los graves tras casi un pulso de hueco debería poner la explosión en la caída real. Ni confirmada ni desmentida en vivo. (src/auto/director.ts)
- Cambio: Si el drop se anunciaba con un bombo suelto y un hueco, el golpe de luz se repetía una vez cuando entraban los graves.
- Evidencia: Sonaba la música del usuario: no se pudo repetir el mismo segundo antes y después. ANTES. Drop 16:03:09: golpe (12 %) con un redoble de bombo, los graves llenos entran unos 1,8 s después con la luz ya en 6-7 %, y el drop sigue en 4-6 %, igual que la subida (4-5 %); al pasar a «ritmo», con graves parecidos, 3-15 %. Drop 16:06:10: golpe a -5,0 s (18 %), graves a -4,35 s, luego 5-8 %. Estado unos segundos dentro de ese drop: media de los 28 cabezales 0,13, frente a 0,10 en la calma de 16:01:44. DESPUÉS. 5 drops vistos y en ninguno se vio actuar el cambio: 16:08:45 y 16:15:14, el golpe salió con los graves ya puestos; 16:11:00, bombo sin bajo, sin repetición visible; 16:11:53, hueco de unos 0,4 s, bajo el umbral; 16:20:46, graves continuos. medir: todas las medias «igual»; solo se movieron festival (energía 0,28 a 0,32) y urban (0,18 a 0,20). Pruebas autoshow, small, drops, finder, claps, heat y memory: bien. El brillo de la imagen engaña: sube cuando los haces miran a la cámara (calma 27 %, break 55 %).
- Antes: Sincronía 1, Energía 0, Contraste 1, Variedad 1, Claridad 1, Escala 1
- Después: Sincronía 1, Energía 0, Contraste 1, Variedad 1, Claridad 1, Escala 1
- Decisión: deshacer
- Para la próxima: Atacar el cuerpo del drop, no el golpe. Drop 16:20:46: de 43-49 % a 3,4 % a los 3 s con bombo y bajo a tope, y así casi 9 s. Estado a los 11,7 s, sin apagón ni palmas: 12 de 28 cabezales a 0 y el resto a 0,19-0,44, media 0,15; escena chase/sky, varios con tilt en 134-135, apuntando arriba. Mirar en renderer.ts (1) el nivel de las escenas por pasos cuando baja rage y (2) la figura sky en aim, que al aire libre se lleva los haces al cielo. Medir con el dim de cada luz, no con el brillo de la imagen. Para volver a la teoría del golpe hace falta música integrada y repetir el mismo segundo; el hueco real medido fue de 0,4-0,55 s, así que 0,8 pulsos puede ser demasiado.

### Vuelta 2 · deshecha
- Escenario: el del usuario
- Teoría: La explosión del drop (rage) enciende todo unos 8 s y tapa el control de oscuridad; el corte (cut) que dejó la subida no se abre y al apagarse la explosión los cabezales quedan cerrados. Abrir el corte durante la explosión debería mantener el cuerpo del drop. No demostrada: un drop posterior siguió flojo con el corte abierto, así que como mínimo no es la única causa. El valor de cut no se ve en estado: se dedujo leyendo el código. (src/auto/renderer.ts)
- Cambio: Durante la explosión del drop se abría el corte de oscuridad heredado de la subida, para que la escena siguiera encendida después; no se notó de forma fiable.
- Evidencia: Música del usuario: no se pudo repetir el mismo segundo antes y después. El % es brillo de imagen, que depende de hacia dónde apuntan los haces. ANTES. Drop ~16:22:07 (spectrum/sky, venía de subida): los graves entran ~0,8 s antes de que salte la luz; pico 30 %, 6-8 % los 5 s siguientes y ~3,9 % desde los 6 s con graves a -22 dB, igual que la subida (3,6-4,4 %): solo se ven láseres. Estado a ~16 s: 28 de 28 cabezales a 0, pero con riff activo, así que no prueba la causa. Drop ~16:23:21 (sphere/orbit, venía de calma): 10-15 % durante los 9 s vistos. DESPUÉS. ~16:25:07: golpe grave suelto, volvió a subida, no vale. ~16:26:13 (neural/neural): pico 23 %, luego 4-6 % hasta los 12 s; estado a ~12 s, sin riff ni blackout: 18 de 28 cabezales a 0, los otros 10 entre 0,13 y 0,26; barras 0,23-0,58; lit 0,60. ~16:28:01 (plane/neural): 7-21 % y 7-12 % en los últimos 4 s. Uno flojo y uno bueno, con escenas distintas. medir: todas las medias iguales; mediano festival baja energía 0,36 a 0,32. Pruebas autoshow, small, drops y heat: bien. Break ~16:26:08: 13-16 %, más luz que el cuerpo del drop siguiente.
- Antes: Sincronía 1, Energía 0, Contraste 1, Variedad 1, Claridad 1, Escala 1
- Después: Sincronía 1, Energía 0, Contraste 1, Variedad 1, Claridad 1, Escala 1
- Decisión: deshacer
- Para la próxima: Sigue siendo el cuerpo del drop, pero mirar el nivel propio de los dibujos continuos en renderer.ts, no el corte. Sospecha sin probar: spectrum y neural dan valores medios y la línea «** sharp» (exponente ~2,4) los hunde; ejemplo calculado: banda 0,5 da 0,37 y tras el exponente ~0,1. Además el control cuenta como encendida cualquier luz por encima de 0,06, así que se conforma con luces muy tenues (lit 0,60 con 18 de 28 cabezales a 0). Probar menos exponente en drop solo para spectrum/neural. Comparar por escena (spectrum y neural frente a plane, sphere, chase) y con estado a los 9-12 s sin riff. Con música integrada se podría repetir el mismo segundo.

**El bucle ha terminado: dos vueltas seguidas sin mejora.**
