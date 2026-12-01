// Business-type presets. Picking a type in the admin copies its chips into
// the stand, where they can be edited freely. The type also tells the AI what
// kind of business it is writing for and which details it must never invent.
//
// chip: { id, label, say }  label = what the chip shows,
//                           say   = how it reads inside a sentence.

const c = (id, label, say) => ({ id, label, say });

export const TYPES = {
  restaurant: {
    label: 'Restaurant / café',
    noun: 'restaurant or café',
    avoid: 'dishes or drinks that are not listed, taste details, spice, portion sizes, prices, the menu',
    chips: [
      c('tasty', 'Tasty food', 'the food was tasty'),
      c('hot-fresh', 'Hot & fresh food', 'the food came out hot and fresh'),
      c('portions', 'Good portions', 'portions were generous'),
      c('drinks', 'Great drinks', 'the drinks were great'),
      c('friendly', 'Friendly staff', 'the staff were friendly'),
      c('quick', 'Quick service', 'service was quick'),
      c('ambience', 'Nice ambience', 'the ambience was nice'),
      c('clean', 'Clean', 'the place was clean'),
      c('family', 'Good for families', 'it’s a good place to come with family'),
      c('value', 'Value for money', 'it’s good value for money'),
    ],
    improve: [
      c('slow', 'Slow service', 'service was a bit slow'),
      c('pricey', 'A bit pricey', 'it’s a little on the pricey side'),
      c('noisy', 'Too noisy', 'it got quite noisy'),
      c('cold', 'Food was cold', 'some of the food was cold'),
      c('wait', 'Long wait for a table', 'we had a long wait for a table'),
    ],
    example: {
      feel: 'good',
      liked: ['the paneer tikka was tasty', 'service was quick'],
      improve: ['parking was hard to find'],
      review: 'Good experience here overall. The paneer tikka was tasty and service was quick. Parking was a bit hard to find, but I’d still happily come back.',
    },
  },

  salon: {
    label: 'Salon / spa',
    noun: 'salon or spa',
    avoid: 'product brands, stylist names, prices, how long results will last',
    chips: [
      c('haircut', 'Great haircut', 'my haircut came out great'),
      c('listened', 'Listened to me', 'they listened to what I wanted'),
      c('skilled', 'Skilled staff', 'the staff were skilled'),
      c('friendly', 'Friendly staff', 'the staff were friendly'),
      c('relaxing', 'Relaxing', 'it was really relaxing'),
      c('hygienic', 'Clean & hygienic', 'the place was clean and hygienic'),
      c('on-time', 'On time', 'they took me on time'),
      c('booking', 'Easy booking', 'booking was easy'),
      c('value', 'Value for money', 'it’s good value for money'),
    ],
    improve: [
      c('wait', 'Long wait', 'I had to wait a while'),
      c('pricey', 'A bit pricey', 'it’s a little pricey'),
      c('rushed', 'Felt rushed', 'it felt a bit rushed'),
      c('not-asked', 'Not what I asked for', 'the result wasn’t quite what I asked for'),
    ],
    example: {
      feel: 'loved',
      liked: ['my haircut came out great', 'they listened to what I wanted'],
      improve: [],
      review: 'Really happy with my visit. My haircut came out great and they actually listened to what I wanted. I’ll definitely be back.',
    },
  },

  gym: {
    label: 'Gym / fitness',
    noun: 'gym or fitness studio',
    avoid: 'weight loss or fitness results, trainer names, prices, membership terms',
    chips: [
      c('equipment', 'Good equipment', 'the equipment is good'),
      c('maintained', 'Well maintained', 'everything is well maintained'),
      c('trainers', 'Helpful trainers', 'the trainers are helpful'),
      c('classes', 'Good classes', 'the classes are good'),
      c('clean', 'Clean', 'the place is clean'),
      c('not-crowded', 'Not crowded', 'it’s not too crowded'),
      c('friendly', 'Friendly staff', 'the staff are friendly'),
      c('timings', 'Good timings', 'the timings are convenient'),
      c('vibe', 'Great vibe', 'the vibe is great'),
      c('value', 'Value for money', 'it’s good value for money'),
    ],
    improve: [
      c('crowded', 'Crowded at peak hours', 'it gets crowded at peak hours'),
      c('broken', 'Some equipment broken', 'some equipment needs repair'),
      c('pricey', 'A bit pricey', 'it’s a little pricey'),
      c('changing', 'Changing rooms need work', 'the changing rooms could be cleaner'),
    ],
    example: {
      feel: 'good',
      liked: ['the trainers are helpful', 'the equipment is good'],
      improve: ['it gets crowded at peak hours'],
      review: 'Good gym overall. The trainers are helpful and the equipment is good. It does get crowded at peak hours, but I’m happy here.',
    },
  },

  clinic: {
    label: 'Clinic / dental',
    noun: 'clinic',
    avoid: 'diagnoses, treatments, medical results or cures, medicine names, doctor names, prices. Never make any medical claim',
    chips: [
      c('explained', 'Explained clearly', 'the doctor explained things clearly'),
      c('caring', 'Caring staff', 'the staff were caring'),
      c('short-wait', 'Short wait', 'I didn’t have to wait long'),
      c('clean', 'Clean', 'the clinic was clean'),
      c('appointments', 'Easy appointments', 'getting an appointment was easy'),
      c('comfortable', 'Felt comfortable', 'I felt comfortable'),
      c('reception', 'Friendly reception', 'the reception staff were friendly'),
      c('on-time', 'Seen on time', 'they saw me on time'),
    ],
    improve: [
      c('wait', 'Long wait', 'I had to wait a long time'),
      c('hard-booking', 'Hard to get appointment', 'it was hard to get an appointment'),
      c('pricey', 'A bit expensive', 'it felt a bit expensive'),
      c('rushed', 'Rushed consultation', 'the consultation felt rushed'),
    ],
    example: {
      feel: 'good',
      liked: ['the doctor explained things clearly', 'the clinic was clean'],
      improve: ['I had to wait a long time'],
      review: 'Good experience overall. The doctor explained things clearly and the clinic was clean. I had to wait a long time, but the visit itself was good.',
    },
  },

  hotel: {
    label: 'Hotel / homestay',
    noun: 'hotel or homestay',
    avoid: 'room numbers, staff names, prices, amenities that are not listed',
    chips: [
      c('clean-room', 'Clean room', 'the room was clean'),
      c('bed', 'Comfortable bed', 'the bed was comfortable'),
      c('location', 'Great location', 'the location is great'),
      c('breakfast', 'Good breakfast', 'breakfast was good'),
      c('friendly', 'Friendly staff', 'the staff were friendly'),
      c('front-desk', 'Helpful front desk', 'the front desk was helpful'),
      c('check-in', 'Quick check-in', 'check-in was quick'),
      c('quiet', 'Quiet', 'it was nice and quiet'),
      c('view', 'Nice view', 'the view was nice'),
      c('value', 'Value for money', 'it’s good value for money'),
    ],
    improve: [
      c('noisy', 'Noisy', 'it was a bit noisy'),
      c('wifi', 'Slow wifi', 'the wifi was slow'),
      c('upkeep', 'Room needs upkeep', 'the room could use some upkeep'),
      c('slow-check-in', 'Slow check-in', 'check-in was slow'),
      c('pricey', 'A bit pricey', 'it’s a little pricey'),
    ],
    example: {
      feel: 'loved',
      liked: ['the room was clean', 'the location is great'],
      improve: [],
      review: 'Loved our stay. The room was clean and the location is great. Would happily stay here again.',
    },
  },

  retail: {
    label: 'Shop / store',
    noun: 'shop',
    avoid: 'products or brands that are not listed, prices, discounts that are not listed',
    chips: [
      c('selection', 'Good selection', 'they have a good selection'),
      c('helpful', 'Helpful staff', 'the staff were helpful'),
      c('quality', 'Good quality', 'the quality is good'),
      c('fair-prices', 'Fair prices', 'prices are fair'),
      c('billing', 'Quick billing', 'billing was quick'),
      c('easy-find', 'Easy to find things', 'it’s easy to find things'),
      c('tidy', 'Clean & tidy', 'the store is clean and tidy'),
      c('offers', 'Good offers', 'they had good offers'),
      c('friendly', 'Friendly staff', 'the staff were friendly'),
    ],
    improve: [
      c('queue', 'Long billing queue', 'the billing queue was long'),
      c('stock', 'Items out of stock', 'some items were out of stock'),
      c('pricey', 'A bit pricey', 'it’s a little pricey'),
      c('no-help', 'Hard to find help', 'it was hard to find someone to help'),
    ],
    example: {
      feel: 'good',
      liked: ['the staff were helpful', 'they have a good selection'],
      improve: ['the billing queue was long'],
      review: 'Good shopping experience. The staff were helpful and they have a good selection. The billing queue was long, but overall I’m happy.',
    },
  },

  auto: {
    label: 'Car / bike service',
    noun: 'vehicle service centre',
    avoid: 'parts, brands, prices, mechanic names, technical details that are not listed',
    chips: [
      c('quality', 'Quality work', 'the work was done well'),
      c('on-time', 'Done on time', 'the work was done on time'),
      c('explained', 'Explained the work', 'they explained the work clearly'),
      c('honest', 'Honest advice', 'they were honest about what was needed'),
      c('fair-price', 'Fair pricing', 'the pricing was fair'),
      c('friendly', 'Friendly staff', 'the staff were friendly'),
      c('quick', 'Quick service', 'service was quick'),
      c('clean-return', 'Returned clean', 'the vehicle came back clean'),
      c('booking', 'Easy booking', 'booking was easy'),
    ],
    improve: [
      c('late', 'Took longer than promised', 'it took longer than promised'),
      c('pricey', 'A bit pricey', 'it’s a little pricey'),
      c('updates', 'Few progress updates', 'updates on progress were slow'),
      c('not-fixed', 'Issue not fully fixed', 'the issue wasn’t fully fixed'),
    ],
    example: {
      feel: 'good',
      liked: ['the work was done well', 'they explained the work clearly'],
      improve: ['it took longer than promised'],
      review: 'Good service overall. The work was done well and they explained the work clearly. It took longer than promised, but I’d come back.',
    },
  },

  other: {
    label: 'Other business',
    noun: 'local business',
    avoid: 'names, prices and details that are not listed',
    chips: [
      c('friendly', 'Friendly staff', 'the staff were friendly'),
      c('helpful', 'Helpful', 'they were really helpful'),
      c('professional', 'Professional', 'they were professional'),
      c('quick', 'Quick service', 'service was quick'),
      c('quality', 'Good quality', 'the quality is good'),
      c('clean', 'Clean', 'the place was clean'),
      c('easy', 'Easy to reach', 'it’s easy to reach'),
      c('value', 'Value for money', 'it’s good value for money'),
    ],
    improve: [
      c('wait', 'Long wait', 'I had to wait a while'),
      c('pricey', 'A bit pricey', 'it’s a little pricey'),
      c('slow-reply', 'Slow to respond', 'responses were slow'),
      c('hard-reach', 'Hard to reach', 'it’s hard to reach'),
    ],
    example: {
      feel: 'good',
      liked: ['they were really helpful', 'service was quick'],
      improve: [],
      review: 'Good experience overall. They were really helpful and service was quick. Would recommend.',
    },
  },
};

export const DEFAULT_TYPE = 'other';

export function typeOf(stand) {
  return TYPES[stand?.type] || TYPES[DEFAULT_TYPE];
}

// Fresh copies, so editing a stand never changes the preset.
export function presetChips(typeId) {
  const t = TYPES[typeId] || TYPES[DEFAULT_TYPE];
  return {
    chips: t.chips.map((x) => ({ ...x })),
    improve: t.improve.map((x) => ({ ...x })),
  };
}
