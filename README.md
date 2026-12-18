# Trello Task Matrix · Matriz de tareas

Power-Up gratuito con código fuente público para organizar las tarjetas visibles de un tablero. Los recuentos por celda, fila y columna reflejan la selección de listas y la búsqueda por título.

## Uso

Las tarjetas se distribuyen por el espacio disponible de su celda. Una tarjeta sola queda centrada. En una vista densa pueden verse como puntos. Si una celda contiene más tarjetas de las que caben, pulsa su grupo para desplegarlas. Pasa el puntero sobre una tarjeta para ver su ficha temporalmente. Al pulsar una tarjeta se fija su ficha y se abre el editor de Trello en otra pestaña. La matriz conserva sus opciones y puedes pulsar **Actualizar** al volver para ver los cambios.

En las vistas de **Urgencia** y **Esfuerzo**, las tarjetas con vencimiento muestran la fecha junto al punto, en formato corto (por ejemplo, **5/1**).

Con **Urgencia** en el eje horizontal, el punto crece con el esfuerzo, de **<1 h** a **>6 h**, y en cada celda se muestran primero las tareas ligeras. Con **Esfuerzo** en el eje horizontal, el punto crece con la urgencia del vencimiento y las tarjetas más urgentes aparecen primero. Un punto pequeño y hueco indica que falta el dato que determina el tamaño. Las tarjetas sin estimación o sin fecha se sitúan al final en la vista correspondiente.

Activa **Agrupar por lista** para reunir las tarjetas de cada lista en un recuadro con su nombre y color. Personaliza los colores en **Configuración → Colores por lista** y pulsa **Guardar**. Trello guarda los colores para tu usuario y tablero, y los aplica también a la leyenda y los puntos del gráfico de coordenadas. Cada grupo conserva el orden que corresponde al eje. Si falta espacio, las filas crecen y puedes desplazarte por la matriz para ver todos los puntos.

### Etiquetas

La prioridad ocupa el eje vertical. Puedes alternar el eje horizontal entre urgencia por vencimiento y esfuerzo estimado.

- Las prioridades predeterminadas son **PRIORITARIO**, **Importante**, **Conveniente** y **Opcional**. También se reconocen **High priority**, **Important**, **Convenient** y **Optional**.
- Por defecto, el esfuerzo se toma de **Tarea (<1h)**, **Trabajo (1-2h)**, **Proyecto (2-6h)** y **Gran proyecto (>6h)**. Las etiquetas inglesas equivalentes son **Task (<1h)**, **Work (1-2h)**, **Project (2-6h)** y **Large project (>6h)**.
- Si falta una etiqueta reconocida o varias categorías del mismo eje coinciden, la tarjeta aparece en una fila o columna de revisión.
- La urgencia distingue entre vencidas, hoy, esta semana, próxima semana, más adelante y sin fecha. Las semanas van de lunes a domingo en Europe/Madrid. Si la hora de vencimiento ya pasó, la tarjeta figura como vencida.
- Se omiten las tarjetas archivadas, las marcadas como completadas y las listas **HECHO**, **CREDENCIALES**, **PANEL DE CONTROL** e **INFORMACIÓN**. También se excluyen **Done**, **Credentials** y **Control panel**.
- En **Configuración** puedes elegir el idioma, asignar tus etiquetas a las categorías y añadir listas excluidas por nombre. Los ajustes se guardan en Trello para tu usuario y tablero.

### Código

Elige **Código** para tomar la prioridad y el esfuerzo del prefijo de cada tarjeta. Escribe `(prioridad,esfuerzo)`, por ejemplo `(8.5,120.25) Preparar informe`. La prioridad va de **0 a 9**, con los valores mayores arriba. El esfuerzo va de **0 a 999**. Usa coma para separar ambos valores y punto para los decimales. Los ceros finales no cambian la posición.

Con **Esfuerzo** en el eje horizontal se muestra un gráfico de dispersión para las tarjetas filtradas con un código válido. El eje horizontal usa log₁₀(1 + esfuerzo) para conservar el cero y muestra los valores originales. El eje vertical de prioridad es lineal. La escala se ajusta por defecto al área ocupada por los puntos. Pulsa **Ajustar a los datos** para alternar entre la escala ajustada y la completa. Si varias tarjetas tienen los mismos valores exactos, aparecen como puntos individuales en un anillo alrededor de la posición compartida. Con **Agrupar por lista**, los colores y la leyenda identifican las listas manteniendo las posiciones. Las tarjetas sin código válido se pueden abrir desde **Sin código válido**.

