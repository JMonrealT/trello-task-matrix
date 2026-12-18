'use strict';

const MatrixLocale = (() => {
  const messages = {
    'Matriz de tareas': 'Task matrix', 'Matriz': 'Matrix',
    'Prioridad × urgencia': 'Priority × urgency', 'Prioridad × esfuerzo': 'Priority × effort',
    'Eje horizontal': 'Horizontal axis', 'Urgencia': 'Urgency', 'Esfuerzo': 'Effort',
    'Punto mayor · más esfuerzo': 'Larger dot · more effort',
    'Punto mayor · más urgencia': 'Larger dot · more urgent',
    'Agrupar por lista': 'Group by list',
    'Colores por lista': 'List colors',
    'Modo de clasificación': 'Classification mode', 'Etiquetas': 'Labels', 'Código': 'Code',
    'Esfuerzo (log)': 'Effort (log)',
    'Panel de control': 'Control panel', 'Prioritarias': 'High priority', 'Última actualización': 'Last updated',
    'Recuentos de las listas permitidas': 'Counts from allowed lists',
    'Configura una vez la clave pública desde Matriz.': 'Set up the public key once from Matrix.',
    'No se pudieron actualizar los recuentos.': 'Could not refresh the counts.',
    'Color hexadecimal': 'Hex color',
    'Color · prioridad del código': 'Color · priority from title code',
    'Dispersión de tarjetas': 'Card scatter plot', 'Ajustar a los datos': 'Fit to data', 'Mostrar tarjetas': 'Show cards',
    'Leyenda': 'Legend', 'Arrastra la leyenda o muévela con las flechas.': 'Drag the legend or use the arrow keys.',
    'No hay tarjetas con coordenadas válidas.': 'No cards have valid coordinates.',
    'Tarjetas en este punto': 'Cards at this point',
    'Sin código válido': 'No valid code',
    'Usa (prioridad,esfuerzo) al principio del título. La prioridad va de 0 a 9 y el esfuerzo de 0 a 999. Usa punto para los decimales. Ejemplo: (8.5,120.25) Preparar informe':
      'Start the title with (priority,effort). Priority ranges from 0 to 9 and effort from 0 to 999. Use a decimal point. Example: (8.5,120.25) Prepare report',
    'Filas anteriores': 'Previous rows', 'Filas siguientes': 'Next rows',
    'Columnas anteriores': 'Previous columns', 'Columnas siguientes': 'Next columns',
    'Filas': 'Rows', 'Columnas': 'Columns', 'de': 'of',
    'Acceso de lectura a Trello': 'Read access to Trello',
    'Clave pública de la aplicación': 'Public application key',
    'Usa la clave de API del Power-Up. No introduzcas un token ni el secreto de la aplicación.':
      'Use the Power-Up API key. Do not enter a token or the application secret.',
    'Guardar clave pública': 'Save public key', 'Autorizar solo lectura': 'Authorize read-only access',
    'Cambiar clave pública': 'Change public key',
    'Configura el acceso de solo lectura para ver las tarjetas de las listas permitidas.':
      'Set up read-only access to see cards from allowed lists.',
    'No se pudo guardar la clave pública en este navegador.':
      'The public key could not be saved in this browser.',
    'No se completó la autorización de lectura.':
      'Read authorization was not completed.',
    'Confirma el permiso de solo lectura en la ventana de Trello.':
      'Confirm read-only access in the Trello window.',
    'Trello rechazó el acceso de lectura. Vuelve a autorizarlo.':
      'Trello rejected read access. Authorize it again.',
    'Todas las listas': 'All lists', 'Todas': 'All', 'Ninguna': 'None',
    'Buscar tarjetas': 'Search cards', 'Buscar tarjeta': 'Search by title', 'Actualizar': 'Refresh',
    'Cargando…': 'Loading…', 'Sin datos': 'No data', 'PRIORIDAD': 'PRIORITY',
    'PRIORITARIO': 'HIGH PRIORITY', 'Importante': 'Important', 'Conveniente': 'Convenient', 'Opcional': 'Optional',
    'Vencidas': 'Overdue', 'Hoy': 'Today', 'Esta semana': 'This week', 'Próxima semana': 'Next week',
    'Más adelante': 'Later', 'Sin fecha': 'No due date', 'Revisar prioridad': 'Check priority',
    'Revisar duración': 'Check effort', 'Configuración': 'Settings', 'Idioma': 'Language',
    'Etiquetas de Trello': 'Trello labels', 'Deja un campo vacío para usar las etiquetas predeterminadas.':
      'Leave a field empty to use the default labels.',
    'Listas adicionales que se deben excluir, una por línea': 'Additional lists to exclude, one per line',
    'Guardar': 'Save', 'Configuración guardada.': 'Settings saved.',
    'En esta sesión se aplicarán los cambios, pero Trello no los ha guardado.':
      'The changes apply to this session, but Trello could not save them.',
    'Vista de demostración · datos ficticios.': 'Demo view · sample data.',
    'Ejemplo: en Trello esta tarjeta se abriría directamente.': 'Example: in Trello this card would open directly.',
    'No se pudo abrir la tarjeta. Actualiza la matriz e inténtalo de nuevo.':
      'Could not open the card. Refresh the matrix and try again.',
    'Editar en Trello (pestaña nueva)': 'Edit in Trello (new tab)', 'Cerrar detalle': 'Close details',
    'Lista': 'List', 'Vencimiento': 'Due date', 'Prioridad': 'Priority',
    'Tarjetas de esta celda': 'Cards in this cell',
    'No se han podido leer las tarjetas. Abre la matriz desde el botón de Trello y pulsa Actualizar.':
      'Could not read the cards. Open the matrix from the Trello button and select Refresh.',
    'tarjeta': 'card', 'tarjetas': 'cards', 'lista': 'list', 'listas': 'lists',
    'prioritarias': 'high priority', 'vencidas': 'overdue', 'sin fecha': 'without a due date',
    'con etiquetas por revisar': 'with labels to check',
  };
  const language = value => /^en(?:[-_]|$)/i.test(value ?? '') ? 'en' : 'es';
  const translate = (lang, text) => lang === 'en' ? (messages[text] ?? text) : text;
  return { language, translate };
})();
