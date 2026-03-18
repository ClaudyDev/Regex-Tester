/* regex-worker.js — Runs regex execution in a Web Worker so the main thread
   can terminate it via worker.terminate() if catastrophic backtracking occurs. */

self.onmessage = function (e) {
  var pattern = e.data.pattern;
  var flags = e.data.flags;
  var text = e.data.text;
  var maxMatches = e.data.maxMatches;

  try {
    var regex = new RegExp(pattern, flags);
    var isGlobal = flags.indexOf('g') !== -1;
    var matches = [];

    if (!isGlobal) {
      var m = regex.exec(text);
      if (m) {
        matches.push({
          text: m[0],
          index: m.index,
          length: m[0].length,
          groups: Array.prototype.slice.call(m, 1)
        });
      }
    } else {
      var m;
      regex.lastIndex = 0;
      while ((m = regex.exec(text)) !== null) {
        matches.push({
          text: m[0],
          index: m.index,
          length: m[0].length,
          groups: Array.prototype.slice.call(m, 1)
        });
        if (matches.length >= maxMatches) {
          break;
        }
        if (m[0].length === 0) {
          regex.lastIndex++;
        }
      }
    }

    self.postMessage({ matches: matches });
  } catch (err) {
    self.postMessage({ error: err.message });
  }
};
