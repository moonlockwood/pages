// pictures.js: the photographs this page shows (art direction §6). Each master
// was downloaded once, by hand, on 14 December 2026, from the source named
// beside it, and is kept in img/ with its derivatives (img/make.mjs) and its
// credit (img/CREDITS.md). A master is the source's own file, untouched, where
// that is 3840 px or less on its long side; the three larger (BepiColombo,
// Psyche, Roman) are kept at 3840 px. Licences were read from each file's own
// page on 13 and 14 December 2026.
//
// Each picture: name (its files in img/), caption (one sentence: what, where,
// when), alt (what the picture shows), by, licence, source, and its focal
// point fx, fy (0 to 1, from the left and the top), which every crop keeps.

import { SIZES } from './img/sizes.js';

const PD_NASA = { text: 'public domain', link: 'https://www.nasa.gov/nasa-brand-center/images-and-media/' };
const commons = (file) => `https://commons.wikimedia.org/wiki/File:${file}`;
const pic = (p) => ({ ...p, ...SIZES[p.name] });

// one for each complex, by DSN Now's site name: a portrait of the place, 3:2
export const SITES = {
  gdscc: pic({
    name: 'goldstone', fx: 0.5, fy: 0.36,
    caption: 'DSS 14, the 70 m antenna at Goldstone, Mojave Desert, California.',
    alt: 'A white 70-metre dish seen from below, its feed cone at the centre, against a blue sky with cloud.',
    by: 'NASA/JPL', licence: PD_NASA, source: commons('70_m_Antenna_in_Goldstone.jpg'),
  }),
  mdscc: pic({
    name: 'madrid', fx: 0.44, fy: 0.42,
    caption: 'The gate at Robledo de Chavela, DSS 63 behind, July 2005.',
    alt: 'A large dish rising above trees behind a stone sign at the entrance of the Madrid complex.',
    by: 'Héctor Blanco de Frutos', licence: { text: 'CC BY 2.5, resized and cropped', link: 'https://creativecommons.org/licenses/by/2.5/' },
    source: commons('Madrid_Deep_Space_Network_Complex.jpg'),
  }),
  cdscc: pic({
    name: 'canberra', fx: 0.5, fy: 0.5,
    caption: 'The Canberra complex at Tidbinbilla from the air, April 2010.',
    alt: 'An aerial view of dry hills with several white dishes and low buildings among trees.',
    by: 'Robert Kerton, CSIRO', licence: { text: 'CC BY 3.0, resized and cropped', link: 'https://creativecommons.org/licenses/by/3.0/' },
    source: commons('CSIRO_ScienceImage_11042_Aerial_view_of_the_Canberra_Deep_Space_Communication_Complex.jpg'),
  }),
};