Con **Urgencia**, la prioridad del título sigue un eje vertical continuo y la fecha determina la franja horizontal. Dentro de cada franja, los puntos se ordenan de izquierda a derecha por fecha límite y se separan para que se puedan pulsar. El área del círculo aumenta en proporción al esfuerzo del título, por encima de un tamaño mínimo visible. Puedes revisar las tarjetas sin prefijo válido desde **Sin código válido**. Al alternar entre **Etiquetas** y **Código**, se conserva el eje horizontal seleccionado.

## Panel de control

El botón **Panel de control** abre una barra de recuentos al pie del tablero. Resume vencidas, hoy, esta semana, prioritarias y sin fecha. Reutiliza el acceso de solo lectura y las exclusiones de Matriz. Los valores se actualizan cada 90 segundos mientras la barra está visible y también se pueden actualizar manualmente. El panel calcula los recuentos en el navegador y no edita las tarjetas.

## Instalación privada

1. Activa GitHub Pages desde la rama principal y la carpeta raíz. Comprueba que `index.html` se sirve por HTTPS.
2. Crea un Power-Up en el [portal de administración de Trello](https://trello.com/apps/admin) y elige el espacio de trabajo donde se instalará. Usa la URL completa de `index.html?access=list` como **Iframe Connector URL**. En **Trello Auth**, genera la clave pública de API y añade el origen HTTPS del conector a los orígenes permitidos.
3. Activa la capacidad **board-buttons**. Añade el Power-Up desde el menú de Power-Ups del tablero.
4. Abre **Matriz** desde el tablero, guarda la clave pública de la aplicación y pulsa **Autorizar solo lectura**. El consentimiento se da en Trello. La demo pública funciona sin estos pasos.
5. Cambia de eje, selecciona varias listas, busca una tarjeta por título y comprueba que puedes abrirla y que los recuentos cambian. La matriz aplica sus propios filtros a las tarjetas abiertas de las listas permitidas.

## Demo y pruebas

La vista `matrix.html?demo=1` contiene datos ficticios. Añade `&lang=en` para verla en inglés.

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

[Demo local](http://127.0.0.1:8765/matrix.html?demo=1)

```sh
node --test tests/model.test.cjs tests/ui-mock.test.cjs
npm install --no-save --no-package-lock playwright
npx playwright install chromium
node tests/browser.test.cjs
```

La prueba de navegador intercepta las solicitudes y sirve el código local con un SDK simulado. Puedes usar una instalación existente mediante la variable `CHROMIUM`.

## Privacidad y publicación

El SDK devuelve el nombre e identificador de las listas del tablero. El Power-Up aplica las exclusiones a esos metadatos y hace una petición GET a la API de Trello por cada lista permitida. Las peticiones solicitan solo los campos de tarjeta que necesita la matriz. Si la autorización falta o falla, se interrumpe la lectura. Los títulos, etiquetas y fechas se procesan en memoria en el navegador.

La clave pública se guarda en el navegador. El SDK de Trello guarda el token de solo lectura sin caducidad como dato privado del Power-Up. El usuario puede revocar el permiso en Trello. El token se envía en la cabecera de autorización a la API de Trello. El permiso de Trello es de lectura y su alcance es más amplio que las consultas por lista de la aplicación. La aplicación no escribe en las tarjetas ni publica claves o tokens. Los demás ajustes que el usuario guarda se almacenan como datos privados del Power-Up en Trello.

Para preparar la ficha oficial, utiliza las descripciones bilingües de abajo y un tablero de prueba con datos ficticios. El directorio requiere el ID del Power-Up, su URL de conector y la revisión de Atlassian. Consulta las [normas del directorio](https://developer.atlassian.com/cloud/trello/guides/power-ups/public-power-up-guidelines/) y el [proceso de envío](https://developer.atlassian.com/cloud/trello/guides/power-ups/submitting-your-power-up/).

**Español.** Explora tus tarjetas en una matriz de prioridad y urgencia o esfuerzo. También puedes usar coordenadas decimales al inicio del título para ubicar cada tarjeta con precisión. Filtra por lista, busca por título y abre cada tarjeta desde su celda.

**English.** Browse your cards in a matrix of priority and urgency or effort. You can also use decimal coordinates at the beginning of a title to position a card precisely. Filter by list, search by title, and open each card from its cell.

Licencia [Creative Commons Atribución-NoComercial-CompartirIgual 4.0 Internacional (CC BY-NC-SA 4.0)](LICENSE). Atribución: JMonrealT y colaboradores de Trello Task Matrix.
