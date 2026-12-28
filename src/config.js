// Everything you are likely to change lives in this file.
// Anything left as null or '' shows on the site as a clearly marked placeholder.

export const site = {
  // While true, a banner says this is a preview and search engines are asked to skip it.
  // Set to false once the real details below are filled in.
  preview: false,

  name: 'Ella’s Art', // the business name, shown in the header and footer
  artist: 'Ella', // used in sentences, such as "Ella does the rest"

  // While true, the sizes and prices below are marked on the site as samples. Set to false once they are agreed.
  samplePrices: false,
  instagram: 'ellas_art___', // handle without the @
  email: 'hello@elladarcy.art', // shown on invoices, and on the privacy page so customers can ask about their data
  website: 'elladarcy.art', // shown at the foot of invoices
  photoRetention: 'Your pet photos are deleted three months after your order is finished.', // e.g. 'Photos are deleted three months after your portrait is posted.'
  turnaround: 'about a week', // e.g. '3 to 4 weeks'
  delivery: 'Delivery is extra and depends on where it is going. It is added to your invoice.', // e.g. 'Free delivery in Ireland, €10 elsewhere in Europe'

  // Set to false when fully booked. The form is replaced by a message.
  ordersOpen: true,
};

export const depositShare = 0.5;

// prices: euro, by number of pets in the portrait.
// depositLinks: optional card payment links for the deposit on each price, also by number of pets.
// Leave them empty when customers pay from the details on their invoice.
// See "Taking payment" in README.md.
export const sizes = [
  {
    id: 'small',
    name: 'Small',
    dimensions: '15 × 15 cm',
    prices: { 1: 60, 2: 80, 3: 100 },
    depositLinks: { 1: '', 2: '', 3: '' },
  },
  {
    id: 'medium',
    name: 'Medium',
    dimensions: '20 × 20 cm',
    prices: { 1: 90, 2: 120, 3: 150 },
    depositLinks: { 1: '', 2: '', 3: '' },
  },
  {
    id: 'large',
    name: 'Large',
    dimensions: '30 × 30 cm',
    prices: { 1: 140, 2: 190, 3: 240 },
    depositLinks: { 1: '', 2: '', 3: '' },
  },
];

// The photo and finished portrait compared at the top of the page.
// Put both files in public/gallery/, cropped to the same shape (4:5 works best).
export const comparison = {
  photo: 'terrier-photo.jpg', // the owner agreed to this photo being shown
  portrait: 'terrier-lilac.jpg',
  petName: '', // e.g. 'Biscuit'
};

// Finished portraits. Put the files in public/gallery/.
// e.g. { file: 'biscuit.jpg', alt: 'Portrait of Biscuit, a brown spaniel', caption: 'Biscuit' }
export const gallery = [
  { file: 'spaniel.jpg', alt: 'Portrait of a brown and white spaniel on a grey background', caption: '' },
  { file: 'schnauzer-pink.jpg', alt: 'Portrait of a grey schnauzer with its tongue out, on a pink background', caption: '' },
  { file: 'terrier-bobble-hat.jpg', alt: 'Portrait of a terrier wearing a red bobble hat', caption: '' },
  { file: 'collie-green.jpg', alt: 'Portrait of a smiling black and white collie on a green background', caption: '' },
  { file: 'labrador-blue.jpg', alt: 'Portrait of a golden labrador on a pale blue background', caption: '' },
  { file: 'terrier-grey.jpg', alt: 'Portrait of a terrier with big ears on a grey background', caption: '' },
];
