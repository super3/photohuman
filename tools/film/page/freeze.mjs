// The same clock and the same chance in every run, so pieces of a scene that were drawn apart fit together.
Date.now = () => 1767052800000; let s = 12345; Math.random = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
