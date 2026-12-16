'use strict';
window.TrelloPowerUp.initialize({
  'board-buttons': function (t) {
    const lang = MatrixLocale.language(t.getContext().locale || navigator.language);
    return [{
      text: MatrixLocale.translate(lang, 'Matriz'),
      icon: {dark: new URL('matrix-light.svg', location.href).href,
             light: new URL('matrix-dark.svg', location.href).href},
      callback: function (t) {
        return t.modal({
          url: './matrix.html?view=relative-code-markers',
          title: MatrixLocale.translate(lang, 'Matriz de tareas'),
          fullscreen: true
        });
      }
    }];
  }
});
