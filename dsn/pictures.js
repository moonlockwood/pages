// pictures.js: the photographs this page shows, each downloaded once, resized
// to 800 px on its long side and committed under img/. Each says what it shows,
// who made it, its licence and where it came from. Licences were read from each
// file's own page on 13 December 2026.

const PD_NASA = { text: 'public domain (NASA media guidelines)', link: 'https://www.nasa.gov/nasa-brand-center/images-and-media/' };
const commons = (file) => `https://commons.wikimedia.org/wiki/File:${file}`;

// one for each complex, by DSN Now's site name
export const SITES = {
  gdscc: {
    src: 'img/goldstone.jpg',
    what: 'The 70 m antenna at Goldstone, DSS-14, in the Mojave Desert, California',
    by: 'NASA/JPL, from the DSN’s own gallery',
    licence: PD_NASA,
    source: commons('70_m_Antenna_in_Goldstone.jpg'),
  },
  mdscc: {
    src: 'img/madrid.jpg',
    what: 'The gate of the Madrid complex at Robledo de Chavela, the 70 m antenna DSS-63 behind, July 2005',
    by: 'Héctor Blanco de Frutos',
    licence: { text: 'CC BY 2.5, resized', link: 'https://creativecommons.org/licenses/by/2.5/' },
    source: commons('Madrid_Deep_Space_Network_Complex.jpg'),
  },
  cdscc: {
    src: 'img/canberra.jpg',
    what: 'The Canberra complex at Tidbinbilla from the air, April 2010',
    by: 'Robert Kerton, CSIRO',
    licence: { text: 'CC BY 3.0, resized', link: 'https://creativecommons.org/licenses/by/3.0/' },
    source: commons('CSIRO_ScienceImage_11042_Aerial_view_of_the_Canberra_Deep_Space_Communication_Complex.jpg'),
  },
};

// one for each spacecraft we have a reusable photograph of, by NAIF id.
// Every one is a photograph taken on the ground before launch: none of these
// craft has been photographed where it is now.
const VOYAGER = {
  src: 'img/voyager.jpg',
  what: 'A Voyager spacecraft in testing at JPL, November 1976 (which of the two is not recorded)',
  by: 'John Gregoire, NASA/JPL',
  licence: PD_NASA,
  source: commons('Voyager_testing_at_JPL.jpg'),
};
const STEREO = {
  src: 'img/stereo.jpg',
  what: 'Both STEREO observatories, A and B, at Astrotech, Titusville, Florida, 11 August 2006',
  by: 'NASA/George Shelton',
  licence: PD_NASA,
  source: commons('STEREO_spacecraft_in_launch_prep_at_Astrotech_Space_Operations_(KSC-06PD-1861).jpg'),
};
export const CRAFT = {
  '-61': {
    src: 'img/juno.jpg',
    what: 'Juno on its rotation stand at Astrotech, Titusville, Florida, 19 April 2011',
    by: 'NASA/Jack Pfaller',
    licence: PD_NASA,
    source: commons('Juno_on_the_rotation_stand.jpg'),
  },
  '-49': {
    src: 'img/lucy.jpg',
    what: 'Lucy in its clamp-band shock test at Lockheed Martin, Littleton, Colorado, March 2021',
    by: 'NASA',
    licence: PD_NASA,
    source: commons('Spacecraft-lucy_clamp_shock_check_1-cropped.jpg'),
  },
  '-255': {
    src: 'img/psyche.jpg',
    what: 'Psyche in a clean room at JPL, 18 August 2021 (PIA24787)',
    by: 'NASA/JPL-Caltech',
    licence: PD_NASA,
    source: commons('Spacecraft_Psyche--One-Year-Until-Launch-PIA24787-cropped.jpg'),
  },
  '-121': {
    src: 'img/bepicolombo.jpg',
    what: 'The BepiColombo stack in ESA’s acoustic test chamber, ESTEC, Noordwijk, June 2017',
    by: 'ESA',
    licence: { text: 'CC BY-SA 3.0 IGO, resized; this copy is under the same licence', link: 'https://creativecommons.org/licenses/by-sa/3.0/igo/' },
    source: commons('BepiColombo_acoustic_test.jpg'),
  },
  '-21': {
    src: 'img/soho.jpg',
    what: 'SOHO fuelled and ready to be enclosed in its fairing, November 1995',
    by: 'NASA',
    licence: PD_NASA,
    source: commons('SOHO_ready_for_encapsulation.jpg'),
  },
  '-31': VOYAGER,
  '-32': VOYAGER,
  '-53': {
    src: 'img/odyssey.jpg',
    what: '2001 Mars Odyssey being enclosed in its Delta II fairing, Cape Canaveral, 2 April 2001',
    by: 'NASA/KSC',
    licence: PD_NASA,
    source: commons('2001_Mars_Odyssey_being_encapsulated_in_Delta_II_rocket_fairing_(KSC-01PP-0699).jpg'),
  },
  '-74': {
    src: 'img/mro.jpg',
    what: 'Mars Reconnaissance Orbiter fully assembled at Kennedy, 25 July 2005',
    by: 'NASA/KSC',
    licence: PD_NASA,
    source: commons('Mars_Reconnaissance_Orbiter_fully_assembled.jpg'),
  },
  '-234': STEREO,
  '-235': STEREO,
  '-211': {
    src: 'img/roman.jpg',
    what: 'The Nancy Grace Roman Space Telescope fully assembled at Goddard, November 2025',
    by: 'NASA/Jolearra Tshiteya',
    licence: PD_NASA,
    source: 'https://www.nasa.gov/image-article/nasas-nancy-grace-roman-space-telescope-completed/',
  },
};

// why a craft is drawn rather than photographed, where we looked and found nothing reusable
export const NO_PHOTO = {
  '-155': 'No reusable photograph of Danuri (KPLO) was found: the one openly licensed picture is a rendering, not a photograph.',
};
