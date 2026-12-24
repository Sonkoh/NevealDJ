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
