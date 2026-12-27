// Everything you are likely to change lives in this file.
// Anything left as null or '' shows on the site as a clearly marked placeholder.

export const site = {
  // While true, a banner says this is a preview and search engines are asked to skip it.
  // Set to false once the real details below are filled in.
  preview: true,

  artist: 'Ella Darcy',
  instagram: 'ellas_art___', // handle without the @
  email: '', // shown on the privacy page so customers can ask about their data
  photoRetention: '', // e.g. 'Photos are deleted three months after your portrait is posted.'
  turnaround: '', // e.g. '3 to 4 weeks'
  delivery: '', // e.g. 'Free delivery in Ireland, €10 elsewhere in Europe'

  // Set to false when fully booked. The form is replaced by a message.
  ordersOpen: true,
};

export const depositShare = 0.5;

// prices: euro, by number of pets in the portrait.
// depositLinks: Stripe payment links for the deposit on each price, also by number of pets.
// See "Taking payment" in README.md.
export const sizes = [
  {
    id: 'a5',
    name: 'A5',
    dimensions: '15 × 21 cm',
    prices: { 1: null, 2: null, 3: null },
    depositLinks: { 1: '', 2: '', 3: '' },
  },
  {
    id: 'a4',
    name: 'A4',
    dimensions: '21 × 30 cm',
    prices: { 1: null, 2: null, 3: null },
    depositLinks: { 1: '', 2: '', 3: '' },
  },
  {
    id: 'a3',
    name: 'A3',
    dimensions: '30 × 42 cm',
    prices: { 1: null, 2: null, 3: null },
    depositLinks: { 1: '', 2: '', 3: '' },
  },
];

// The photo and finished portrait compared at the top of the page.
// Put both files in public/gallery/, cropped to the same shape (4:5 works best).
export const comparison = {
  photo: '', // e.g. 'biscuit-photo.jpg'
  portrait: '', // e.g. 'biscuit-portrait.jpg'
  petName: '',
};

// Finished portraits. Put the files in public/gallery/.
// e.g. { file: 'biscuit.jpg', alt: 'Portrait of Biscuit, a brown spaniel', caption: 'Biscuit' }
export const gallery = [];
