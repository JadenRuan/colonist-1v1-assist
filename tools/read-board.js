// Runs the board reader (src/boardreader.js) on a screenshot and prints what
// it read. For tuning the reader against real screenshots. Use it through
// tools/read-board.sh, which turns any image into the BMP this expects.
//
//   jsc tools/read-board.js -- shot.bmp [image pixels per CSS pixel] [expected board text]
(function (args) {
  'use strict';
  load('src/advisor.js');
  load('src/boardreader.js');
  var file = args[0];
  var scale = Number(args[1] || 1);
  var expected = args[2] || '';

  // 24-bit BMP (what macOS's sips writes) -> RGBA
  function readBmp(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (dv.getUint16(0, true) !== 0x4d42) throw new Error('not a BMP');
    var offset = dv.getUint32(10, true);
    var width = dv.getInt32(18, true);
    var height = dv.getInt32(22, true);
    var bpp = dv.getUint16(28, true);
    if (bpp !== 24 && bpp !== 32) throw new Error(bpp + '-bit BMP not handled');
    var topDown = height < 0;
    height = Math.abs(height);
    var bytesPer = bpp / 8;
    var rowSize = Math.ceil(width * bytesPer / 4) * 4;
    var data = new Uint8Array(width * height * 4);
    for (var y = 0; y < height; y++) {
      var src = offset + (topDown ? y : height - 1 - y) * rowSize;
      for (var x = 0; x < width; x++) {
        var s = src + x * bytesPer;
        var d = (y * width + x) * 4;
        data[d] = bytes[s + 2];
        data[d + 1] = bytes[s + 1];
        data[d + 2] = bytes[s];
        data[d + 3] = 255;
      }
    }
    return { width: width, height: height, data: data };
  }

  var img = readBmp(read(file, 'binary'));
  var started = Date.now();
  var res = globalThis.ColonistAssist.BoardReader.read(img, { scale: scale });
  var ms = Date.now() - started;
  print(file + ': ' + img.width + 'x' + img.height + ', ' + ms + ' ms');
  if (!res.ok) {
    print('FAILED: ' + res.error);
    return;
  }
  print('grid ' + JSON.stringify(res.grid) + ', ' + res.tokens + ' tokens');
  print('read     ' + res.text);
  if (expected) {
    var a = res.text.split(' ');
    var b = expected.split(/\s+/);
    var wrong = [];
    for (var i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] !== b[i]) wrong.push((i < 19 ? 'hex ' + (i + 1) : 'port ' + (i - 18)) + ': read ' + a[i] + ', is ' + b[i]);
    }
    print('expected ' + expected);
    print(wrong.length ? 'WRONG: ' + wrong.join('; ') : 'all correct');
  }
  res.issues.forEach(function (s) { print('issue: ' + s); });
  res.debug.forEach(function (d) { print('  ' + JSON.stringify(d)); });
})(typeof arguments !== 'undefined' ? arguments : []);
