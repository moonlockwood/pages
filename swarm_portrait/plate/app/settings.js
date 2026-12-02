// Plate I — the instrument, settings: what the instrument is set to: the page's query, the home view, the bounds of the glass, the speeds, the sites.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
const P = window.PLATE, T3 = window.THREE;
const $ = s => document.querySelector(s);
const qs = new URLSearchParams(location.search);
const DRIVEN = qs.has('driven');
const LAG = 420;                                   // live runs this many seconds behind the wall clock: one fetch and one build
const FOV = 20, HOME = { target: [0, 1.95, 0], az: -0.05, el: 0.085, dist: 20.6 };
// The whole plate fits a 16:9 window at HOME.dist. A narrower window stands further back so that all of it is still in
// view, and looks a little lower, so the plate sits in the taller window's upper part, clear of the foot.
const home = () => {
  const asp = window.innerWidth / Math.max(1, window.innerHeight), k = Math.max(1, (16 / 9) / asp), dist = HOME.dist * k;
  const tall = 2 * Math.tan(FOV * Math.PI / 360) * dist - 2 * Math.tan(FOV * Math.PI / 360) * HOME.dist;
  return { target: [HOME.target[0], HOME.target[1] - tall * 0.2, HOME.target[2]], az: HOME.az, el: HOME.el, dist };
};
// Where the glass may rest: the point it turns about is held inside the plate's own box, and it pulls back no further
// than 1.6 times the whole-plate distance. That bounds how far the plate can be pushed; it does not prove that some ink is
// in the window at every angle and zoom. Reset is the recovery.
const BOX = { min: [-5.6, -1.5, -2.6], max: [5.6, 5.1, 2.6] };
const SPEEDS = [1, 60, 600, 3600, 21600, 86400];
const EXPORT = 'https://data.pequalnp.com/', RAW = 'https://raw.githubusercontent.com/open-goat/pequalnp-proofs/', GH = 'https://github.com/open-goat/pequalnp-proofs/';
