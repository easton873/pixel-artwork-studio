const hex = (s) => s.split(' ').map((c) => '#' + c);

export const PALETTES = {
  'PICO-8': hex('000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8 ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa'),
  'Sweetie 16': hex('1a1c2c 5d275d b13e53 ef7d57 ffcd75 a7f070 38b764 257179 29366f 3b5dc9 41a6f6 73eff7 f4f4f4 94b0c2 566c86 333c57'),
  'DawnBringer 32': hex('000000 222034 45283c 663931 8f563b df7126 d9a066 eec39a fbf236 99e550 6abe30 37946e 4b692f 524b24 323c39 3f3f74 306082 5b6ee1 639bff 5fcde4 cbdbfc ffffff 9badb7 847e87 696a6a 595652 76428a ac3232 d95763 d77bba 8f974a 8a6f30'),
  'Game Boy': hex('0f380f 306230 8bac0f 9bbc0f'),
  Grayscale: hex('000000 242424 494949 6d6d6d 929292 b6b6b6 dbdbdb ffffff'),
};
