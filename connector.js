'use strict';
const showDashboardButton = new URLSearchParams(location.search).get('panel') !== 'hidden';

window.TrelloPowerUp.initialize({
  'board-buttons': function (t) {
    const lang = MatrixLocale.language(t.getContext().locale || navigator.language);
    const icon = {dark: new URL('matrix-light.svg', location.href).href,
                  light: new URL('matrix-dark.svg', location.href).href};
    const buttons = [{
      text: MatrixLocale.translate(lang, 'Matriz'),
      icon,
      callback: function (t) {
        return t.modal({
          url: './matrix.html?view=compact-scatter-cards',
          title: MatrixLocale.translate(lang, 'Matriz de tareas'),
          fullscreen: true
        });
      }
    }];
    if (!showDashboardButton) return buttons;
    buttons.push({
      text: MatrixLocale.translate(lang, 'Panel de control'),
      icon,
      callback: function (t) {
        return t.boardBar({
          url: './dashboard.html?v=read-only-renewal',
          title: MatrixLocale.translate(lang, 'Panel de control'),
          height: 170,
          resizable: true,
        });
      }
    });
    return buttons;
  }
});