// one for each spacecraft we have a reusable photograph of, by NAIF id: a
// portrait of the craft, 4:5 in the inspector at desk and 3:2 on a phone. Every
// one was taken on the ground before launch: none of these craft has been
// photographed where it is now.
const VOYAGER = pic({
  name: 'voyager', fx: 0.5, fy: 0.45,
  caption: 'A Voyager spacecraft in testing at JPL, November 1976 (which of the two is not recorded).',
  alt: 'A spacecraft with a large white dish antenna on top, standing in a test bay with engineers in white coats around it.',
  by: 'John Gregoire, NASA/JPL', licence: PD_NASA, source: commons('Voyager_testing_at_JPL.jpg'),
});
const STEREO = pic({
  name: 'stereo', fx: 0.5, fy: 0.45,
  caption: 'Both STEREO observatories at Astrotech, Titusville, Florida, 11 August 2006.',
  alt: 'Two box-shaped spacecraft stacked in a clean room, wrapped in silver and black insulation, a technician in a white suit beside them.',
  by: 'NASA/George Shelton', licence: PD_NASA,
  source: commons('STEREO_spacecraft_in_launch_prep_at_Astrotech_Space_Operations_(KSC-06PD-1861).jpg'),
});
export const CRAFT = {
  '-61': pic({
    name: 'juno', fx: 0.5, fy: 0.3,
    caption: 'Juno on its rotation stand at Astrotech, Titusville, Florida, 19 April 2011.',
    alt: 'A box-shaped spacecraft on a test stand in a clean room, cables and equipment on the floor.',
    by: 'NASA/Jack Pfaller', licence: PD_NASA, source: commons('Juno_on_the_rotation_stand.jpg'),
  }),
  '-49': pic({
    name: 'lucy', fx: 0.55, fy: 0.45,
    caption: 'Lucy in its clamp-band shock test, Lockheed Martin, Littleton, Colorado, March 2021.',
    alt: 'A tall spacecraft wrapped in gold and black foil, mounted on a test fixture.',
    by: 'NASA', licence: PD_NASA, source: commons('Spacecraft-lucy_clamp_shock_check_1-cropped.jpg'),
  }),
  '-255': pic({
    name: 'psyche', fx: 0.45, fy: 0.5,
    caption: 'Psyche in a clean room at JPL, 18 August 2021.',
    alt: 'A spacecraft body on a stand with a long black boom, an American flag and the JPL logo on the wall behind.',
    by: 'NASA/JPL-Caltech', licence: PD_NASA, source: commons('Spacecraft_Psyche--One-Year-Until-Launch-PIA24787-cropped.jpg'),
  }),
  '-121': pic({
    name: 'bepicolombo', fx: 0.55, fy: 0.45,
    caption: 'The BepiColombo stack in ESA’s acoustic test chamber, ESTEC, Noordwijk, June 2017.',
    alt: 'A tall stacked spacecraft in silver foil inside a large white chamber, with microphones on stands around it.',
    by: 'ESA', licence: { text: 'CC BY-SA 3.0 IGO, resized and cropped; shared under the same licence', link: 'https://creativecommons.org/licenses/by-sa/3.0/igo/' },
    source: commons('BepiColombo_acoustic_test.jpg'),
  }),
  '-21': pic({
    name: 'soho', fx: 0.5, fy: 0.5,
    caption: 'SOHO fuelled and ready to be enclosed in its fairing, November 1995.',
    alt: 'A spacecraft with gold instruments and dark solar panels between the two open halves of a rocket fairing, technicians beside it.',
    by: 'NASA', licence: PD_NASA, source: commons('SOHO_ready_for_encapsulation.jpg'),
  }),
  '-31': VOYAGER,
  '-32': VOYAGER,
  '-53': pic({
    name: 'odyssey', fx: 0.5, fy: 0.45,
    caption: '2001 Mars Odyssey being enclosed in its Delta II fairing, Cape Canaveral, 2 April 2001.',
    alt: 'A spacecraft in gold foil on top of a rocket stage, half enclosed by a fairing, workers on the platforms.',
    by: 'NASA/KSC', licence: PD_NASA,
    source: commons('2001_Mars_Odyssey_being_encapsulated_in_Delta_II_rocket_fairing_(KSC-01PP-0699).jpg'),
  }),
  '-74': pic({
    name: 'mro', fx: 0.5, fy: 0.4,
    caption: 'Mars Reconnaissance Orbiter fully assembled at Kennedy, 25 July 2005.',
    alt: 'A spacecraft with a large dark dish and gold foil on a stand in a clean room, a technician below.',
    by: 'NASA/KSC', licence: PD_NASA, source: commons('Mars_Reconnaissance_Orbiter_fully_assembled.jpg'),
  }),
  '-234': STEREO,
  '-235': STEREO,
  '-211': pic({
    name: 'roman', fx: 0.5, fy: 0.35,
    caption: 'The Nancy Grace Roman Space Telescope fully assembled at Goddard, November 2025.',
    alt: 'A tall telescope with dark solar panel wings in a large clean room, two people in white suits looking at it.',
    by: 'NASA/Jolearra Tshiteya', licence: PD_NASA,
    source: 'https://www.nasa.gov/image-article/nasas-nancy-grace-roman-space-telescope-completed/',
  }),
};

// where a craft has no photograph here, and why
export const NO_PHOTO = {
  '-155': 'No reusable photograph of Danuri (KPLO) was found: the one openly licensed picture is a rendering, not a photograph.',
};
