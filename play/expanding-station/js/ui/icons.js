/* 16 x 16 pixel icons for room types and 10 x 10 icons for resources, drawn with the Painter. */
(function () {
  'use strict';

  const SS = window.SS;
  const { shade, mix } = SS.util;

  function roomIcon(canvas, typeId, color) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 16, 16);
    const P = new SS.Painter(ctx);
    const c = color;
    const d = shade(color, 0.55);
    const l = mix(color, '#ffffff', 0.55);
    const m = '#8e94aa';
    switch (typeId) {
      case 'bridge':
        P.rect(2, 9, 12, 5, m);
        P.rect(3, 4, 10, 5, d);
        P.rect(4, 5, 8, 3, c);
        P.rect(6, 6, 4, 1, l);
        break;
      case 'quarters':
        P.rect(1, 9, 14, 3, d);
        P.rect(1, 8, 14, 1, c);
        P.rect(2, 6, 4, 2, l);
        P.rect(6, 7, 9, 2, c);
        P.rect(1, 12, 1, 3, m);
        P.rect(14, 12, 1, 3, m);
        P.rect(1, 3, 1, 9, m);
        break;
      case 'mess':
        P.rect(2, 8, 12, 2, c);
        P.rect(3, 10, 1, 4, m);
        P.rect(12, 10, 1, 4, m);
        P.ellipse(5.5, 7, 2, 1, l);
        P.ellipse(10.5, 7, 2, 1, l);
        P.rect(7, 2, 2, 4, d);
        P.px(7, 1, l);
        break;
      case 'hydro':
        P.rect(3, 11, 10, 4, '#7a5a3a');
        P.rect(3, 11, 10, 1, '#a07850');
        P.rect(7, 5, 2, 6, d);
        P.ellipse(5, 6, 3, 2, c);
        P.ellipse(11, 4.5, 3, 2, c);
        P.px(4, 5, l);
        P.px(10, 3, l);
        P.rect(2, 1, 12, 1, '#ff5ad0');
        break;
      case 'engine':
        P.poly([6, 4, 10, 2, 10, 14, 6, 12], m);
        P.rect(10, 5, 5, 6, shade('#8e94aa', 0.7));
        P.poly([6, 5, 1, 7, 1, 9, 6, 11], c);
        P.poly([6, 7, 3, 8, 6, 9], l);
        break;
      case 'reactor':
      case 'foundry':
        P.rect(5, 1, 6, 2, m);
        P.rect(5, 13, 6, 2, m);
        P.rect(6, 3, 4, 10, c);
        P.rect(7, 3, 2, 10, l);
        P.rect(4, 5, 8, 1, m);
        P.rect(4, 10, 8, 1, m);
        break;
      case 'corridor':
        P.poly([1, 9, 8, 5, 15, 9, 8, 13], d);
        P.poly([3, 9, 8, 6, 13, 9, 8, 12], shade(color, 0.32));
        P.line(4, 9, 7, 7, c);
        P.line(9, 11, 12, 9, c);
        P.px(8, 9, l);
        P.rect(1, 4, 1, 5, m);
        P.rect(14, 4, 1, 5, m);
        break;
      case 'lift':
        P.rect(4, 1, 1, 14, m);
        P.rect(11, 1, 1, 14, m);
        P.rect(5, 7, 6, 2, c);
        P.poly([8, 2, 10, 5, 6, 5], l);
        P.poly([8, 14, 10, 11, 6, 11], l);
        break;
      case 'lab':
        P.rect(6, 1, 4, 5, m);
        P.poly([6, 6, 10, 6, 14, 14, 2, 14], m);
        P.poly([5, 9, 11, 9, 13, 13, 3, 13], c);
        P.px(6, 11, l);
        P.px(9, 10, l);
        break;
      case 'medbay':
        P.rect(6, 2, 4, 12, c);
        P.rect(2, 6, 12, 4, c);
        P.rect(7, 3, 1, 10, l);
        break;
      case 'cargo':
        P.rect(2, 4, 12, 10, d);
        P.frame(2, 4, 12, 10, c);
        P.line(3, 5, 12, 12, c);
        P.line(12, 5, 3, 12, c);
        break;
      case 'sensor':
        P.rect(7, 8, 2, 7, m);
        P.ellipse(8, 6, 6, 3, d);
        P.ellipse(8, 5, 5, 2, c);
        P.line(8, 5, 12, 1, l);
        P.px(12, 1, '#ffffff');
        break;
      case 'dock':
        P.poly([1, 7, 10, 4, 15, 8, 10, 12, 1, 9], m);
        P.poly([9, 6, 13, 8, 9, 9], c);
        P.rect(0, 7, 2, 2, '#7ad8ff');
        break;
      case 'laser':
        P.ellipse(5, 12, 4, 2, d);
        P.rect(4, 7, 2, 5, m);
        P.poly([3, 6, 7, 4, 8, 7, 4, 9], m);
        P.line(7, 6, 14, 2, c);
        P.line(7, 7, 14, 3, l);
        P.rect(12, 9, 3, 3, '#8a7a60');
        P.px(13, 10, c);
        P.px(14, 1, '#ffffff');
        break;
      case 'scoop':
        P.poly([2, 3, 9, 6, 9, 10, 2, 13], m);
        P.poly([3, 5, 8, 7, 8, 9, 3, 11], '#2a1a10');
        P.poly([4, 7, 7, 8, 4, 9], c);
        P.rect(9, 7, 5, 2, d);
        P.px(1, 6, '#6a9aff');
        P.px(0, 9, c);
        P.px(1, 12, '#6a9aff');
        break;
      case 'pod':
        P.line(3, 15, 5, 11, m);
        P.line(13, 15, 11, 11, m);
        P.rect(4, 5, 8, 7, '#d8dcec');
        P.rect(4, 5, 8, 1, '#ffffff');
        P.rect(4, 9, 8, 1, c);
        P.rect(7, 2, 2, 3, '#c8752d');
        P.px(8, 1, l);
        break;
      case 'turret':
      case 'shield':
        P.ellipse(8, 11, 6, 3, d);
        P.ellipse(8, 9, 4, 3, m);
        P.rect(8, 4, 6, 1, l);
        P.rect(8, 6, 6, 1, l);
        P.rect(13, 3, 2, 5, c);
        break;
      case 'garden':
        P.rect(7, 9, 2, 6, '#7a5232');
        P.ellipse(8, 6, 6, 5, d);
        P.ellipse(7, 5, 4, 3, c);
        P.px(5, 3, l);
        P.rect(2, 14, 12, 1, c);
        break;
      default:
        P.rect(2, 6, 12, 5, m);
        P.rect(6, 3, 4, 11, c);
    }
  }

  function resIcon(canvas, res) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 10, 10);
    const P = new SS.Painter(ctx);
    const col = SS.Defs.RES_INFO[res] ? SS.Defs.RES_INFO[res].color : '#ffffff';
    const d = shade(col, 0.55);
    const l = mix(col, '#ffffff', 0.5);
    switch (res) {
      case 'ore':
        P.poly([1, 6, 3, 2, 7, 1, 9, 5, 7, 9, 2, 9], d);
        P.poly([3, 3, 6, 2, 7, 5, 4, 6], col);
        P.px(5, 3, l);
        break;
      case 'ice':
        P.poly([5, 0, 9, 4, 5, 9, 1, 4], d);
        P.poly([5, 1, 7, 4, 5, 6, 3, 4], col);
        P.px(4, 3, '#ffffff');
        break;
      case 'gas':
        P.ellipse(5, 6, 3.5, 3.5, d);
        P.ellipse(5, 6, 2.5, 2.5, col);
        P.rect(4, 1, 2, 2, col);
        P.px(4, 5, l);
        break;
      case 'lumen':
        P.poly([5, 0, 7, 5, 5, 9, 3, 5], col);
        P.px(5, 3, '#ffffff');
        P.px(1, 2, l);
        P.px(8, 7, l);
        break;
      case 'alloy':
        P.poly([1, 4, 4, 1, 9, 1, 9, 6, 6, 9, 1, 9], d);
        P.poly([1, 4, 4, 1, 9, 1, 6, 4], col);
        P.line(2, 5, 5, 5, l);
        break;
      case 'food':
        P.ellipse(5, 6, 3.5, 3, col);
        P.rect(5, 1, 1, 3, d);
        P.rect(6, 1, 2, 1, col);
        P.px(4, 5, l);
        break;
      case 'power':
        P.poly([6, 0, 2, 5, 5, 5, 3, 9, 8, 3, 5, 3], '#ffe066');
        break;
      case 'crew':
        P.ellipse(5, 3, 2, 2, '#f3cba8');
        P.rect(2, 6, 6, 4, '#5ef2ff');
        break;
      case 'signal':
        P.ellipse(5, 5, 1.5, 1.5, '#ffffff');
        P.ring(5, 5, 3, 3.8, '#5ef2ff');
        break;
      default:
        P.rect(2, 2, 6, 6, col);
    }
  }

  SS.Icons = { roomIcon, resIcon };
})();
