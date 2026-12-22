/** Aim calibration strings (es primary, en). */
import { registerMessages } from "./index.ts";

registerMessages("es", {
  "calib.title": "Calibrar puntería", "calib.tip": "Corrige con la luz real dónde está y cómo está girada cada cabeza móvil",
  "calib.pick": "Selecciona una o más cabezas móviles.",
  "calib.how": "Mira la luz real y mueve el haz hasta que su centro caiga en el punto. Luego guarda. Con un punto ya mejora; con cuatro queda bien ajustada.",
  "calib.head": "Cabeza {i} de {n}", "calib.fl": "Escenario: delante izquierda", "calib.fr": "Escenario: delante derecha",
  "calib.bl": "Escenario: detrás izquierda", "calib.br": "Escenario: detrás derecha", "calib.point": "Punto {n}",
  "calib.sides": "Izquierda y derecha vistas desde el público. Las flechas del teclado también mueven el haz; con Mayús, más fino.",
  "calib.none": "No hay tarima en la escena. Añade puntos que puedas reconocer en la sala.",
  "calib.add": "Añadir punto", "calib.adding": "Haz clic en el visor…", "calib.remove": "Quitar punto",
  "calib.save": "Guardar punto", "calib.reset": "Empezar de cero", "calib.done": "Terminar", "calib.next": "Siguiente cabeza", "calib.prev": "Cabeza anterior",
  "calib.left": "Izquierda", "calib.right": "Derecha", "calib.back": "Hacia el fondo", "calib.front": "Hacia el público", "calib.fine": "Fino",
  "calib.result": "Error en los puntos guardados: antes {a}, ahora {b}.",
  "calib.bad": "Los puntos no encajan entre sí. Repasa los guardados, o las medidas de la tarima en el programa.",
});

registerMessages("en", {
  "calib.title": "Calibrate aim", "calib.tip": "Use the real light to correct where each moving head is and how it is turned",
  "calib.pick": "Select one or more moving heads.",
  "calib.how": "Watch the real light and move the beam until its centre is on the point. Then save. One point already helps; four give a good fit.",
  "calib.head": "Head {i} of {n}", "calib.fl": "Stage: front left", "calib.fr": "Stage: front right",
  "calib.bl": "Stage: back left", "calib.br": "Stage: back right", "calib.point": "Point {n}",
  "calib.sides": "Left and right as seen from the audience. The arrow keys move the beam too; hold Shift for finer steps.",
  "calib.none": "There is no stage deck in the scene. Add points you can recognise in the room.",
  "calib.add": "Add point", "calib.adding": "Click in the 3D view…", "calib.remove": "Remove point",
  "calib.save": "Save point", "calib.reset": "Start over", "calib.done": "Finish", "calib.next": "Next head", "calib.prev": "Previous head",
  "calib.left": "Left", "calib.right": "Right", "calib.back": "Towards the back", "calib.front": "Towards the audience", "calib.fine": "Fine",
  "calib.result": "Miss at the saved points: before {a}, now {b}.",
  "calib.bad": "The points do not agree with each other. Check the saved ones, or the size of the deck in the program.",
});
