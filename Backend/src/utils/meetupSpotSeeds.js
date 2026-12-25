/**
 * Built-in safe meetup spots across Kathmandu Valley, grouped by area.
 * Coordinates are approximate (to roughly 100 m); admins should check each pin on the map.
 * [seedKey, name, area, district, address, type, lat, lng, hours, open24h, adminRating]
 */
const ROWS = [
  // Kathmandu: city core
  ['hanuman-dhoka-police', 'Metropolitan Police Range, Hanuman Dhoka', 'New Road & Basantapur', 'Kathmandu', 'Hanuman Dhoka, Basantapur', 'police', 27.7046, 85.3074, '', true, 5],
  ['bishal-bazar', 'Bishal Bazar', 'New Road & Basantapur', 'Kathmandu', 'New Road', 'mall', 27.7036, 85.3107, '10 AM – 8 PM', false, 4],
  ['basantapur-square', 'Basantapur Durbar Square', 'New Road & Basantapur', 'Kathmandu', 'Basantapur', 'public', 27.7042, 85.3068, '', false, 4],
  ['civil-mall', 'Civil Mall', 'Sundhara', 'Kathmandu', 'Sundhara', 'mall', 27.6996, 85.3127, '10 AM – 8 PM', false, 5],
  ['dharahara', 'Dharahara Tower Plaza', 'Sundhara', 'Kathmandu', 'Sundhara', 'public', 27.7004, 85.3118, '8 AM – 8 PM', false, 4],
  ['tourist-police', 'Tourist Police Office', 'Ratna Park & Bhrikutimandap', 'Kathmandu', 'Bhrikutimandap', 'police', 27.7017, 85.3168, '', true, 5],
  ['ratna-park', 'Ratna Park Main Gate', 'Ratna Park & Bhrikutimandap', 'Kathmandu', 'Ratna Park', 'public', 27.7065, 85.315, '', false, 3],
  ['dasharath-stadium', 'Dasharath Stadium Main Gate', 'Tripureshwor', 'Kathmandu', 'Tripureshwor', 'public', 27.6946, 85.315, '', false, 4],
  ['sherpa-mall', 'Sherpa Mall', 'Durbar Marg', 'Kathmandu', 'Durbar Marg', 'mall', 27.7117, 85.3172, '10 AM – 8 PM', false, 5],
  ['narayanhiti-gate', 'Narayanhiti Palace Museum Gate', 'Durbar Marg', 'Kathmandu', 'Durbar Marg', 'public', 27.715, 85.3181, '', false, 4],
  ['city-center', 'City Center Mall', 'Kamalpokhari', 'Kathmandu', 'Kamalpokhari', 'mall', 27.7097, 85.3248, '10 AM – 8 PM', false, 4],
  // Kathmandu: north
  ['thamel-chowk', 'Thamel Chowk', 'Thamel', 'Kathmandu', 'Thamel', 'public', 27.7153, 85.3122, '', false, 4],
  ['chhaya-center', 'Chhaya Center', 'Thamel', 'Kathmandu', 'Thamel', 'mall', 27.7163, 85.3101, '10 AM – 9 PM', false, 4],
  ['police-hq', 'Nepal Police Headquarters', 'Naxal', 'Kathmandu', 'Naxal', 'police', 27.714, 85.3258, '', true, 5],
  ['bhatbhateni-naxal', 'Bhatbhateni Supermarket', 'Naxal', 'Kathmandu', 'Bhatbhateni, Naxal', 'supermarket', 27.7215, 85.3297, '7 AM – 9 PM', false, 5],
  ['bhatbhateni-maharajgunj', 'Bhatbhateni Supermarket', 'Maharajgunj', 'Kathmandu', 'Maharajgunj', 'supermarket', 27.7365, 85.3318, '7 AM – 9 PM', false, 5],
  ['balaju-chowk', 'Balaju Chowk', 'Balaju', 'Kathmandu', 'Balaju', 'public', 27.7275, 85.3048, '', false, 3],
  ['balaju-park', 'Balaju Water Garden Gate', 'Balaju', 'Kathmandu', 'Balaju', 'public', 27.7347, 85.303, '8 AM – 6 PM', false, 4],
  ['new-bus-park', 'New Bus Park Main Gate', 'Gongabu', 'Kathmandu', 'Gongabu', 'public', 27.7355, 85.3112, '', false, 3],
  ['budhanilkantha-temple', 'Budhanilkantha Temple Entrance', 'Budhanilkantha', 'Kathmandu', 'Budhanilkantha', 'public', 27.7653, 85.3653, '5 AM – 7 PM', false, 4],
  // Kathmandu: east
  ['chabahil-chowk', 'Chabahil Chowk', 'Chabahil', 'Kathmandu', 'Chabahil', 'public', 27.717, 85.3462, '', false, 3],
  ['chabahil-police', 'Metropolitan Police Circle, Chabahil', 'Chabahil', 'Kathmandu', 'Chabahil', 'police', 27.7175, 85.3455, '', true, 5],
  ['boudha-gate', 'Boudhanath Stupa Main Gate', 'Boudha', 'Kathmandu', 'Boudha', 'public', 27.7208, 85.3618, '', false, 4],
  ['eyeplex-mall', 'Eyeplex Mall', 'Baneshwor', 'Kathmandu', 'New Baneshwor', 'mall', 27.6903, 85.3351, '10 AM – 8 PM', false, 4],
  ['baneshwor-chowk', 'New Baneshwor Chowk', 'Baneshwor', 'Kathmandu', 'New Baneshwor', 'public', 27.6893, 85.3363, '', false, 3],
  ['baneshwor-police', 'Metropolitan Police Circle, Baneshwor', 'Baneshwor', 'Kathmandu', 'New Baneshwor', 'police', 27.688, 85.3368, '', true, 5],
  ['tinkune-park', 'Tinkune Peace Garden', 'Tinkune', 'Kathmandu', 'Tinkune', 'public', 27.6857, 85.3462, '7 AM – 6 PM', false, 4],
  ['bhatbhateni-koteshwor', 'Bhatbhateni Supermarket', 'Koteshwor', 'Kathmandu', 'Koteshwor', 'supermarket', 27.6788, 85.3496, '7 AM – 9 PM', false, 5],
  ['koteshwor-police', 'Metropolitan Police Circle, Koteshwor', 'Koteshwor', 'Kathmandu', 'Koteshwor', 'police', 27.6775, 85.3489, '', true, 5],
  // Kathmandu: west
  ['kalanki-chowk', 'Kalanki Chowk', 'Kalanki', 'Kathmandu', 'Kalanki', 'public', 27.6935, 85.2818, '', false, 3],
  ['kalanki-police', 'Metropolitan Police Circle, Kalanki', 'Kalanki', 'Kathmandu', 'Kalanki', 'police', 27.694, 85.2825, '', true, 5],
  ['tu-gate', 'Tribhuvan University Main Gate', 'Kirtipur', 'Kathmandu', 'Kirtipur', 'public', 27.6823, 85.2884, '', false, 4],
  // Lalitpur
  ['labim-mall', 'Labim Mall', 'Pulchowk', 'Lalitpur', 'Pulchowk', 'mall', 27.6779, 85.317, '10 AM – 8 PM', false, 5],
  ['jawalakhel-chowk', 'Jawalakhel Chowk', 'Jawalakhel', 'Lalitpur', 'Jawalakhel', 'public', 27.6727, 85.3141, '', false, 4],
  ['lalitpur-police', 'Metropolitan Police Range, Lalitpur', 'Jawalakhel', 'Lalitpur', 'Jawalakhel', 'police', 27.6735, 85.3135, '', true, 5],
  ['patan-durbar', 'Patan Durbar Square', 'Patan', 'Lalitpur', 'Mangal Bazar', 'public', 27.6727, 85.3253, '', false, 4],
  ['lagankhel-buspark', 'Lagankhel Bus Park', 'Lagankhel', 'Lalitpur', 'Lagankhel', 'public', 27.667, 85.3226, '', false, 3],
  ['satdobato-chowk', 'Satdobato Chowk', 'Satdobato', 'Lalitpur', 'Satdobato', 'public', 27.6588, 85.3246, '', false, 3],
  // Bhaktapur
  ['bkt-durbar', 'Bhaktapur Durbar Square Main Gate', 'Bhaktapur Durbar Square', 'Bhaktapur', 'Bhaktapur', 'public', 27.6722, 85.4281, '', false, 4],
  ['bkt-police', 'District Police Office, Bhaktapur', 'Bhaktapur Durbar Square', 'Bhaktapur', 'Bhaktapur', 'police', 27.6733, 85.4238, '', true, 5],
  ['suryabinayak-chowk', 'Suryabinayak Chowk', 'Suryabinayak', 'Bhaktapur', 'Suryabinayak', 'public', 27.6643, 85.4268, '', false, 3],
  ['sallaghari', 'Sallaghari Bus Stop', 'Sallaghari', 'Bhaktapur', 'Sallaghari', 'public', 27.6743, 85.4128, '', false, 3],
  ['thimi-chowk', 'Madhyapur Thimi Chowk', 'Thimi', 'Bhaktapur', 'Araniko Highway, Thimi', 'public', 27.6805, 85.388, '', false, 3],
];

const SEED_SPOTS = ROWS.map(([seedKey, name, area, district, address, type, lat, lng, hours, open24h, adminRating]) => ({
  seedKey,
  name,
  area,
  district,
  address,
  type,
  lat,
  lng,
  hours,
  open24h,
  adminRating,
}));

module.exports = { SEED_SPOTS };
